/** 整数逻辑网格坐标（严禁在内核中使用浮点数坐标） */
export interface GridCoord {
  readonly x: number;
  readonly y: number;
}

/** 8 方向枚举：0=北, 1=东北, 2=东, 3=东南, 4=南, 5=西南, 6=西, 7=西北 */
export type Direction8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** 地图格子静态类型 */
export const TileType = {
  Walkable: 0,
  Blocked: 1,
  SafeZone: 2,
} as const;

export type TileType = (typeof TileType)[keyof typeof TileType];

/** 移动步进模式：走 1 格 / 跑 2 格 */
export type MoveMode = 'walk' | 'run';
