import type { MonsterAIState, SkillId } from './combat';
import type {
  EntitySnapshot,
  PlayerAppearance,
  PlayerHudStats,
  WorldSnapshot,
} from './entity';
import type { Direction8, GridCoord, MoveMode } from './grid';
import type { GroundLootSnapshot } from './loot';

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
      readonly type: 'MAP_CHANGED';
      readonly tick: number;
      readonly mapId: string;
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
      readonly type: 'ENTITY_SPAWNED';
      readonly tick: number;
      readonly entity: EntitySnapshot;
    }
  | {
      readonly type: 'ENTITY_MOVED';
      readonly tick: number;
      readonly entityId: string;
      readonly from: GridCoord;
      readonly to: GridCoord;
      readonly facing: Direction8;
      readonly mode: MoveMode;
      readonly durationMs: number;
    }
  | {
      readonly type: 'ENTITY_FACING_CHANGED';
      readonly tick: number;
      readonly entityId: string;
      readonly facing: Direction8;
    }
  | {
      readonly type: 'ENTITY_AI_STATE_CHANGED';
      readonly tick: number;
      readonly entityId: string;
      readonly aiState: MonsterAIState;
    }
  | {
      readonly type: 'APPEARANCE_CHANGED';
      readonly tick: number;
      readonly entityId: string;
      readonly appearance: PlayerAppearance;
    }
  | {
      readonly type: 'SKILL_CAST';
      readonly tick: number;
      readonly casterId: string;
      readonly skillId: SkillId;
      readonly facing: Direction8;
      readonly origin: GridCoord;
      readonly affectedTiles: readonly GridCoord[];
    }
  | {
      readonly type: 'DAMAGE_DEALT';
      readonly tick: number;
      readonly attackerId: string;
      readonly targetId: string;
      readonly targetPos: GridCoord;
      readonly skillId: SkillId;
      readonly amount: number;
      readonly isCrit: boolean;
      readonly isMiss: boolean;
      readonly targetHp: number;
      readonly targetMaxHp: number;
    }
  | {
      readonly type: 'ENTITY_HEALED';
      readonly tick: number;
      readonly entityId: string;
      readonly pos: GridCoord;
      readonly amount: number;
      readonly hp: number;
      readonly maxHp: number;
    }
  | {
      readonly type: 'ENTITY_DIED';
      readonly tick: number;
      readonly entityId: string;
      readonly killerId: string | null;
      readonly pos: GridCoord;
      readonly expGained?: number;
    }
  | {
      readonly type: 'LOOT_DROPPED';
      readonly tick: number;
      readonly loot: GroundLootSnapshot;
    }
  | {
      readonly type: 'LOOT_PICKED';
      readonly tick: number;
      readonly lootId: string;
      readonly pickerId: string;
      readonly loot: GroundLootSnapshot;
    }
  | {
      readonly type: 'LOOT_EXPIRED';
      readonly tick: number;
      readonly lootId: string;
    }
  | {
      readonly type: 'PLAYER_STATS_CHANGED';
      readonly tick: number;
      readonly stats: PlayerHudStats;
      readonly logMessage?: string;
    }
  | {
      readonly type: 'SAVE_TRIGGERED';
      readonly tick: number;
      readonly reason:
        | 'level_up'
        | 'rare_loot'
        | 'equip_change'
        | 'dismantle'
        | 'enhance'
        | 'map_change';
    };
