import type { Direction8, GridCoord, MoveMode } from './grid';
import type { WorldSnapshot } from './entity';

/**
 * 逻辑内核 -> 表现层 标准化输出事件（纯可序列化扁平结构）
 */
export type GameEvent =
  | {
      readonly type: 'WORLD_INIT';
      readonly tick: number;
      readonly snapshot: WorldSnapshot;
    }
  | {
      readonly type: 'TILE_CLICK_RESULT';
      readonly tick: number;
      readonly target: GridCoord;
      readonly walkable: boolean;
      readonly accepted: boolean;
    }
  | {
      readonly type: 'ENTITY_MOVED';
      readonly tick: number;
      readonly entityId: string;
      readonly from: GridCoord;
      readonly to: GridCoord;
      readonly facing: Direction8;
      readonly mode: MoveMode;
      /** 渲染层完成平滑插值位移的建议耗时（毫秒） */
      readonly durationMs: number;
    }
  | {
      readonly type: 'ENTITY_FACING_CHANGED';
      readonly tick: number;
      readonly entityId: string;
      readonly facing: Direction8;
    };
