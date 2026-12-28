export type SkillId = 'basic_slash' | 'half_moon' | 'fire_sword';

export type SkillAreaShape = 'single' | 'fan_front';

export type MonsterAIState = 'idle' | 'patrol' | 'chase' | 'attack' | 'return' | 'dead';

export interface SkillTemplate {
  readonly id: SkillId;
  readonly name: string;
  readonly keyHint: string;
  readonly mpCost: number;
  readonly cooldownMs: number;
  /** 前摇耗时（毫秒，期间锁定移动） */
  readonly windupMs: number;
  /** 判定帧耗时（毫秒，期间锁定移动） */
  readonly activeMs: number;
  /** 后摇耗时（毫秒，末尾可被移动指令提前取消实现走砍） */
  readonly recoveryMs: number;
  /** 网格攻击距离（切比雪夫距离） */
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
}
