import React from 'react';
import { WARRIOR_SKILLS, type SkillId } from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';

interface Stage1DebugPanelProps {
  onResetZoom: () => void;
  onCastSkill: (skillId: SkillId) => void;
  onPickup: () => void;
  onUsePotion: () => void;
}

/**
 * 阶段二战斗与验收 HUD：
 * 保留右上角网格/DrawCall 指标，新增左下角爆装日志与底部技能快捷验收条
 */
export const Stage1DebugPanel: React.FC<Stage1DebugPanelProps> = ({
  onResetZoom,
  onCastSkill,
  onPickup,
  onUsePotion,
}) => {
  const mapName = useStage1Store((s) => s.mapName);
  const playerGrid = useStage1Store((s) => s.playerGrid);
  const stats = useStage1Store((s) => s.playerStats);
  const hover = useStage1Store((s) => s.hover);
  const showGridLines = useStage1Store((s) => s.showGridLines);
  const toggleGridLines = useStage1Store((s) => s.toggleGridLines);
  const metrics = useStage1Store((s) => s.metrics);
  const logs = useStage1Store((s) => s.logs);

  const hpPct = Math.round((stats.hp / Math.max(1, stats.maxHp)) * 100);
  const mpPct = Math.round((stats.mp / Math.max(1, stats.maxMp)) * 100);
  const expPct = Math.round((stats.exp / Math.max(1, stats.nextLevelExp)) * 100);

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4">
      <div className="flex items-start justify-between gap-4">
        {/* 左上角：地图与战斗操作提示 */}
        <div className="pointer-events-auto rounded border border-amber-700/40 bg-stone-950/80 px-4 py-3 backdrop-blur-sm">
          <div className="text-xs uppercase tracking-widest text-amber-500/80">
            Stage 2 · 核心移动与战斗刷宝闭环
          </div>
          <div className="mt-0.5 text-base font-semibold text-amber-100">{mapName}</div>
          <div className="mt-2 space-y-1 text-xs text-stone-300">
            <div>左键地面：A* 寻路跑 2 格（按住 Shift 走 1 格）</div>
            <div>左键怪物：锁定追击并普攻 · 后摇末尾可走位取消</div>
            <div>快捷键：1 半月弯刀 · 2 烈火剑法 · Q 喝药 · Space 拾取</div>
          </div>
        </div>

        {/* 右上角：坐标映射与性能红线面板 */}
        <div className="pointer-events-auto w-72 rounded border border-amber-700/40 bg-stone-950/85 p-4 text-xs shadow-xl backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between border-b border-stone-800 pb-2">
            <span className="font-semibold text-amber-200">逻辑网格 & 性能指标</span>
            <span
              className={`font-mono font-bold ${
                metrics.fps >= 55 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {metrics.fps} FPS
            </span>
          </div>

          <div className="space-y-1.5 font-mono text-stone-200">
            <div className="flex justify-between">
              <span className="text-stone-400">主角网格坐标</span>
              <span className="text-amber-300">
                ({playerGrid.x}, {playerGrid.y})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-400">悬停拾取网格</span>
              {hover.coord ? (
                <span className={hover.walkable ? 'text-emerald-400' : 'text-red-400'}>
                  ({hover.coord.x}, {hover.coord.y}) {hover.walkable ? '可行走' : '阻挡'}
                </span>
              ) : (
                <span className="text-stone-500">--</span>
              )}
            </div>
            <div className="flex justify-between">
              <span className="text-stone-400">击杀 / 金币 / 装备</span>
              <span className="text-amber-200">
                {stats.killCount} / {stats.gold}G / {stats.bagCount}件
              </span>
            </div>
            <div className="my-2 border-t border-stone-800 pt-2">
              <div className="flex justify-between">
                <span className="text-stone-400">DrawCalls (红线≤35)</span>
                <span className={metrics.drawCalls <= 35 ? 'text-emerald-400' : 'text-red-400'}>
                  {metrics.drawCalls}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">正交视距缩放</span>
                <span>{metrics.zoom.toFixed(2)}x</span>
              </div>
            </div>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={toggleGridLines}
              className="flex-1 rounded border border-amber-700/50 bg-stone-900 px-2.5 py-1.5 text-amber-200 transition hover:bg-amber-900/40"
            >
              {showGridLines ? '隐藏网格线' : '显示网格线'}
            </button>
            <button
              type="button"
              onClick={onResetZoom}
              className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-300 transition hover:bg-stone-800"
            >
              重置缩放
            </button>
          </div>
        </div>
      </div>

      {/* 底部：左下战斗爆装日志 + 中央快捷战斗条 */}
      <div className="flex items-end justify-between gap-4">
        <div className="pointer-events-auto w-80 rounded border border-stone-800 bg-stone-950/75 p-2.5 text-[11px] text-stone-300 backdrop-blur-sm">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-500/80">
            战斗与爆装播报
          </div>
          <div className="max-h-24 space-y-0.5 overflow-y-auto">
            {logs.map((entry) => (
              <div key={entry.id} className="leading-snug text-stone-200">
                {entry.text}
              </div>
            ))}
          </div>
        </div>

        <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-lg border border-amber-700/50 bg-stone-950/90 px-4 py-3 shadow-2xl backdrop-blur-sm">
          {/* 经验进度条 */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
            <div
              className="h-full bg-amber-500 transition-all duration-300"
              style={{ width: `${expPct}%` }}
            />
          </div>

          <div className="flex items-center gap-3 text-xs">
            {/* HP / MP 简版状态 */}
            <div className="w-28 space-y-1 font-mono">
              <div className="flex justify-between text-[11px] text-red-300">
                <span>HP</span>
                <span>
                  {stats.hp}/{stats.maxHp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-stone-800">
                <div className="h-full bg-red-600 transition-all" style={{ width: `${hpPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] text-sky-300">
                <span>MP</span>
                <span>
                  {stats.mp}/{stats.maxMp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-stone-800">
                <div className="h-full bg-sky-600 transition-all" style={{ width: `${mpPct}%` }} />
              </div>
            </div>

            {/* 技能快捷栏 */}
            {(['half_moon', 'fire_sword'] as const).map((skillId) => {
              const sk = WARRIOR_SKILLS[skillId];
              const cdMs = stats.cooldownsMs[skillId] ?? 0;
              return (
                <button
                  key={skillId}
                  type="button"
                  onClick={() => onCastSkill(skillId)}
                  className="relative flex h-12 w-20 flex-col items-center justify-center rounded border border-amber-600/50 bg-stone-900 text-amber-100 transition hover:bg-amber-900/40"
                >
                  <span className="text-[10px] text-amber-400">[{sk.keyHint}]</span>
                  <span className="font-semibold">{sk.name}</span>
                  {cdMs > 0 && (
                    <span className="absolute inset-0 flex items-center justify-center rounded bg-black/70 font-mono text-sm font-bold text-amber-300">
                      {(cdMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onUsePotion}
              className="flex h-12 w-16 flex-col items-center justify-center rounded border border-emerald-700/50 bg-stone-900 text-emerald-200 transition hover:bg-emerald-950/60"
            >
              <span className="text-[10px] text-emerald-400">[Q] 药水</span>
              <span className="font-mono font-bold">x{stats.potions}</span>
            </button>

            <button
              type="button"
              onClick={onPickup}
              className="flex h-12 w-16 flex-col items-center justify-center rounded border border-amber-700/50 bg-stone-900 text-amber-200 transition hover:bg-amber-950/60"
            >
              <span className="text-[10px] text-amber-400">[Space]</span>
              <span className="font-semibold">拾取</span>
            </button>
          </div>
        </div>

        <div className="w-80" />
      </div>
    </div>
  );
};
