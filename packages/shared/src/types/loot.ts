import type { GridCoord } from './grid';

export type ItemQuality = 'white' | 'green' | 'blue' | 'purple' | 'orange';

export type EquipSlot = 'weapon' | 'armor' | 'helmet' | 'ring' | 'wings';

export type AffixStat = 'atkMax' | 'def' | 'critRate' | 'lifesteal' | 'hpMax' | 'luck';

export interface ItemAffix {
  readonly stat: AffixStat;
  readonly value: number;
  readonly label: string;
}

export interface EquipBaseStats {
  readonly minAtk?: number;
  readonly maxAtk?: number;
  readonly def?: number;
  readonly hpMax?: number;
  readonly critRate?: number;
}

export interface ItemTemplate {
  readonly id: string;
  readonly name: string;
  readonly slot: EquipSlot;
  readonly minLevel: number;
  readonly baseStats: EquipBaseStats;
  readonly visualColorHex: number;
}

export interface ItemInstance {
  readonly instanceId: string;
  readonly templateId: string;
  readonly name: string;
  readonly slot: EquipSlot;
  readonly quality: ItemQuality;
  readonly enhanceLevel: number;
  readonly baseStats: EquipBaseStats;
  readonly affixes: readonly ItemAffix[];
}

export type LootKind = 'gold' | 'potion' | 'equipment';

export interface GroundLootSnapshot {
  readonly lootId: string;
  readonly pos: GridCoord;
  readonly kind: LootKind;
  readonly name: string;
  readonly quality: ItemQuality;
  readonly goldAmount?: number;
  readonly item?: ItemInstance;
}

export const QUALITY_RANK: Readonly<Record<ItemQuality, number>> = {
  white: 0,
  green: 1,
  blue: 2,
  purple: 3,
  orange: 4,
};

export const QUALITY_LABELS: Readonly<Record<ItemQuality, string>> = {
  white: '普通',
  green: '优秀',
  blue: '精良',
  purple: '史诗',
  orange: '极品',
};

export const SLOT_LABELS: Readonly<Record<EquipSlot, string>> = {
  weapon: '武器',
  helmet: '头盔',
  armor: '战甲',
  ring: '戒指',
  wings: '战翼',
};

export const DISMANTLE_GOLD_BY_QUALITY: Readonly<Record<ItemQuality, number>> = {
  white: 15,
  green: 40,
  blue: 100,
  purple: 260,
  orange: 600,
};

export const QUALITY_COLOR_HEX: Readonly<Record<ItemQuality, number>> = {
  white: 0xd6d3d1,
  green: 0x4ade80,
  blue: 0x38bdf8,
  purple: 0xc084fc,
  orange: 0xfb923c,
};

export const QUALITY_COLOR_CSS: Readonly<Record<ItemQuality, string>> = {
  white: '#e7e5e4',
  green: '#4ade80',
  blue: '#38bdf8',
  purple: '#c084fc',
  orange: '#fb923c',
};
