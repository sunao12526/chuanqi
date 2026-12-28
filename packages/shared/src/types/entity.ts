import type { MonsterAIState } from './combat';
import type { Direction8, GridCoord } from './grid';
import type {
  ActiveSetSummary,
  EquipSlot,
  GroundLootSnapshot,
  ItemInstance,
  ItemQuality,
} from './loot';

export type EntityKind = 'player' | 'monster' | 'npc';

export interface PlayerAppearance {
  readonly weaponTemplateId: string | null;
  readonly weaponQuality: ItemQuality | null;
  readonly armorTemplateId: string | null;
  readonly wingsTemplateId: string | null;
}

export interface EntitySnapshot {
  readonly id: string;
  readonly kind: EntityKind;
  readonly templateId?: string;
  readonly name: string;
  readonly pos: GridCoord;
  readonly facing: Direction8;
  readonly hp: number;
  readonly maxHp: number;
  readonly mp: number;
  readonly maxMp: number;
  readonly level: number;
  readonly alive: boolean;
  readonly aiState?: MonsterAIState;
  readonly isElite?: boolean;
  readonly isBoss?: boolean;
  readonly weaponId: string | null;
  readonly appearance?: PlayerAppearance;
}

export interface PlayerHudStats {
  readonly hp: number;
  readonly maxHp: number;
  readonly mp: number;
  readonly maxMp: number;
  readonly level: number;
  readonly exp: number;
  readonly nextLevelExp: number;
  readonly gold: number;
  readonly potions: number;
  readonly bagCount: number;
  readonly bagCapacity: number;
  readonly killCount: number;
  readonly minAtk: number;
  readonly maxAtk: number;
  readonly def: number;
  readonly luck: number;
  readonly critRate: number;
  readonly lifesteal: number;
  readonly lootFilterQuality: ItemQuality;
  readonly equipped: Partial<Record<EquipSlot, ItemInstance>>;
  readonly bag: readonly ItemInstance[];
  readonly activeSets: readonly ActiveSetSummary[];
  readonly cooldownsMs: Readonly<Record<string, number>>;
}

export interface WorldSnapshot {
  readonly tick: number;
  readonly mapId: string;
  readonly player: EntitySnapshot;
  readonly playerStats: PlayerHudStats;
  readonly entities: readonly EntitySnapshot[];
  readonly loots: readonly GroundLootSnapshot[];
}
