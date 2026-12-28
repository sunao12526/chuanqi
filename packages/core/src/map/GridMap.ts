import {
  TILE_SIZE,
  TileType,
  type Direction8,
  type GridCoord,
  type MapConfig,
} from '@chuanqi/shared';

/**
 * 纯逻辑整数网格地图（含静态阻挡与动态实体占位，零渲染依赖）
 */
export class GridMap {
  public readonly id: string;
  public readonly name: string;
  public readonly width: number;
  public readonly height: number;
  private readonly tiles: Uint8Array;
  private readonly occupants = new Map<number, string>();

  constructor(config: MapConfig) {
    this.id = config.id;
    this.name = config.name;
    this.width = config.width;
    this.height = config.height;
    this.tiles = new Uint8Array(this.width * this.height);

    // 标记安全区
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const dx = x - config.safeZoneCenter.x;
        const dy = y - config.safeZoneCenter.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= config.safeZoneRadius) {
          this.setTile(x, y, TileType.SafeZone);
        }
      }
    }

    // 写入静态阻挡物
    for (const prop of config.props) {
      if (prop.blocksMovement && this.inBounds(prop.pos.x, prop.pos.y)) {
        this.setTile(prop.pos.x, prop.pos.y, TileType.Blocked);
      }
    }
  }

  public inBounds(x: number, y: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      y >= 0 &&
      x < this.width &&
      y < this.height
    );
  }

  public getTile(x: number, y: number): TileType {
    if (!this.inBounds(x, y)) return TileType.Blocked;
    return (this.tiles[y * this.width + x] ?? TileType.Blocked) as TileType;
  }

  public isSafeZone(x: number, y: number): boolean {
    return this.getTile(x, y) === TileType.SafeZone;
  }

  /** 静态地形是否可行走（不考虑动态实体占位） */
  public isWalkable(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    return this.getTile(x, y) !== TileType.Blocked;
  }

  /** 动态通行判定：静态可行走且未被其他实体占据 */
  public isPassable(x: number, y: number, ignoreEntityId?: string): boolean {
    if (!this.isWalkable(x, y)) return false;
    const occ = this.occupants.get(this.indexOf(x, y));
    return occ === undefined || occ === ignoreEntityId;
  }

  public getOccupant(x: number, y: number): string | undefined {
    if (!this.inBounds(x, y)) return undefined;
    return this.occupants.get(this.indexOf(x, y));
  }

  public setOccupant(x: number, y: number, entityId: string): void {
    if (!this.inBounds(x, y)) return;
    this.occupants.set(this.indexOf(x, y), entityId);
  }

  public clearOccupant(x: number, y: number, entityId?: string): void {
    if (!this.inBounds(x, y)) return;
    const idx = this.indexOf(x, y);
    if (entityId === undefined || this.occupants.get(idx) === entityId) {
      this.occupants.delete(idx);
    }
  }

  public moveOccupant(from: GridCoord, to: GridCoord, entityId: string): void {
    this.clearOccupant(from.x, from.y, entityId);
    this.setOccupant(to.x, to.y, entityId);
  }

  /** 寻找目标格周边最近的可通行空闲格 */
  public findNearestFreeTile(origin: GridCoord, maxRadius = 4, ignoreEntityId?: string): GridCoord | null {
    if (this.isPassable(origin.x, origin.y, ignoreEntityId)) {
      return { ...origin };
    }
    for (let r = 1; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = origin.x + dx;
          const ny = origin.y + dy;
          if (this.isPassable(nx, ny, ignoreEntityId)) {
            return { x: nx, y: ny };
          }
        }
      }
    }
    return null;
  }

  private indexOf(x: number, y: number): number {
    return y * this.width + x;
  }

  private setTile(x: number, y: number, tile: TileType): void {
    this.tiles[y * this.width + x] = tile;
  }

  public static gridToWorldCenter(coord: GridCoord): { wx: number; wz: number } {
    return {
      wx: (coord.x + 0.5) * TILE_SIZE,
      wz: (coord.y + 0.5) * TILE_SIZE,
    };
  }

  public static worldToGrid(wx: number, wz: number): GridCoord {
    return {
      x: Math.floor(wx / TILE_SIZE),
      y: Math.floor(wz / TILE_SIZE),
    };
  }

  public static chebyshevDist(a: GridCoord, b: GridCoord): number {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  }

  public static computeFacing(from: GridCoord, to: GridCoord): Direction8 {
    const dx = Math.sign(to.x - from.x);
    const dy = Math.sign(to.y - from.y);
    if (dx === 0 && dy < 0) return 0; // N
    if (dx > 0 && dy < 0) return 1;  // NE
    if (dx > 0 && dy === 0) return 2; // E
    if (dx > 0 && dy > 0) return 3;  // SE
    if (dx === 0 && dy > 0) return 4; // S
    if (dx < 0 && dy > 0) return 5;  // SW
    if (dx < 0 && dy === 0) return 6; // W
    if (dx < 0 && dy < 0) return 7;  // NW
    return 4;
  }
}
