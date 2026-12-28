import type { Direction8, GridCoord } from './grid';

export type EntityKind = 'player' | 'monster' | 'npc';

export interface EntitySnapshot {
  readonly id: string;
  readonly kind: EntityKind;
  readonly name: string;
  readonly pos: GridCoord;
  readonly facing: Direction8;
  readonly hp: number;
  readonly maxHp: number;
  readonly mp: number;
  readonly maxMp: number;
  readonly level: number;
  /** 当前穿戴武器模板 ID（阶段三实时挂点换装使用） */
  readonly weaponId: string | null;
}

export interface WorldSnapshot {
  readonly tick: number;
  readonly mapId: string;
  readonly player: EntitySnapshot;
  readonly entities: readonly EntitySnapshot[];
}
