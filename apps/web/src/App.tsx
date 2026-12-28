import React, { useCallback, useEffect, useRef } from 'react';
import { TEST_MAP_CONFIG } from '@chuanqi/shared';
import { LocalTransport } from './bridge/LocalTransport';
import { useStage1Store } from './bridge/store';
import { GameRenderer } from './renderer/GameRenderer';
import { SaveManager } from './storage/SaveManager';
import { GameHud } from './ui/GameHud';

const AUTO_SAVE_INTERVAL_MS = 60_000;
const KEY_EVENT_DEBOUNCE_MS = 800;

export const App: React.FC = () => {
  const webglContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GameRenderer | null>(null);
  const transportRef = useRef<LocalTransport | null>(null);
  const saveManagerRef = useRef<SaveManager | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const performSave = useCallback(async (label: string) => {
    const transport = transportRef.current;
    const saveManager = saveManagerRef.current;
    if (!transport || !saveManager) return;

    const snapshot = transport.world.exportSaveSnapshot();
    const slotId = await saveManager.saveRollingSnapshot(snapshot);
    const slots = await saveManager.listSlots();
    useStage1Store
      .getState()
      .setSaveInfo(snapshot.savedAt, `${label} (槽位#${slotId + 1})`, slots);
  }, []);

  const scheduleDebouncedSave = useCallback(
    (reason: string) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void performSave(`自动保存·${reason}`);
      }, KEY_EVENT_DEBOUNCE_MS);
    },
    [performSave]
  );

  useEffect(() => {
    const container = webglContainerRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!container || !overlayCanvas) return;

    const saveManager = new SaveManager();
    saveManagerRef.current = saveManager;

    const transport = new LocalTransport(TEST_MAP_CONFIG);
    transportRef.current = transport;

    const renderer = new GameRenderer(
      container,
      overlayCanvas,
      transport,
      TEST_MAP_CONFIG,
      (x, y) => transport.world.map.isWalkable(x, y),
      {
        onKeyEventSave: (reason) => scheduleDebouncedSave(reason),
      }
    );
    rendererRef.current = renderer;

    renderer.start();
    transport.start();

    // 启动时尝试从 IndexedDB 自动恢复最近一份校验通过的滚动快照
    void (async () => {
      const loaded = await saveManager.loadLatestValidSnapshot();
      const slots = await saveManager.listSlots();
      if (loaded) {
        transport.world.loadSaveSnapshot(loaded.snapshot);
        const msg = loaded.recoveredFromFallback
          ? `主存档异常，已自动回退恢复至滚动备份槽位 #${loaded.slotId + 1}`
          : `已自动读取本地存档（槽位 #${loaded.slotId + 1}）`;
        useStage1Store.getState().setSaveInfo(loaded.snapshot.savedAt, '读档成功', slots);
        useStage1Store.getState().pushLog(msg);
      } else {
        useStage1Store.getState().setSaveInfo(null, '新角色开局', slots);
      }
    })();

    // 每 60 秒定时静默自动落盘
    const intervalId = window.setInterval(() => {
      void performSave('定时保存');
    }, AUTO_SAVE_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      transport.stop();
      renderer.dispose();
      rendererRef.current = null;
      transportRef.current = null;
    };
  }, [performSave, scheduleDebouncedSave]);

  const handleExportSave = useCallback(() => {
    const transport = transportRef.current;
    const saveManager = saveManagerRef.current;
    if (!transport || !saveManager) return;

    const snapshot = transport.world.exportSaveSnapshot();
    const jsonText = saveManager.exportToJsonText(snapshot);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chuanqi-save-lv${snapshot.player.level}-${snapshot.savedAt}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleImportSave = useCallback(async (jsonText: string) => {
    const transport = transportRef.current;
    const saveManager = saveManagerRef.current;
    if (!transport || !saveManager) {
      return { ok: false, message: '引擎尚未就绪，请稍后再试。' };
    }

    const parsed = saveManager.parseAndValidateImport(jsonText);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error };
    }

    const ok = transport.world.loadSaveSnapshot(parsed.snapshot);
    if (!ok) {
      return { ok: false, message: '存档数据结构不兼容，已安全拦截。' };
    }

    await saveManager.saveRollingSnapshot(parsed.snapshot);
    const slots = await saveManager.listSlots();
    useStage1Store.getState().setSaveInfo(parsed.snapshot.savedAt, '导入恢复成功', slots);
    useStage1Store.getState().pushLog('已成功从本地备份文件恢复角色存档！');
    return { ok: true, message: '校验通过，角色存档已完整恢复！' };
  }, []);

  const handleResetGame = useCallback(async () => {
    const saveManager = saveManagerRef.current;
    if (saveManager) {
      await saveManager.clearAllSaves();
    }
    window.location.reload();
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-obsidian">
      {/* 1. 底层 WebGL 3D 主画布 */}
      <div ref={webglContainerRef} className="absolute inset-0 h-full w-full" />

      {/* 2. 中层 2D Canvas 顶层叠加层（完全穿透鼠标事件） */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* 3. 顶层 React 重度 RPG 业务界面 */}
      <GameHud
        onResetZoom={() => rendererRef.current?.resetZoom()}
        onCastSkill={(skillId) => rendererRef.current?.triggerSkill(skillId)}
        onPickup={() => rendererRef.current?.triggerPickupNearby()}
        onUsePotion={() => rendererRef.current?.triggerUsePotion()}
        onEquip={(id) => rendererRef.current?.triggerEquipItem(id)}
        onUnequip={(slot) => rendererRef.current?.triggerUnequipItem(slot)}
        onSortBag={() => rendererRef.current?.triggerSortBag()}
        onDismantle={(id) => rendererRef.current?.triggerDismantleItem(id)}
        onSetLootFilter={(q) => rendererRef.current?.triggerSetLootFilter(q)}
        onManualSave={() => performSave('手动保存')}
        onExportSave={handleExportSave}
        onImportSave={handleImportSave}
        onResetGame={handleResetGame}
      />
    </div>
  );
};
