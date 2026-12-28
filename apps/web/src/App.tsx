import React, { useEffect, useRef } from 'react';
import { TEST_MAP_CONFIG } from '@chuanqi/shared';
import { LocalTransport } from './bridge/LocalTransport';
import { GameRenderer } from './renderer/GameRenderer';
import { Stage1DebugPanel } from './ui/Stage1DebugPanel';

export const App: React.FC = () => {
  const webglContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GameRenderer | null>(null);

  useEffect(() => {
    const container = webglContainerRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!container || !overlayCanvas) return;

    const transport = new LocalTransport(TEST_MAP_CONFIG);
    const renderer = new GameRenderer(
      container,
      overlayCanvas,
      transport,
      TEST_MAP_CONFIG,
      (x, y) => transport.world.map.isWalkable(x, y)
    );
    rendererRef.current = renderer;

    renderer.start();
    transport.start();

    return () => {
      transport.stop();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-obsidian">
      {/* 1. 底层 WebGL 3D 主画布 */}
      <div ref={webglContainerRef} className="absolute inset-0 h-full w-full" />

      {/* 2. 中层 2D Canvas 顶层叠加层（完全穿透鼠标事件） */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* 3. 顶层 React 低频交互界面 */}
      <Stage1DebugPanel
        onResetZoom={() => rendererRef.current?.resetZoom()}
        onCastSkill={(skillId) => rendererRef.current?.triggerSkill(skillId)}
        onPickup={() => rendererRef.current?.triggerPickupNearby()}
        onUsePotion={() => rendererRef.current?.triggerUsePotion()}
      />
    </div>
  );
};
