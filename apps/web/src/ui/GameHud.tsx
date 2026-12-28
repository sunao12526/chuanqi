import React, { useState } from 'react';
import type { EquipSlot, ItemQuality, SkillId } from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';
import { BottomHud } from './BottomHud';
import { InventoryModal } from './InventoryModal';
import { Minimap } from './Minimap';
import { SaveModal } from './SaveModal';

interface GameHudProps {
  onResetZoom: () => void;
  onTeleportMap: (mapId: string) => void;
  onCastSkill: (skillId: SkillId) => void;
  onPickup: () => void;
  onUsePotion: () => void;
  onEquip: (itemInstanceId: string) => void;
  onUnequip: (slot: EquipSlot) => void;
  onSortBag: () => void;
  onDismantle: (itemInstanceId: string) => void;
  onEnhance: (
    targetKind: 'equipped' | 'bag',
    slot?: EquipSlot,
    itemInstanceId?: string
  ) => void;
  onSetLootFilter: (quality: ItemQuality) => void;
  onManualSave: () => Promise<void>;
  onExportSave: () => void;
  onImportSave: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  onResetGame: () => Promise<void>;
}

export const GameHud: React.FC<GameHudProps> = ({
  onResetZoom,
  onTeleportMap,
  onCastSkill,
  onPickup,
  onUsePotion,
  onEquip,
  onUnequip,
  onSortBag,
  onDismantle,
  onEnhance,
  onSetLootFilter,
  onManualSave,
  onExportSave,
  onImportSave,
  onResetGame,
}) => {
  const activeModal = useStage1Store((s) => s.activeModal);
  const bossHud = useStage1Store((s) => s.bossHud);
  const logs = useStage1Store((s) => s.logs);
  const [logCollapsed, setLogCollapsed] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4">
      {/* 顶栏：左上提示 + 中央 Boss 血条 + 右上多地图小地图 */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto rounded border border-amber-700/35 bg-stone-950/75 px-3.5 py-2 text-[11px] text-stone-300 backdrop-blur-sm">
          <div className="font-semibold text-amber-200">类《传奇世界》Web 单机版 · Stage 4</div>
          <div className="mt-0.5 text-stone-400">
            左键移动/打怪/传送门 · 1/2技能 · Q喝药 · Space拾取 · B背包强化 · Esc存档
          </div>
        </div>

        {/* 首领 Boss 顶部血条 */}
        {bossHud && bossHud.alive && (
          <div className="w-80 rounded border border-red-700/70 bg-stone-950/90 px-4 py-2 shadow-2xl backdrop-blur-sm">
            <div className="mb-1 flex items-center justify-between text-xs font-bold">
              <span className="text-amber-300">♛ {bossHud.name}</span>
              <span className="font-mono text-red-300">
                {bossHud.hp} / {bossHud.maxHp}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-800">
              <div
                className="h-full bg-gradient-to-r from-red-800 via-red-600 to-orange-500 transition-all duration-200"
                style={{ width: `${Math.round((bossHud.hp / Math.max(1, bossHud.maxHp)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        <Minimap onResetZoom={onResetZoom} onTeleportMap={onTeleportMap} />
      </div>

      {/* 底栏 */}
      <div className="flex items-end justify-between gap-4">
        <div className="pointer-events-auto w-72 rounded border border-stone-800 bg-stone-950/75 p-2.5 text-[11px] text-stone-300 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-500/85">
              战斗与极品爆装播报
            </span>
            <button
              type="button"
              onClick={() => setLogCollapsed((v) => !v)}
              className="text-[10px] text-stone-400 hover:text-stone-200"
            >
              {logCollapsed ? '展开' : '收起'}
            </button>
          </div>
          {!logCollapsed && (
            <div className="mt-1.5 max-h-24 space-y-0.5 overflow-y-auto">
              {logs.map((entry) => (
                <div key={entry.id} className="leading-snug text-stone-200">
                  {entry.text}
                </div>
              ))}
            </div>
          )}
        </div>

        <BottomHud
          onCastSkill={onCastSkill}
          onPickup={onPickup}
          onUsePotion={onUsePotion}
        />

        <div className="hidden w-72 lg:block" />
      </div>

      {activeModal === 'inventory' && (
        <InventoryModal
          onEquip={onEquip}
          onUnequip={onUnequip}
          onSortBag={onSortBag}
          onDismantle={onDismantle}
          onEnhance={onEnhance}
          onSetLootFilter={onSetLootFilter}
        />
      )}

      {activeModal === 'system' && (
        <SaveModal
          onManualSave={onManualSave}
          onExportSave={onExportSave}
          onImportSave={onImportSave}
          onResetGame={onResetGame}
        />
      )}
    </div>
  );
};
