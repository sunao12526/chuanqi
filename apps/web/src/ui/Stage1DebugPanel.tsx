import React from 'react';
import { useStage1Store } from '../bridge/store';

interface Stage1DebugPanelProps {
  onResetZoom: () => void;
}

/**
 * 阶段一验收 HUD：
 * 展示逻辑坐标、O(1) 悬停拾取结果、内核指令回执与 DrawCall/FPS 性能指标
 */
export const Stage1DebugPanel: React.FC<Stage1DebugPanelProps> = ({ onResetZoom }) => {
  const mapName = useStage1Store((s) => s.mapName);
  const playerGrid = useStage1Store((s) => s.playerGrid);
  const hover = useStage1Store((s) => s.hover);
  const lastClick = useStage1Store((s) => s.lastClick);
  const showGridLines = useStage1Store((s) => s.showGridLines);
  const toggleGridLines = useStage1Store((s) => s.toggleGridLines);
  const metrics = useStage1Store((s) => s.metrics);

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4">
      <div className="flex items-start justify-between gap-4">
        {/* 左上角：地图与操作提示 */}
        <div className="pointer-events-auto rounded border border-amber-700/40 bg-stone-950/80 px-4 py-3 backdrop-blur-sm">
          <div className="text-xs uppercase tracking-widest text-amber-500/80">
            Stage 1 · 工程骨架与场景验收
          </div>
          <div className="mt-0.5 text-base font-semibold text-amber-100">{mapName}</div>
          <div className="mt-2 space-y-1 text-xs text-stone-300">
            <div>左键点击地面：O(1) 虚拟平面拾取并移动</div>
            <div>按住 Shift + 左键：慢走模式（默认跑步）</div>
            <div>鼠标滚轮：限定区间视距缩放（锁定 45° 等距视角）</div>
          </div>
        </div>

        {/* 右上角：坐标映射与性能红线面板 */}
        <div className="pointer-events-auto w-72 rounded border border-amber-700/40 bg-stone-950/85 p-4 text-xs shadow-xl backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between border-b border-stone-800 pb-2">
            <span className="font-semibold text-amber-200">逻辑网格 & 渲染指标</span>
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
              <span className="text-stone-400">内核最近回执</span>
              {lastClick ? (
                <span className={lastClick.accepted ? 'text-amber-200' : 'text-red-400'}>
                  #{lastClick.tick} ({lastClick.target.x},{lastClick.target.y}){' '}
                  {lastClick.accepted ? 'OK' : 'BLOCK'}
                </span>
              ) : (
                <span className="text-stone-500">等待点击</span>
              )}
            </div>

            <div className="my-2 border-t border-stone-800 pt-2">
              <div className="flex justify-between">
                <span className="text-stone-400">DrawCalls (红线≤35)</span>
                <span
                  className={metrics.drawCalls <= 35 ? 'text-emerald-400' : 'text-red-400'}
                >
                  {metrics.drawCalls}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">当前三角面</span>
                <span>{metrics.triangles.toLocaleString()}</span>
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

      {/* 底部：架构通道状态条 */}
      <div className="flex justify-center">
        <div className="rounded-full border border-stone-800 bg-stone-950/75 px-4 py-1 text-[11px] text-stone-400 backdrop-blur-sm">
          三频分离通道已就绪：WebGL 3D（底层） · 2D Overlay（中层穿透） · React/Zustand（顶层低频） · 20Hz Headless Core
        </div>
      </div>
    </div>
  );
};
