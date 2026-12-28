import React, { useState } from 'react';
import type { EquipSlot, ItemQuality, SkillId } from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';
import { BottomHud } from './BottomHud';
import { InventoryModal } from './InventoryModal';
import { Minimap } from './Minimap';
import { SaveModal } from './SaveModal';

interface GameHudProps {
  onResetZoom: () => void;
  onCastSkill: (skillId: SkillId) => void;
  onPickup: () => void;
  onUsePotion: () => void;
  onEquip: (itemInstanceId: string) => void;
  onUnequip: (slot: EquipSlot) => void;
  onSortBag: () => void;
  onDismantle: (itemInstanceId: string) => void;
  onSetLootFilter: (quality: ItemQuality) => void;
  onManualSave: () => Promise<void>;
  onExportSave: () => void;
  onImportSave: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  onResetGame: () => Promise<void>;
}

export const GameHud: React.FC<GameHudProps> = ({
  onResetZoom,
  onCastSkill,
  onPickup,
  onUsePotion,
  onEquip,
  onUnequip,
  onSortBag,
  onDismantle,
  onSetLootFilter,
  onManualSave,
  onExportSave,
  onImportSave,
  onResetGame,
}) => {
  const activeModal = useStage1Store((s) => s.activeModal);
  const logs = useStage1Store((s) => s.logs);
  const [logCollapsed, setLogCollapsed] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4">
      {/* 顶栏：左上简要提示 + 右上实时小地图 */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto rounded border border-amber-700/35 bg-stone-950/75 px-3.5 py-2 text-[11px] text-stone-300 backdrop-blur-sm">
          <div className="font-semibold text-amber-200">类《传奇世界》Web 单机版 · MVP</div>
          <div className="mt-0.5 text-stone-400">
            左键移动/打怪 · Shift慢走 · 1/2技能 · Q喝药 · Space拾取 · B背包 · Esc存档
          </div>
        </div>

        <Minimap onResetZoom={onResetZoom} />
      </div>

      {/* 底栏：左下可折叠爆装日志 + 中央经典血蓝球与技能栏 */}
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

      {/* 弹窗层 */}
      {activeModal === 'inventory' && (
        <InventoryModal
          onEquip={onEquip}
          onUnequip={onUnequip}
          onSortBag={onSortBag}
          onDismantle={onDismantle}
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
