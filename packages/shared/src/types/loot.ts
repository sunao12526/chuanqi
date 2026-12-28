import type { GridCoord } from './grid';

export type ItemQuality = 'white' | 'green' | 'blue' | 'purple' | 'orange';

export type EquipSlot = 'weapon' | 'armor' | 'helmet' | 'ring' | 'wings';

export type AffixStat = 'atkMax' | 'def' | 'critRate' | 'lifesteal' | 'hpMax' | 'luck';

export type EquipmentSetId = 'saint_war' | 'crimson_demon';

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

export interface EquipmentSetBonus {
  readonly piecesRequired: number;
  readonly description: string;
  readonly minAtk?: number;
  readonly maxAtk?: number;
  readonly def?: number;
  readonly hpMax?: number;
  readonly critRate?: number;
  readonly lifesteal?: number;
  readonly luck?: number;
}

export interface EquipmentSetConfig {
  readonly id: EquipmentSetId;
  readonly name: string;
  readonly bonuses: readonly EquipmentSetBonus[];
}

export interface ActiveSetSummary {
  readonly setId: EquipmentSetId;
  readonly name: string;
  readonly equippedCount: number;
  readonly activeDescriptions: readonly string[];
}

export interface ItemTemplate {
  readonly id: string;
  readonly name: string;
  readonly slot: EquipSlot;
  readonly minLevel: number;
  readonly baseStats: EquipBaseStats;
  readonly visualColorHex: number;
  readonly setId?: EquipmentSetId;
  /** 仅限高阶/Boss 掉落池产出 */
  readonly bossOnly?: boolean;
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
  readonly setId?: EquipmentSetId;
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

export const MAX_ENHANCE_LEVEL = 12;

export function getEnhanceGoldCost(currentLevel: number): number {
  return Math.round(60 * Math.pow(1.45, currentLevel));
}

export function getEnhanceSuccessRate(currentLevel: number): number {
  if (currentLevel < 5) return 1.0;
  return Math.max(0.35, 1.0 - (currentLevel - 4) * 0.08);
}

/** 每强化 +1 级，装备基础攻/防/生命属性提升 12% */
export function getEnhanceMultiplier(enhanceLevel: number): number {
  return 1 + enhanceLevel * 0.12;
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
