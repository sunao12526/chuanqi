import { create } from 'zustand';
import type { GridCoord, ItemQuality, PlayerHudStats } from '@chuanqi/shared';
import type { SaveSlotSummary } from '../storage/SaveManager';

interface HoverState {
  coord: GridCoord | null;
  walkable: boolean;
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

export interface MinimapBlip {
  x: number;
  y: number;
  kind: 'monster' | 'elite' | 'loot';
  quality?: ItemQuality;
}

export type ActiveModal = 'none' | 'inventory' | 'system';

interface GameUiStore {
  mapName: string;
  playerName: string;
  playerGrid: GridCoord;
  playerStats: PlayerHudStats;
  hover: HoverState;
  showGridLines: boolean;
  metrics: RenderMetrics;
  logs: CombatLogEntry[];
  activeModal: ActiveModal;
  minimapBlips: MinimapBlip[];
  lastSavedAt: number | null;
  saveStatusText: string;
  saveSlots: SaveSlotSummary[];

  setWorldMeta: (
    mapName: string,
    playerName: string,
    playerGrid: GridCoord,
    stats: PlayerHudStats
  ) => void;
  setPlayerGrid: (coord: GridCoord) => void;
  setPlayerStats: (stats: PlayerHudStats, logMessage?: string) => void;
  pushLog: (text: string) => void;
  setHover: (coord: GridCoord | null, walkable: boolean) => void;
  toggleGridLines: () => void;
  setMetrics: (metrics: RenderMetrics) => void;
  setActiveModal: (modal: ActiveModal) => void;
  toggleModal: (modal: Exclude<ActiveModal, 'none'>) => void;
  setMinimapBlips: (blips: MinimapBlip[]) => void;
  setSaveInfo: (lastSavedAt: number | null, statusText: string, slots: SaveSlotSummary[]) => void;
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
  gold: 50,
  potions: 5,
  bagCount: 0,
  bagCapacity: 40,
  killCount: 0,
  minAtk: 18,
  maxAtk: 32,
  def: 10,
  luck: 2,
  critRate: 0.12,
  lifesteal: 0.04,
  lootFilterQuality: 'white',
  equipped: {},
  bag: [],
  cooldownsMs: { basic_slash: 0, half_moon: 0, fire_sword: 0 },
};

export const useStage1Store = create<GameUiStore>((set) => ({
  mapName: '落霞荒郊（测试地图）',
  playerName: '落霞战神',
  playerGrid: { x: 24, y: 24 },
  playerStats: INITIAL_STATS,
  hover: { coord: null, walkable: false },
  showGridLines: false,
  metrics: { fps: 60, drawCalls: 0, triangles: 0, zoom: 1 },
  logs: [
    {
      id: logSeq++,
      text: '欢迎来到落霞荒郊！左键打怪、1/2 放技能、Space 拾取、B 打开背包换装、Esc 管理存档。',
    },
  ],
  activeModal: 'none',
  minimapBlips: [],
  lastSavedAt: null,
  saveStatusText: '自动存档就绪',
  saveSlots: [],

  setWorldMeta: (mapName, playerName, playerGrid, playerStats) =>
    set({ mapName, playerName, playerGrid, playerStats }),
  setPlayerGrid: (playerGrid) => set({ playerGrid }),
  setPlayerStats: (playerStats, logMessage) =>
    set((state) => ({
      playerStats,
      logs: logMessage
        ? [...state.logs.slice(-14), { id: logSeq++, text: logMessage }]
        : state.logs,
    })),
  pushLog: (text) =>
    set((state) => ({
      logs: [...state.logs.slice(-14), { id: logSeq++, text }],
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
  toggleGridLines: () => set((state) => ({ showGridLines: !state.showGridLines })),
  setMetrics: (metrics) => set({ metrics }),
  setActiveModal: (activeModal) => set({ activeModal }),
  toggleModal: (modal) =>
    set((state) => ({ activeModal: state.activeModal === modal ? 'none' : modal })),
  setMinimapBlips: (minimapBlips) => set({ minimapBlips }),
  setSaveInfo: (lastSavedAt, saveStatusText, saveSlots) =>
    set({ lastSavedAt, saveStatusText, saveSlots }),
}));
