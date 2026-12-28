/** 逻辑内核固定帧率：20Hz（每 50ms 一个逻辑刻） */
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;

/** 外部真实帧时间差单帧步进上限（防止切标签页导致逻辑暴走） */
export const MAX_FRAME_DELTA_MS = 200;

/** 双坐标系映射：1 个逻辑网格 = 3D 渲染空间 1.5 米 */
export const TILE_SIZE = 1.5;

/** 走 1 格 / 跑 2 格动作步进耗时（毫秒） */
export const WALK_STEP_MS = 350;
export const RUN_STEP_MS = 350;

/** 地面掉落物默认过期时间（毫秒） */
export const LOOT_EXPIRE_MS = 120_000;

/** 8 方向增量（0=北/-Z 顺时针旋转） */
export const DIR8_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],  // 0: N
  [1, -1],  // 1: NE
  [1, 0],   // 2: E
  [1, 1],   // 3: SE
  [0, 1],   // 4: S
  [-1, 1],  // 5: SW
  [-1, 0],  // 6: W
  [-1, -1], // 7: NW
];
