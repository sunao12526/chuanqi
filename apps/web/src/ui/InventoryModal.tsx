import React, { useState } from 'react';
import {
  DISMANTLE_GOLD_BY_QUALITY,
  MAX_ENHANCE_LEVEL,
  QUALITY_COLOR_CSS,
  QUALITY_LABELS,
  SLOT_LABELS,
  getEnhanceGoldCost,
  getEnhanceSuccessRate,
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
  onEnhance: (
    targetKind: 'equipped' | 'bag',
    slot?: EquipSlot,
    itemInstanceId?: string
  ) => void;
  onSetLootFilter: (quality: ItemQuality) => void;
}

const SLOTS_ORDER: readonly EquipSlot[] = ['weapon', 'helmet', 'armor', 'ring', 'wings'];
const FILTER_OPTIONS: readonly ItemQuality[] = ['white', 'green', 'blue', 'purple'];

export const InventoryModal: React.FC<InventoryModalProps> = ({
  onEquip,
  onUnequip,
  onSortBag,
  onDismantle,
  onEnhance,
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
        <div className="mb-4 flex items-center justify-between border-b border-stone-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-amber-200">角色装备、强化与套装</h2>
            <p className="text-[11px] text-stone-400">
              右键装备一键穿脱 · 点击【强化】最高可强化至 +{MAX_ENHANCE_LEVEL}（+5 前 100% 成功）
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
          {/* 左栏：穿戴槽位 + 强化按钮 + 套装激活状态 */}
          <div className="md:col-span-5 space-y-3 rounded border border-stone-800 bg-stone-900/60 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-amber-300">当前穿戴（右键卸下）</span>
              <span className="font-mono text-amber-400">{stats.gold} 金币</span>
            </div>

            <div className="space-y-1.5">
              {SLOTS_ORDER.map((slot) => {
                const eq = stats.equipped[slot];
                const color = eq ? QUALITY_COLOR_CSS[eq.quality] : '#57534e';
                const cost = eq ? getEnhanceGoldCost(eq.enhanceLevel) : 0;
                const rate = eq ? Math.round(getEnhanceSuccessRate(eq.enhanceLevel) * 100) : 0;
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
                    className="flex items-center justify-between gap-2 rounded border bg-stone-950/90 px-2.5 py-1.5 text-xs"
                    style={{
                      borderColor: eq ? `${color}88` : '#292524',
                      boxShadow: eq ? `inset 0 0 10px ${color}22` : undefined,
                    }}
                  >
                    <div className="min-w-0 flex-1 cursor-pointer">
                      <span className="mr-1.5 text-[10px] text-stone-500">{SLOT_LABELS[slot]}</span>
                      <span className="font-semibold" style={{ color }}>
                        {eq ? `${eq.name}${eq.enhanceLevel > 0 ? ` +${eq.enhanceLevel}` : ''}` : '空槽位'}
                      </span>
                    </div>
                    {eq && eq.enhanceLevel < MAX_ENHANCE_LEVEL && (
                      <button
                        type="button"
                        title={`强化需 ${cost}G（成功率 ${rate}%）`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnhance('equipped', slot);
                        }}
                        className="shrink-0 rounded border border-amber-600/60 bg-amber-950/60 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-900/60"
                      >
                        强化 {cost}G
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 激活套装效果 */}
            {stats.activeSets.length > 0 && (
              <div className="rounded border border-amber-800/40 bg-amber-950/20 p-2 text-[11px]">
                <div className="font-semibold text-amber-300">套装共鸣</div>
                {stats.activeSets.map((s) => (
                  <div key={s.setId} className="mt-1">
                    <div className="text-amber-200">
                      {s.name}（已穿戴 {s.equippedCount} 件）
                    </div>
                    {s.activeDescriptions.length > 0 ? (
                      s.activeDescriptions.map((d, i) => (
                        <div key={i} className="text-emerald-400">
                          ✓ {d}
                        </div>
                      ))
                    ) : (
                      <div className="text-stone-500">穿戴 2 件激活套装属性</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-stone-800 pt-2.5 font-mono text-[11px] text-stone-300 space-y-1">
              <div className="flex justify-between">
                <span className="text-stone-400">攻击力 / 防御</span>
                <span className="text-amber-200">
                  {stats.minAtk}-{stats.maxAtk} / {stats.def}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">暴击 / 吸血 / 幸运</span>
                <span>
                  {Math.round(stats.critRate * 100)}% / {Math.round(stats.lifesteal * 100)}% / +{stats.luck}
                </span>
              </div>
            </div>
          </div>

          {/* 右栏：40 格网格背包 */}
          <div className="md:col-span-7 flex flex-col justify-between space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-stone-300">
                背包：
                <span className="font-mono font-bold text-amber-300">
                  {stats.bagCount} / {stats.bagCapacity}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {FILTER_OPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onSetLootFilter(q)}
                    className={`rounded border px-2 py-0.5 text-[10px] transition ${
                      stats.lootFilterQuality === q
                        ? 'border-amber-500 bg-amber-900/50 text-amber-200'
                        : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {q === 'white' ? '全拾取' : `${QUALITY_LABELS[q]}+`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onSortBag}
                  className="rounded border border-amber-700/60 bg-stone-900 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-900/40"
                >
                  整理
                </button>
              </div>
            </div>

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
                          {item.enhanceLevel > 0 ? ` +${item.enhanceLevel}` : ''}
                        </span>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between rounded border border-stone-800 bg-stone-900/70 px-3 py-2 text-xs">
              {selectedItem ? (
                <>
                  <span style={{ color: QUALITY_COLOR_CSS[selectedItem.quality] }}>
                    {selectedItem.name}
                    {selectedItem.enhanceLevel > 0 ? ` +${selectedItem.enhanceLevel}` : ''}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onEquip(selectedItem.instanceId)}
                      className="rounded border border-emerald-600/70 bg-emerald-950/60 px-2.5 py-1 text-emerald-200 hover:bg-emerald-900/60"
                    >
                      穿戴
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDismantle(selectedItem.instanceId);
                        setSelectedBagId(null);
                      }}
                      className="rounded border border-red-700/70 bg-red-950/50 px-2.5 py-1 text-red-200 hover:bg-red-900/50"
                    >
                      分解 (+{DISMANTLE_GOLD_BY_QUALITY[selectedItem.quality] + selectedItem.enhanceLevel * 25}G)
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-stone-500">右键或双击装备直接穿戴，单击可选中分解。</span>
              )}
            </div>
          </div>
        </div>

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
