import type { GridCoord } from './grid';
import type { EquipSlot, ItemInstance, ItemQuality } from './loot';

export const SAVE_SCHEMA_VERSION = 1;

export interface SavePlayerState {
  readonly name: string;
  readonly level: number;
  readonly exp: number;
  readonly nextLevelExp: number;
  readonly hp: number;
  readonly mp: number;
  readonly pos: GridCoord;
  readonly gold: number;
  readonly potions: number;
  readonly killCount: number;
  readonly lootFilterQuality: ItemQuality;
  readonly equipped: Partial<Record<EquipSlot, ItemInstance>>;
  readonly bag: readonly ItemInstance[];
}

/**
 * 最小快照序列化结构（仅持久化动态数据，基础属性由静态表动态重建）
 */
export interface SaveSnapshot {
  readonly schemaVersion: number;
  readonly savedAt: number;
  readonly mapId: string;
  readonly player: SavePlayerState;
  /** FNV-1a 完整性摘要校验值，用于拦截篡改或写入截断的坏档 */
  readonly checksum: string;
}
