import { create } from 'zustand';
import type { GridCoord, PlayerHudStats } from '@chuanqi/shared';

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

export interface CombatLogEntry {
  id: number;
  text: string;
}

interface Stage2UiStore {
  mapName: string;
  playerName: string;
  playerGrid: GridCoord;
  playerStats: PlayerHudStats;
  hover: HoverState;
  lastClick: ClickReceipt | null;
  showGridLines: boolean;
  metrics: RenderMetrics;
  logs: CombatLogEntry[];
  setWorldMeta: (
    mapName: string,
    playerName: string,
    playerGrid: GridCoord,
    stats: PlayerHudStats
  ) => void;
  setPlayerGrid: (coord: GridCoord) => void;
  setPlayerStats: (stats: PlayerHudStats, logMessage?: string) => void;
  setHover: (coord: GridCoord | null, walkable: boolean) => void;
  setLastClick: (receipt: ClickReceipt) => void;
  toggleGridLines: () => void;
  setMetrics: (metrics: RenderMetrics) => void;
}

let logSeq = 1;

const INITIAL_STATS: PlayerHudStats = {
  hp: 360,
  maxHp: 360,
  mp: 120,
  maxMp: 120,
  level: 1,
  exp: 0,
  nextLevelExp: 100,
  gold: 0,
  potions: 5,
  bagCount: 0,
  killCount: 0,
  minAtk: 18,
  maxAtk: 32,
  def: 6,
  luck: 2,
  cooldownsMs: { basic_slash: 0, half_moon: 0, fire_sword: 0 },
};

/**
 * 低频业务 UI 状态仓库（严禁写入每帧变化的 3D 像素坐标或动画进度）
 */
export const useStage1Store = create<Stage2UiStore>((set) => ({
  mapName: '落霞荒郊（测试地图）',
  playerName: '落霞战神',
  playerGrid: { x: 24, y: 24 },
  playerStats: INITIAL_STATS,
  hover: { coord: null, walkable: false },
  lastClick: null,
  showGridLines: true,
  metrics: { fps: 60, drawCalls: 0, triangles: 0, zoom: 1 },
  logs: [{ id: logSeq++, text: '欢迎来到落霞荒郊！左键点击怪物开战，按 1/2 释放技能，Space 拾取掉落。' }],

  setWorldMeta: (mapName, playerName, playerGrid, playerStats) =>
    set({ mapName, playerName, playerGrid, playerStats }),
  setPlayerGrid: (playerGrid) => set({ playerGrid }),
  setPlayerStats: (playerStats, logMessage) =>
    set((state) => ({
      playerStats,
      logs: logMessage
        ? [...state.logs.slice(-7), { id: logSeq++, text: logMessage }]
        : state.logs,
    })),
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
