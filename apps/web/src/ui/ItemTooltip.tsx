import React from 'react';
import {
  QUALITY_COLOR_CSS,
  QUALITY_LABELS,
  SLOT_LABELS,
  type ItemInstance,
} from '@chuanqi/shared';

interface ItemTooltipProps {
  item: ItemInstance;
  equippedCompare?: ItemInstance;
  isEquippedCard?: boolean;
}

interface AggregatedStats {
  minAtk: number;
  maxAtk: number;
  def: number;
  hpMax: number;
  critRate: number;
  lifesteal: number;
  luck: number;
}

function summarizeStats(item: ItemInstance): AggregatedStats {
  const res: AggregatedStats = {
    minAtk: item.baseStats.minAtk ?? 0,
    maxAtk: item.baseStats.maxAtk ?? 0,
    def: item.baseStats.def ?? 0,
    hpMax: item.baseStats.hpMax ?? 0,
    critRate: item.baseStats.critRate ?? 0,
    lifesteal: 0,
    luck: 0,
  };
  for (const a of item.affixes) {
    if (a.stat === 'atkMax') res.maxAtk += a.value;
    else if (a.stat === 'def') res.def += a.value;
    else if (a.stat === 'hpMax') res.hpMax += a.value;
    else if (a.stat === 'critRate') res.critRate += a.value;
    else if (a.stat === 'lifesteal') res.lifesteal += a.value;
    else if (a.stat === 'luck') res.luck += a.value;
  }
  return res;
}

function SingleItemCard({
  item,
  badge,
  compareAgainst,
}: {
  item: ItemInstance;
  badge: string;
  compareAgainst?: ItemInstance;
}) {
  const color = QUALITY_COLOR_CSS[item.quality];
  const cur = summarizeStats(item);
  const base = compareAgainst ? summarizeStats(compareAgainst) : null;

  const renderDiff = (delta: number, isPercent = false) => {
    if (!base || Math.abs(delta) < 0.0001) return null;
    const formatted = isPercent ? `${Math.round(Math.abs(delta) * 100)}%` : `${Math.round(Math.abs(delta))}`;
    return delta > 0 ? (
      <span className="ml-1.5 text-emerald-400">▲+{formatted}</span>
    ) : (
      <span className="ml-1.5 text-red-400">▼-{formatted}</span>
    );
  };

  return (
    <div
      className="w-56 rounded border bg-stone-950/95 p-3 text-xs shadow-2xl"
      style={{ borderColor: `${color}88` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold" style={{ color }}>
          {item.name}
        </span>
        <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300">
          {badge}
        </span>
      </div>
      <div className="mt-0.5 text-[11px] text-stone-400">
        {QUALITY_LABELS[item.quality]} · {SLOT_LABELS[item.slot]}
      </div>

      <div className="my-2 space-y-1 border-y border-stone-800 py-2 font-mono text-stone-200">
        {(cur.minAtk > 0 || cur.maxAtk > 0 || (base && (base.minAtk > 0 || base.maxAtk > 0))) && (
          <div>
            攻击：{cur.minAtk} - {cur.maxAtk}
            {renderDiff(cur.maxAtk - (base?.maxAtk ?? 0))}
          </div>
        )}
        {(cur.def > 0 || (base && base.def > 0)) && (
          <div>
            防御：+{cur.def}
            {renderDiff(cur.def - (base?.def ?? 0))}
          </div>
        )}
        {(cur.hpMax > 0 || (base && base.hpMax > 0)) && (
          <div>
            生命：+{cur.hpMax}
            {renderDiff(cur.hpMax - (base?.hpMax ?? 0))}
          </div>
        )}
        {(cur.critRate > 0 || (base && base.critRate > 0)) && (
          <div>
            暴击：+{Math.round(cur.critRate * 100)}%
            {renderDiff(cur.critRate - (base?.critRate ?? 0), true)}
          </div>
        )}
        {(cur.lifesteal > 0 || (base && base.lifesteal > 0)) && (
          <div>
            吸血：+{Math.round(cur.lifesteal * 100)}%
            {renderDiff(cur.lifesteal - (base?.lifesteal ?? 0), true)}
          </div>
        )}
        {(cur.luck > 0 || (base && base.luck > 0)) && (
          <div>
            幸运：+{cur.luck}
            {renderDiff(cur.luck - (base?.luck ?? 0))}
          </div>
        )}
      </div>

      {item.affixes.length > 0 ? (
        <div className="space-y-0.5 text-[11px] text-sky-300">
          {item.affixes.map((a, idx) => (
            <div key={idx}>◆ {a.label}</div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-stone-500">无额外极品词条</div>
      )}
    </div>
  );
}

/**
 * 双栏装备属性对比卡片（绿色上升 ▲ / 红色下降 ▼）
 */
export const ItemTooltip: React.FC<ItemTooltipProps> = ({
  item,
  equippedCompare,
  isEquippedCard,
}) => {
  return (
    <div className="pointer-events-none flex items-start gap-2">
      {!isEquippedCard && equippedCompare && (
        <SingleItemCard item={equippedCompare} badge="当前穿戴" />
      )}
      <SingleItemCard
        item={item}
        badge={isEquippedCard ? '当前穿戴' : '备选装备'}
        compareAgainst={!isEquippedCard ? equippedCompare : undefined}
      />
    </div>
  );
};
