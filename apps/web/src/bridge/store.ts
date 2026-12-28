import { create } from 'zustand';
import {
  TEST_MAP_CONFIG,
  type GridCoord,
  type ItemQuality,
  type PlayerHudStats,
} from '@chuanqi/shared';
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
  kind: 'monster' | 'elite' | 'boss' | 'loot';
  quality?: ItemQuality;
}

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export type ActiveModal = 'none' | 'inventory' | 'system';

interface GameUiStore {
  mapId: string;
  mapName: string;
  playerName: string;
  playerGrid: GridCoord;
  playerStats: PlayerHudStats;
  bossHud: BossHudInfo | null;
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
    mapId: string,
    mapName: string,
    playerName: string,
    playerGrid: GridCoord,
    stats: PlayerHudStats
  ) => void;
  setPlayerGrid: (coord: GridCoord) => void;
  setPlayerStats: (stats: PlayerHudStats, logMessage?: string) => void;
  setBossHud: (boss: BossHudInfo | null) => void;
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
  gold: 180,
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
  activeSets: [],
  cooldownsMs: { basic_slash: 0, half_moon: 0, fire_sword: 0 },
};

export const useStage1Store = create<GameUiStore>((set) => ({
  mapId: TEST_MAP_CONFIG.id,
  mapName: TEST_MAP_CONFIG.name,
  playerName: '落霞战神',
  playerGrid: { x: 24, y: 24 },
  playerStats: INITIAL_STATS,
  bossHud: null,
  hover: { coord: null, walkable: false },
  showGridLines: false,
  metrics: { fps: 60, drawCalls: 0, triangles: 0, zoom: 1 },
  logs: [
    {
      id: logSeq++,
      text: '欢迎来到落霞荒郊！刷怪升级后可通过传送门或右上角地图传送前往幽暗矿洞与魔焰殿堂挑战赤月魔君。',
    },
  ],
  activeModal: 'none',
  minimapBlips: [],
  lastSavedAt: null,
  saveStatusText: '自动存档就绪',
  saveSlots: [],

  setWorldMeta: (mapId, mapName, playerName, playerGrid, playerStats) =>
    set({ mapId, mapName, playerName, playerGrid, playerStats }),
  setPlayerGrid: (playerGrid) => set({ playerGrid }),
  setPlayerStats: (playerStats, logMessage) =>
    set((state) => ({
      playerStats,
      logs: logMessage
        ? [...state.logs.slice(-14), { id: logSeq++, text: logMessage }]
        : state.logs,
    })),
  setBossHud: (bossHud) => set({ bossHud }),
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
