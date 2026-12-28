import React, { useEffect, useRef } from 'react';
import {
  QUALITY_COLOR_CSS,
  WORLD_MAPS,
  WORLD_MAP_LIST,
} from '@chuanqi/shared';
import { useStage1Store } from '../bridge/store';

interface MinimapProps {
  onResetZoom: () => void;
  onTeleportMap: (mapId: string) => void;
}

const SIZE = 148;

export const Minimap: React.FC<MinimapProps> = ({ onResetZoom, onTeleportMap }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapId = useStage1Store((s) => s.mapId);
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

    const mapCfg = WORLD_MAPS[mapId] ?? WORLD_MAP_LIST[0]!;
    const scaleX = SIZE / mapCfg.width;
    const scaleY = SIZE / mapCfg.height;

    ctx.fillStyle = '#14110f';
    ctx.fillRect(0, 0, SIZE, SIZE);

    // 安全区
    const sz = mapCfg.safeZoneCenter;
    const sr = mapCfg.safeZoneRadius;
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
    for (const z of mapCfg.spawnZones) {
      ctx.beginPath();
      ctx.arc(z.center.x * scaleX, z.center.y * scaleY, z.radius * scaleX, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 静态阻挡物
    ctx.fillStyle = '#3f3a34';
    for (const prop of mapCfg.props) {
      if (!prop.blocksMovement) continue;
      ctx.fillRect(prop.pos.x * scaleX, prop.pos.y * scaleY, Math.max(2, scaleX), Math.max(2, scaleY));
    }

    // 传送门（蓝色菱形）
    ctx.fillStyle = '#38bdf8';
    for (const pt of mapCfg.portals) {
      ctx.fillRect(pt.pos.x * scaleX - 2.5, pt.pos.y * scaleY - 2.5, 5, 5);
    }

    // 怪物 / Boss / 掉落点
    for (const b of blips) {
      if (b.kind === 'loot') {
        ctx.fillStyle = b.quality ? QUALITY_COLOR_CSS[b.quality] : '#facc15';
        ctx.fillRect(b.x * scaleX - 1, b.y * scaleY - 1, 3, 3);
      } else if (b.kind === 'boss') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(b.x * scaleX, b.y * scaleY, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = b.kind === 'elite' ? '#fb923c' : '#ef4444';
        ctx.beginPath();
        ctx.arc(b.x * scaleX, b.y * scaleY, b.kind === 'elite' ? 2.8 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 主角
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(playerGrid.x * scaleX, playerGrid.y * scaleY, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }, [mapId, playerGrid, blips]);

  return (
    <div className="pointer-events-auto flex flex-col items-end gap-1.5 rounded border border-amber-700/50 bg-stone-950/88 p-2.5 text-[11px] shadow-xl backdrop-blur-sm">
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

      {/* 跨图快捷传送按钮 */}
      <div className="grid w-full grid-cols-3 gap-1 text-[10px]">
        {WORLD_MAP_LIST.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onTeleportMap(m.id)}
            className={`rounded border py-0.5 transition ${
              m.id === mapId
                ? 'border-amber-500 bg-amber-900/50 text-amber-200'
                : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-200'
            }`}
          >
            {m.name.slice(0, 2)}
          </button>
        ))}
      </div>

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
