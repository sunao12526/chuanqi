import React from 'react';
import { WARRIOR_SKILLS, type SkillId } from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';

interface BottomHudProps {
  onCastSkill: (skillId: SkillId) => void;
  onPickup: () => void;
  onUsePotion: () => void;
}

function RadialCooldownMask({ ratio }: { ratio: number }) {
  if (ratio <= 0) return null;
  const clamped = Math.min(1, Math.max(0, ratio));
  const angle = clamped * 360;
  const rad = ((angle - 90) * Math.PI) / 180;
  const x = 50 + 50 * Math.cos(rad);
  const y = 50 + 50 * Math.sin(rad);
  const largeArc = angle > 180 ? 1 : 0;
  const d =
    clamped >= 0.999
      ? 'M 50 0 A 50 50 0 1 1 49.99 0 Z'
      : `M 50 50 L 50 0 A 50 50 0 ${largeArc} 1 ${x} ${y} Z`;
  return (
    <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full">
      <path d={d} fill="rgba(0, 0, 0, 0.72)" />
    </svg>
  );
}

/**
 * 经典传奇底部 HUD：
 * 左右对称生命球与魔法球 + 顶部纤细经验条 + 中央带扇形遮罩冷却读秒的快捷栏
 */
export const BottomHud: React.FC<BottomHudProps> = ({
  onCastSkill,
  onPickup,
  onUsePotion,
}) => {
  const stats = useStage1Store((s) => s.playerStats);
  const toggleModal = useStage1Store((s) => s.toggleModal);
  const saveStatusText = useStage1Store((s) => s.saveStatusText);

  const hpPct = Math.max(0, Math.min(100, (stats.hp / Math.max(1, stats.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (stats.mp / Math.max(1, stats.maxMp)) * 100));
  const expPct = Math.max(0, Math.min(100, (stats.exp / Math.max(1, stats.nextLevelExp)) * 100));

  return (
    <div className="pointer-events-auto flex items-end gap-3">
      {/* 左侧生命球 */}
      <div className="relative flex h-20 w-20 flex-col items-center justify-center overflow-hidden rounded-full border-2 border-amber-600/80 bg-stone-950 shadow-[0_0_20px_rgba(185,28,28,0.45)]">
        <div
          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-red-900 via-red-600 to-rose-500 transition-all duration-300"
          style={{ height: `${hpPct}%` }}
        />
        <div className="relative z-10 text-center font-mono text-[11px] font-bold text-white drop-shadow">
          <div>HP</div>
          <div>
            {stats.hp}/{stats.maxHp}
          </div>
        </div>
      </div>

      {/* 中央经验条 + 技能与功能快捷栏 */}
      <div className="flex flex-col gap-2 rounded-lg border border-amber-700/60 bg-stone-950/92 px-3.5 py-2.5 shadow-2xl backdrop-blur-sm">
        <div className="flex items-center justify-between gap-4 text-[11px] text-amber-200/90">
          <span className="font-semibold">
            Lv.{stats.level} 战士 · 攻 {stats.minAtk}-{stats.maxAtk} · 防 {stats.def}
          </span>
          <span className="font-mono text-amber-400">
            {stats.gold} 金币 · {saveStatusText}
          </span>
        </div>

        {/* 经验进度条 */}
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-stone-800">
          <div
            className="h-full bg-gradient-to-r from-amber-700 via-amber-500 to-yellow-300 transition-all duration-300"
            style={{ width: `${expPct}%` }}
          />
          <div className="absolute inset-0 flex items-center justify-center font-mono text-[9px] font-bold text-stone-100 drop-shadow">
            EXP {stats.exp}/{stats.nextLevelExp} ({Math.round(expPct)}%)
          </div>
        </div>

        {/* 快捷技能与功能按钮 */}
        <div className="flex items-center gap-2 text-xs">
          {(['half_moon', 'fire_sword'] as const).map((skillId) => {
            const sk = WARRIOR_SKILLS[skillId];
            const cdMs = stats.cooldownsMs[skillId] ?? 0;
            const ratio = cdMs / sk.cooldownMs;
            return (
              <button
                key={skillId}
                type="button"
                onClick={() => onCastSkill(skillId)}
                className="relative flex h-12 w-16 flex-col items-center justify-center overflow-hidden rounded border border-amber-600/60 bg-stone-900 text-amber-100 transition hover:bg-amber-900/40"
              >
                <span className="text-[10px] text-amber-400">[{sk.keyHint}]</span>
                <span className="font-semibold">{sk.name}</span>
                <RadialCooldownMask ratio={ratio} />
                {cdMs > 0 && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-sm font-bold text-amber-300 drop-shadow">
                    {(cdMs / 1000).toFixed(1)}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={onUsePotion}
            className="flex h-12 w-14 flex-col items-center justify-center rounded border border-emerald-700/60 bg-stone-900 text-emerald-200 transition hover:bg-emerald-950/60"
          >
            <span className="text-[10px] text-emerald-400">[Q]</span>
            <span className="font-mono font-bold">药x{stats.potions}</span>
          </button>

          <button
            type="button"
            onClick={onPickup}
            className="flex h-12 w-14 flex-col items-center justify-center rounded border border-amber-700/50 bg-stone-900 text-amber-200 transition hover:bg-amber-950/60"
          >
            <span className="text-[10px] text-amber-400">[Space]</span>
            <span className="font-semibold">拾取</span>
          </button>

          <div className="mx-0.5 h-8 w-px bg-stone-800" />

          <button
            type="button"
            onClick={() => toggleModal('inventory')}
            className="flex h-12 w-16 flex-col items-center justify-center rounded border border-amber-500/60 bg-amber-950/40 text-amber-100 transition hover:bg-amber-900/50"
          >
            <span className="text-[10px] text-amber-400">[B]</span>
            <span className="font-semibold">
              背包({stats.bagCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleModal('system')}
            className="flex h-12 w-14 flex-col items-center justify-center rounded border border-stone-600/70 bg-stone-900 text-stone-200 transition hover:bg-stone-800"
          >
            <span className="text-[10px] text-stone-400">[Esc]</span>
            <span className="font-semibold">存档</span>
          </button>
        </div>
      </div>

      {/* 右侧魔法球 */}
      <div className="relative flex h-20 w-20 flex-col items-center justify-center overflow-hidden rounded-full border-2 border-amber-600/80 bg-stone-950 shadow-[0_0_20px_rgba(2,132,199,0.45)]">
        <div
          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-blue-950 via-blue-600 to-sky-400 transition-all duration-300"
          style={{ height: `${mpPct}%` }}
        />
        <div className="relative z-10 text-center font-mono text-[11px] font-bold text-white drop-shadow">
          <div>MP</div>
          <div>
            {stats.mp}/{stats.maxMp}
          </div>
        </div>
      </div>
    </div>
  );
};
