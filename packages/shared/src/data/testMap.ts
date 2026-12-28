import type { MapConfig, PropPlacement } from '../types/config';

const MAP_WIDTH = 48;
const MAP_HEIGHT = 48;

/**
 * 确定性伪随机生成器（保证跨端/跨次加载测试地图完全一致）
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildTestMapProps(): PropPlacement[] {
  const props: PropPlacement[] = [];
  const occupied = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;

  const addProp = (prop: PropPlacement) => {
    const k = key(prop.pos.x, prop.pos.y);
    if (occupied.has(k)) return;
    occupied.add(k);
    props.push(prop);
  };

  // 1. 地图四周城墙边界（留出整齐的暗黑遗迹轮廓）
  for (let x = 0; x < MAP_WIDTH; x++) {
    addProp({ kind: 'wall', pos: { x, y: 0 }, blocksMovement: true });
    addProp({ kind: 'wall', pos: { x, y: MAP_HEIGHT - 1 }, blocksMovement: true });
  }
  for (let y = 1; y < MAP_HEIGHT - 1; y++) {
    addProp({ kind: 'wall', pos: { x: 0, y }, blocksMovement: true });
    addProp({ kind: 'wall', pos: { x: MAP_WIDTH - 1, y }, blocksMovement: true });
  }

  // 2. 新手安全区四角石柱与火把（中心 24,24）
  const sanctuaryCorners: ReadonlyArray<readonly [number, number]> = [
    [20, 20],
    [28, 20],
    [20, 28],
    [28, 28],
  ];
  for (const [x, y] of sanctuaryCorners) {
    addProp({ kind: 'pillar', pos: { x, y }, scale: 1.15, blocksMovement: true });
  }
  const torchSpots: ReadonlyArray<readonly [number, number]> = [
    [22, 20],
    [26, 20],
    [22, 28],
    [26, 28],
    [14, 14],
    [34, 34],
  ];
  for (const [x, y] of torchSpots) {
    addProp({ kind: 'torch', pos: { x, y }, blocksMovement: true });
  }

  // 3. 若干小型遗迹石墙掩体（测试障碍物点击拦截与后续 A* 绕行）
  const ruinWalls: ReadonlyArray<readonly [number, number]> = [
    [15, 22], [15, 23], [15, 24], [15, 25],
    [33, 22], [33, 23], [33, 24],
    [22, 13], [23, 13], [24, 13], [25, 13],
    [23, 35], [24, 35], [25, 35],
  ];
  for (const [x, y] of ruinWalls) {
    addProp({ kind: 'wall', pos: { x, y }, scale: 0.9, blocksMovement: true });
  }

  // 4. 批量散布暗黑枯木与岩石（由 Three.js InstancedMesh 合批渲染）
  const rng = createSeededRng(20261228);
  const isReservedArea = (x: number, y: number): boolean => {
    // 避开中心安全区与十字主干道
    if (Math.abs(x - 24) <= 5 && Math.abs(y - 24) <= 5) return true;
    if (Math.abs(x - 24) <= 1 || Math.abs(y - 24) <= 1) return true;
    // 避开两个刷怪区圆心
    if (Math.hypot(x - 12, y - 12) <= 3.5) return true;
    if (Math.hypot(x - 36, y - 35) <= 3.5) return true;
    return false;
  };

  for (let i = 0; i < 140; i++) {
    const x = 2 + Math.floor(rng() * (MAP_WIDTH - 4));
    const y = 2 + Math.floor(rng() * (MAP_HEIGHT - 4));
    if (isReservedArea(x, y)) continue;
    const isTree = rng() > 0.38;
    addProp({
      kind: isTree ? 'tree' : 'rock',
      pos: { x, y },
      scale: 0.8 + rng() * 0.55,
      rotationY: rng() * Math.PI * 2,
      blocksMovement: true,
    });
  }

  return props;
}

export const TEST_MAP_CONFIG: MapConfig = {
  id: 'map_luoxia_outskirts',
  name: '落霞荒郊（测试地图）',
  width: MAP_WIDTH,
  height: MAP_HEIGHT,
  playerSpawn: { x: 24, y: 24 },
  safeZoneCenter: { x: 24, y: 24 },
  safeZoneRadius: 4,
  props: buildTestMapProps(),
  spawnZones: [
    {
      id: 'zone_skeleton_north',
      label: '白骨荒坡刷怪区',
      center: { x: 12, y: 12 },
      radius: 5,
      monsterTemplateId: 'skeleton_warrior',
      maxCount: 6,
    },
    {
      id: 'zone_zombie_south',
      label: '矿洞废墟刷怪区',
      center: { x: 36, y: 35 },
      radius: 5,
      monsterTemplateId: 'mine_zombie',
      maxCount: 6,
    },
  ],
};
