import type { SkillId } from './combat';
import type { Direction8, GridCoord, MoveMode } from './grid';
import type { EquipSlot, ItemQuality } from './loot';

/**
 * 表现层 -> 逻辑内核 标准化输入指令（纯可序列化扁平结构）
 */
export type GameCommand =
  | {
      readonly type: 'CLICK_TILE';
      readonly target: GridCoord;
      readonly mode: MoveMode;
    }
  | {
      readonly type: 'STEP_MOVE';
      readonly direction: Direction8;
      readonly mode: MoveMode;
    }
  | {
      readonly type: 'STOP_MOVE';
    }
  | {
      readonly type: 'ATTACK_ENTITY';
      readonly targetEntityId: string;
    }
  | {
      readonly type: 'USE_SKILL';
      readonly skillId: SkillId;
      readonly targetEntityId?: string;
      readonly targetTile?: GridCoord;
    }
  | {
      readonly type: 'PICKUP_LOOT';
      readonly lootId?: string;
    }
  | {
      readonly type: 'USE_POTION';
    }
  | {
      readonly type: 'EQUIP_ITEM';
      readonly itemInstanceId: string;
    }
  | {
      readonly type: 'UNEQUIP_ITEM';
      readonly slot: EquipSlot;
    }
  | {
      readonly type: 'SORT_BAG';
    }
  | {
      readonly type: 'DISMANTLE_ITEM';
      readonly itemInstanceId: string;
    }
  | {
      readonly type: 'ENHANCE_ITEM';
      readonly targetKind: 'equipped' | 'bag';
      readonly slot?: EquipSlot;
      readonly itemInstanceId?: string;
    }
  | {
      readonly type: 'SET_LOOT_FILTER';
      readonly minQuality: ItemQuality;
    }
  | {
      readonly type: 'TELEPORT_MAP';
      readonly targetMapId: string;
      readonly targetSpawn?: GridCoord;
    };
