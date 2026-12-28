import { create } from 'zustand';
import type { GridCoord } from '@chuanqi/shared';

interface HoverState {
  coord: GridCoord | null;
  walkable: boolean;
}

interface ClickReceipt {
  target: GridCoord;
  walkable: boolean;
  accepted: boolean;
  tick: number;
}

interface RenderMetrics {
  fps: number;
  drawCalls: number;
  triangles: number;
  zoom: number;
}

interface Stage1UiStore {
  mapName: string;
  playerName: string;
  playerGrid: GridCoord;
  hover: HoverState;
  lastClick: ClickReceipt | null;
  showGridLines: boolean;
  metrics: RenderMetrics;
  setWorldMeta: (mapName: string, playerName: string, playerGrid: GridCoord) => void;
  setPlayerGrid: (coord: GridCoord) => void;
  setHover: (coord: GridCoord | null, walkable: boolean) => void;
  setLastClick: (receipt: ClickReceipt) => void;
  toggleGridLines: () => void;
  setMetrics: (metrics: RenderMetrics) => void;
}

/**
 * 低频业务 UI 状态仓库（严禁写入每帧变化的 3D 像素坐标或动画进度）
 */
export const useStage1Store = create<Stage1UiStore>((set) => ({
  mapName: '落霞荒郊（测试地图）',
  playerName: '落霞战神',
  playerGrid: { x: 24, y: 24 },
  hover: { coord: null, walkable: false },
  lastClick: null,
  showGridLines: true,
  metrics: { fps: 60, drawCalls: 0, triangles: 0, zoom: 1 },

  setWorldMeta: (mapName, playerName, playerGrid) =>
    set({ mapName, playerName, playerGrid }),
  setPlayerGrid: (playerGrid) => set({ playerGrid }),
  setHover: (coord, walkable) =>
    set((state) => {
      if (
        state.hover.coord?.x === coord?.x &&
        state.hover.coord?.y === coord?.y &&
        state.hover.walkable === walkable
      ) {
        return state;
      }
      return { hover: { coord, walkable } };
    }),
  setLastClick: (lastClick) => set({ lastClick }),
  toggleGridLines: () => set((state) => ({ showGridLines: !state.showGridLines })),
  setMetrics: (metrics) => set({ metrics }),
}));
