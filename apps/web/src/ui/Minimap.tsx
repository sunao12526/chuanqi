import React, { useEffect, useRef } from 'react';
import { QUALITY_COLOR_CSS, TEST_MAP_CONFIG } from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';

interface MinimapProps {
  onResetZoom: () => void;
}

const SIZE = 144;

/**
 * 右上角轻量级实时小地图（标注主角、安全区、刷怪区、普通/精英怪与高阶掉落光柱）
 */
export const Minimap: React.FC<MinimapProps> = ({ onResetZoom }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapName = useStage1Store((s) => s.mapName);
  const playerGrid = useStage1Store((s) => s.playerGrid);
  const blips = useStage1Store((s) => s.minimapBlips);
  const metrics = useStage1Store((s) => s.metrics);
  const showGridLines = useStage1Store((s) => s.showGridLines);
  const toggleGridLines = useStage1Store((s) => s.toggleGridLines);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scaleX = SIZE / TEST_MAP_CONFIG.width;
    const scaleY = SIZE / TEST_MAP_CONFIG.height;

    ctx.fillStyle = '#14110f';
    ctx.fillRect(0, 0, SIZE, SIZE);

    // 安全区
    const sz = TEST_MAP_CONFIG.safeZoneCenter;
    const sr = TEST_MAP_CONFIG.safeZoneRadius;
    ctx.fillStyle = 'rgba(180, 145, 78, 0.22)';
    ctx.fillRect(
      (sz.x - sr) * scaleX,
      (sz.y - sr) * scaleY,
      (sr * 2 + 1) * scaleX,
      (sr * 2 + 1) * scaleY
    );

    // 刷怪区
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.lineWidth = 1;
    for (const z of TEST_MAP_CONFIG.spawnZones) {
      ctx.beginPath();
      ctx.arc(z.center.x * scaleX, z.center.y * scaleY, z.radius * scaleX, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 静态阻挡物
    ctx.fillStyle = '#3f3a34';
    for (const prop of TEST_MAP_CONFIG.props) {
      if (!prop.blocksMovement) continue;
      ctx.fillRect(prop.pos.x * scaleX, prop.pos.y * scaleY, Math.max(2, scaleX), Math.max(2, scaleY));
    }

    // 动态怪物与高阶掉落点
    for (const b of blips) {
      if (b.kind === 'loot') {
        ctx.fillStyle = b.quality ? QUALITY_COLOR_CSS[b.quality] : '#facc15';
        ctx.fillRect(b.x * scaleX - 1, b.y * scaleY - 1, 3, 3);
      } else {
        ctx.fillStyle = b.kind === 'elite' ? '#fb923c' : '#ef4444';
        ctx.beginPath();
        ctx.arc(b.x * scaleX, b.y * scaleY, b.kind === 'elite' ? 3 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 主角位置（亮绿点）
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(playerGrid.x * scaleX, playerGrid.y * scaleY, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }, [playerGrid, blips]);

  return (
    <div className="pointer-events-auto flex flex-col items-end gap-1.5 rounded border border-amber-700/50 bg-stone-950/85 p-2.5 text-[11px] shadow-xl backdrop-blur-sm">
      <div className="flex w-full items-center justify-between gap-2 text-amber-200">
        <span className="font-semibold">{mapName}</span>
        <span className="font-mono text-stone-400">
          ({playerGrid.x},{playerGrid.y})
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={SIZE}
        height={SIZE}
        className="rounded border border-stone-800"
      />

      <div className="flex w-full items-center justify-between font-mono text-[10px] text-stone-400">
        <span className={metrics.fps >= 55 ? 'text-emerald-400' : 'text-amber-400'}>
          {metrics.fps} FPS
        </span>
        <span>DC:{metrics.drawCalls}</span>
        <span>{metrics.zoom.toFixed(1)}x</span>
      </div>

      <div className="flex w-full gap-1.5 text-[10px]">
        <button
          type="button"
          onClick={toggleGridLines}
          className="flex-1 rounded border border-stone-700 bg-stone-900 py-0.5 text-stone-300 hover:bg-stone-800"
        >
          {showGridLines ? '藏网格' : '显网格'}
        </button>
        <button
          type="button"
          onClick={onResetZoom}
          className="flex-1 rounded border border-stone-700 bg-stone-900 py-0.5 text-stone-300 hover:bg-stone-800"
        >
          重置视角
        </button>
      </div>
    </div>
  );
};
