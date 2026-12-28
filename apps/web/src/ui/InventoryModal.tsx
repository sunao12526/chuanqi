import React, { useState } from 'react';
import {
  DISMANTLE_GOLD_BY_QUALITY,
  QUALITY_COLOR_CSS,
  QUALITY_LABELS,
  SLOT_LABELS,
  type EquipSlot,
  type ItemInstance,
  type ItemQuality,
} from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';
import { ItemTooltip } from './ItemTooltip';

interface InventoryModalProps {
  onEquip: (itemInstanceId: string) => void;
  onUnequip: (slot: EquipSlot) => void;
  onSortBag: () => void;
  onDismantle: (itemInstanceId: string) => void;
  onSetLootFilter: (quality: ItemQuality) => void;
}

const SLOTS_ORDER: readonly EquipSlot[] = ['weapon', 'helmet', 'armor', 'ring', 'wings'];
const FILTER_OPTIONS: readonly ItemQuality[] = ['white', 'green', 'blue', 'purple'];

/**
 * 经典网格化背包与装备换装面板：
 * - 右键一键穿脱（立即同步 3D 骨骼挂点外观）
 * - 鼠标悬浮双栏属性对比（绿色上升/红色下降）
 * - 一键整理、拾取品质过滤、分解换金币
 */
