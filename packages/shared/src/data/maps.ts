import type { MapConfig, PropPlacement } from '../types/config';
import { TEST_MAP_CONFIG } from './testMap';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function addPerimeterWalls(
  width: number,
  height: number,
  addProp: (p: PropPlacement) => void
): void {
  for (let x = 0; x < width; x++) {
    addProp({ kind: 'wall', pos: { x, y: 0 }, blocksMovement: true });
    addProp({ kind: 'wall', pos: { x, y: height - 1 }, blocksMovement: true });
  }
  for (let y = 1; y < height - 1; y++) {
    addProp({ kind: 'wall', pos: { x: 0, y }, blocksMovement: true });
    addProp({ kind: 'wall', pos: { x: width - 1, y }, blocksMovement: true });
  }
}

function buildDarkMineMap(): MapConfig {
  const width = 44;
  const height = 44;
  const props: PropPlacement[] = [];
  const occupied = new Set<string>();
  const addProp = (p: PropPlacement) => {
    const k = `${p.pos.x},${p.pos.y}`;
    if (occupied.has(k)) return;
    occupied.add(k);
    props.push(p);
  };

  addPerimeterWalls(width, height, addProp);

  // 矿洞通道石壁与火把
  for (let x = 14; x <= 28; x++) {
    if (x === 21 || x === 22) continue;
    addProp({ kind: 'wall', pos: { x, y: 18 }, blocksMovement: true });
    addProp({ kind: 'wall', pos: { x, y: 28 }, blocksMovement: true });
  }
  const torches: ReadonlyArray<readonly [number, number]> = [
    [7, 7], [11, 7], [20, 17], [23, 17], [20, 29], [23, 29], [35, 35],
  ];
  for (const [x, y] of torches) {
    addProp({ kind: 'torch', pos: { x, y }, blocksMovement: true });
  }

  const rng = createSeededRng(4041228);
  for (let i = 0; i < 95; i++) {
    const x = 2 + Math.floor(rng() * (width - 4));
    const y = 2 + Math.floor(rng() * (height - 4));
    if (Math.hypot(x - 8, y - 8) <= 5) continue;
    if (Math.hypot(x - 36, y - 36) <= 5) continue;
    if (Math.abs(x - 21) <= 2) continue;
    addProp({
      kind: rng() > 0.35 ? 'rock' : 'pillar',
      pos: { x, y },
      scale: 0.85 + rng() * 0.45,
      rotationY: rng() * Math.PI * 2,
      blocksMovement: true,
    });
  }

  return {
    id: 'map_dark_mine',
    name: '幽暗矿洞',
    subtitle: '中阶刷宝地牢 · 产出圣战套装',
    theme: 'mine',
    recommendedLevel: 'Lv.5–12',
    width,
    height,
    playerSpawn: { x: 8, y: 8 },
    safeZoneCenter: { x: 8, y: 8 },
    safeZoneRadius: 3,
    props,
    spawnZones: [
      {
        id: 'mine_spiders',
        label: '血煞蛛穴',
        center: { x: 30, y: 12 },
        radius: 5,
        monsterTemplateId: 'blood_spider',
        maxCount: 6,
      },
      {
        id: 'mine_wardens',
        label: '尸王殿前厅',
        center: { x: 16, y: 34 },
        radius: 5,
        monsterTemplateId: 'mine_warden',
        maxCount: 4,
      },
    ],
    portals: [
      {
        id: 'portal_back_outskirts',
        label: '返回·落霞荒郊',
        pos: { x: 5, y: 8 },
        targetMapId: 'map_luoxia_outskirts',
        targetSpawn: { x: 39, y: 8 },
        minLevel: 1,
        colorHex: 0x38bdf8,
      },
      {
        id: 'portal_to_demon_hall',
        label: '前往·魔焰殿堂 (Boss)',
        pos: { x: 38, y: 38 },
        targetMapId: 'map_demon_hall',
        targetSpawn: { x: 20, y: 34 },
        minLevel: 5,
        colorHex: 0xf97316,
      },
    ],
  };
}

function buildDemonHallMap(): MapConfig {
  const width = 40;
  const height = 40;
  const props: PropPlacement[] = [];
  const occupied = new Set<string>();
  const addProp = (p: PropPlacement) => {
    const k = `${p.pos.x},${p.pos.y}`;
    if (occupied.has(k)) return;
    occupied.add(k);
    props.push(p);
  };

  addPerimeterWalls(width, height, addProp);

  // 魔殿对称神柱与烈焰火盆
  for (let y = 10; y <= 30; y += 5) {
    addProp({ kind: 'pillar', pos: { x: 11, y }, scale: 1.35, blocksMovement: true });
    addProp({ kind: 'pillar', pos: { x: 29, y }, scale: 1.35, blocksMovement: true });
    addProp({ kind: 'torch', pos: { x: 13, y }, blocksMovement: true });
    addProp({ kind: 'torch', pos: { x: 27, y }, blocksMovement: true });
  }

  return {
    id: 'map_demon_hall',
    name: '魔焰殿堂',
    subtitle: '终极 Boss 殿堂 · 掉落屠龙宝刀与赤月套装',
    theme: 'demon_hall',
    recommendedLevel: 'Lv.12–30',
    width,
    height,
    playerSpawn: { x: 20, y: 34 },
    safeZoneCenter: { x: 20, y: 34 },
    safeZoneRadius: 3,
    props,
    spawnZones: [
      {
        id: 'hall_guards_west',
        label: '西侧烈焰卫队',
        center: { x: 15, y: 22 },
        radius: 4,
        monsterTemplateId: 'flame_guard',
        maxCount: 3,
      },
      {
        id: 'hall_guards_east',
        label: '东侧烈焰卫队',
        center: { x: 25, y: 22 },
        radius: 4,
        monsterTemplateId: 'flame_guard',
        maxCount: 3,
      },
      {
        id: 'hall_boss_throne',
        label: '赤月魔君王座',
        center: { x: 20, y: 12 },
        radius: 3,
        monsterTemplateId: 'crimson_demon_lord',
        maxCount: 1,
      },
    ],
    portals: [
      {
        id: 'portal_back_mine',
        label: '返回·幽暗矿洞',
        pos: { x: 20, y: 37 },
        targetMapId: 'map_dark_mine',
        targetSpawn: { x: 35, y: 36 },
        minLevel: 1,
        colorHex: 0x38bdf8,
      },
    ],
  };
}

export const DARK_MINE_MAP_CONFIG: MapConfig = buildDarkMineMap();
export const DEMON_HALL_MAP_CONFIG: MapConfig = buildDemonHallMap();

export const WORLD_MAPS: Readonly<Record<string, MapConfig>> = {
  [TEST_MAP_CONFIG.id]: TEST_MAP_CONFIG,
  [DARK_MINE_MAP_CONFIG.id]: DARK_MINE_MAP_CONFIG,
  [DEMON_HALL_MAP_CONFIG.id]: DEMON_HALL_MAP_CONFIG,
};

export const WORLD_MAP_LIST: readonly MapConfig[] = [
  TEST_MAP_CONFIG,
  DARK_MINE_MAP_CONFIG,
  DEMON_HALL_MAP_CONFIG,
];
