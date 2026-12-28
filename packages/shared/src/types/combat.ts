export type SkillId = 'basic_slash' | 'half_moon' | 'fire_sword';

export type SkillAreaShape = 'single' | 'fan_front';

export type MonsterAIState = 'idle' | 'patrol' | 'chase' | 'attack' | 'return' | 'dead';

export interface SkillTemplate {
  readonly id: SkillId;
  readonly name: string;
  readonly keyHint: string;
  readonly mpCost: number;
  readonly cooldownMs: number;
  readonly windupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
  readonly range: number;
  readonly damageMultiplier: number;
  readonly bonusCritRate: number;
  readonly areaShape: SkillAreaShape;
}

export interface MonsterTemplate {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly maxHp: number;
  readonly minAtk: number;
  readonly maxAtk: number;
  readonly def: number;
  readonly moveStepMs: number;
  readonly attackRange: number;
  readonly aggroRadius: number;
  readonly leashRadius: number;
  readonly attackCooldownMs: number;
  readonly respawnMs: number;
  readonly expReward: number;
  readonly colorHex: number;
  readonly accentHex: number;
  readonly scale: number;
  readonly isElite: boolean;
  readonly isBoss?: boolean;
  readonly modelUrl?: string;
}