export const InventoryModal: React.FC<InventoryModalProps> = ({
  onEquip,
  onUnequip,
  onSortBag,
  onDismantle,
  onSetLootFilter,
}) => {
  const stats = useStage1Store((s) => s.playerStats);
  const setActiveModal = useStage1Store((s) => s.setActiveModal);

  const [hovered, setHovered] = useState<{
    item: ItemInstance;
    isEquipped: boolean;
  } | null>(null);
  const [selectedBagId, setSelectedBagId] = useState<string | null>(null);

  const selectedItem = stats.bag.find((i) => i.instanceId === selectedBagId) ?? null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div className="relative flex w-full max-w-4xl flex-col rounded-lg border border-amber-700/70 bg-stone-950/95 p-5 shadow-2xl">
        {/* 标题栏 */}
        <div className="mb-4 flex items-center justify-between border-b border-stone-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-amber-200">角色装备与背包</h2>
            <p className="text-[11px] text-stone-400">
              右键装备一键穿脱（实时更换 3D 武器/护甲/翅膀外观）· 悬停对比属性差值
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="rounded border border-stone-700 px-2.5 py-1 text-xs text-stone-300 hover:bg-stone-800"
          >
            关闭 [B / Esc]
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          {/* 左栏：穿戴槽位与属性总览 */}
          <div className="md:col-span-4 space-y-3 rounded border border-stone-800 bg-stone-900/60 p-3.5">
            <div className="text-xs font-semibold text-amber-300">当前穿戴（右键卸下）</div>
            <div className="space-y-2">
              {SLOTS_ORDER.map((slot) => {
                const eq = stats.equipped[slot];
                const color = eq ? QUALITY_COLOR_CSS[eq.quality] : '#57534e';
                return (
                  <div
                    key={slot}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (eq) onUnequip(slot);
                    }}
                    onDoubleClick={() => eq && onUnequip(slot)}
                    onMouseEnter={() => eq && setHovered({ item: eq, isEquipped: true })}
                    onMouseLeave={() => setHovered(null)}
                    className="flex cursor-pointer items-center justify-between rounded border bg-stone-950/90 px-3 py-2 text-xs transition hover:bg-stone-900"
                    style={{
                      borderColor: eq ? `${color}88` : '#292524',
                      boxShadow: eq ? `inset 0 0 10px ${color}22` : undefined,
                    }}
                  >
                    <span className="text-stone-400">{SLOT_LABELS[slot]}</span>
                    <span className="font-semibold" style={{ color }}>
                      {eq ? eq.name : '空槽位'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-stone-800 pt-3 font-mono text-[11px] text-stone-300 space-y-1">
              <div className="flex justify-between">
                <span className="text-stone-400">攻击力</span>
                <span className="text-amber-200">
                  {stats.minAtk} - {stats.maxAtk}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">物理防御</span>
                <span>{stats.def}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">生命上限</span>
                <span className="text-emerald-300">{stats.maxHp}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">暴击 / 吸血</span>
                <span>
                  {Math.round(stats.critRate * 100)}% / {Math.round(stats.lifesteal * 100)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">幸运值</span>
                <span className="text-yellow-300">+{stats.luck}</span>
              </div>
            </div>
          </div>

          {/* 右栏：40 格网格背包 + 整理与拾取过滤 */}
          <div className="md:col-span-8 flex flex-col justify-between space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-stone-300">
                背包容量：
                <span className="font-mono font-bold text-amber-300">
                  {stats.bagCount} / {stats.bagCapacity}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-stone-400">一键拾取过滤：</span>
                {FILTER_OPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onSetLootFilter(q)}
                    className={`rounded border px-2 py-0.5 text-[11px] transition ${
                      stats.lootFilterQuality === q
                        ? 'border-amber-500 bg-amber-900/50 text-amber-200'
                        : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {q === 'white' ? '全部' : `${QUALITY_LABELS[q]}+`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onSortBag}
                  className="rounded border border-amber-700/60 bg-stone-900 px-2.5 py-0.5 text-amber-200 hover:bg-amber-900/40"
                >
                  一键整理
                </button>
              </div>
            </div>

            {/* 8 x 5 背包网格 */}
            <div className="grid grid-cols-8 gap-1.5">
              {Array.from({ length: stats.bagCapacity }, (_, idx) => {
                const item = stats.bag[idx];
                const color = item ? QUALITY_COLOR_CSS[item.quality] : '#292524';
                const isSelected = item && item.instanceId === selectedBagId;
                return (
                  <div
                    key={idx}
                    onClick={() => setSelectedBagId(item ? item.instanceId : null)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (item) onEquip(item.instanceId);
                    }}
                    onDoubleClick={() => item && onEquip(item.instanceId)}
                    onMouseEnter={() => item && setHovered({ item, isEquipped: false })}
                    onMouseLeave={() => setHovered(null)}
                    className={`flex h-14 cursor-pointer flex-col items-center justify-center rounded border p-1 text-center transition ${
                      isSelected ? 'ring-2 ring-amber-400' : ''
                    } ${item ? 'bg-stone-900 hover:bg-stone-800' : 'bg-stone-950/60'}`}
                    style={{
                      borderColor: item ? `${color}99` : '#292524',
                      boxShadow: item ? `inset 0 0 12px ${color}26` : undefined,
                    }}
                  >
                    {item ? (
                      <>
                        <span
                          className="line-clamp-1 text-[10px] font-bold leading-tight"
                          style={{ color }}
                        >
                          {item.name}
                        </span>
                        <span className="mt-0.5 text-[9px] text-stone-400">
                          {SLOT_LABELS[item.slot]}
                        </span>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* 选中装备快捷操作条 */}
            <div className="flex items-center justify-between rounded border border-stone-800 bg-stone-900/70 px-3 py-2 text-xs">
              {selectedItem ? (
                <>
                  <span style={{ color: QUALITY_COLOR_CSS[selectedItem.quality] }}>
                    已选中：{selectedItem.name}（{SLOT_LABELS[selectedItem.slot]}）
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onEquip(selectedItem.instanceId)}
                      className="rounded border border-emerald-600/70 bg-emerald-950/60 px-3 py-1 text-emerald-200 hover:bg-emerald-900/60"
                    >
                      穿戴装备
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDismantle(selectedItem.instanceId);
                        setSelectedBagId(null);
                      }}
                      className="rounded border border-red-700/70 bg-red-950/50 px-3 py-1 text-red-200 hover:bg-red-900/50"
                    >
                      分解 (+{DISMANTLE_GOLD_BY_QUALITY[selectedItem.quality]}G)
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-stone-500">
                  提示：单击选中可分解，右键或双击装备直接穿戴/替换。
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 悬浮双栏属性对比卡片 */}
        {hovered && (
          <div className="fixed bottom-6 right-6 z-40">
            <ItemTooltip
              item={hovered.item}
              equippedCompare={stats.equipped[hovered.item.slot]}
              isEquippedCard={hovered.isEquipped}
            />
          </div>
        )}
      </div>
    </div>
  );
};
