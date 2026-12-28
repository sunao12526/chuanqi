import {
  TILE_SIZE,
  TileType,
  type Direction8,
  type GridCoord,
  type MapConfig,
} from '@chuanqi/shared';

/**
 * 纯逻辑整数网格地图（零渲染依赖）
 */
export class GridMap {
  public readonly id: string;
  public readonly name: string;
  public readonly width: number;
  public readonly height: number;
  private readonly tiles: Uint8Array;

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

  public isWalkable(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    return this.getTile(x, y) !== TileType.Blocked;
  }

  private setTile(x: number, y: number, tile: TileType): void {
    this.tiles[y * this.width + x] = tile;
  }

  /**
   * 逻辑网格坐标 -> 3D 世界平面中心点 (wx, wz)
   */
  public static gridToWorldCenter(coord: GridCoord): { wx: number; wz: number } {
    return {
      wx: (coord.x + 0.5) * TILE_SIZE,
      wz: (coord.y + 0.5) * TILE_SIZE,
    };
  }

  /**
   * 3D 世界平面点 (wx, wz) -> 整数逻辑网格坐标（向下取整）
   */
  public static worldToGrid(wx: number, wz: number): GridCoord {
    return {
      x: Math.floor(wx / TILE_SIZE),
      y: Math.floor(wz / TILE_SIZE),
    };
  }

  /**
   * 计算从 from 到 to 的 8 方向离散朝向
   */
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
