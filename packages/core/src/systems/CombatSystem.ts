import {
  DIR8_OFFSETS,
  WARRIOR_SKILLS,
  type Direction8,
  type GridCoord,
  type SkillAreaShape,
  type SkillId,
} from '@chuanqi/shared';

export interface CombatantStats {
  minAtk: number;
  maxAtk: number;
  def: number;
  luck: number;
  critRate: number;
  lifesteal: number;
}

export interface ActionLock {
  readonly kind: 'move' | 'attack';
  remainingMs: number;
  /** 当 remainingMs <= cancelWindowMs 时，允许被移动指令提前打断（经典“走砍”手感） */
  readonly cancelWindowMs: number;
}

export interface DamageResult {
  readonly amount: number;
  readonly isCrit: boolean;
  readonly isMiss: boolean;
  readonly lifestealAmount: number;
}

/**
 * 根据逻辑网格几何模板计算范围技能命中的所有网格坐标
 */
export function getSkillAffectedTiles(
  origin: GridCoord,
  facing: Direction8,
  shape: SkillAreaShape,
  explicitTarget?: GridCoord
): GridCoord[] {
  if (shape === 'single') {
    if (explicitTarget) return [{ ...explicitTarget }];
    const [dx, dy] = DIR8_OFFSETS[facing] ?? [0, 1];
    return [{ x: origin.x + dx, y: origin.y + dy }];
  }

  // fan_front（半月弯刀）：正前 + 左右 45° + 右侧 90° 共 4 格经典扇形
  const indices: Direction8[] = [
    ((facing + 7) % 8) as Direction8,
    facing,
    ((facing + 1) % 8) as Direction8,
    ((facing + 2) % 8) as Direction8,
  ];
  return indices.map((dir) => {
    const [dx, dy] = DIR8_OFFSETS[dir] ?? [0, 1];
    return { x: origin.x + dx, y: origin.y + dy };
  });
}

/**
 * 核心伤害结算流水线：
 * 命中/闪避 -> 基础伤害区间随机（引入幸运值提高触发上限概率）-> 暴击与防御减伤 -> 吸血
 */
export function resolveDamage(
  attacker: CombatantStats,
  defenderDef: number,
  skillId: SkillId,
  rng: () => number
): DamageResult {
  const skill = WARRIOR_SKILLS[skillId];

  // 1. 命中判定（默认 95% 基础命中）
  if (rng() > 0.95) {
    return { amount: 0, isCrit: false, isMiss: true, lifestealAmount: 0 };
  }

  // 2. 基础攻击区间随机 + 经典“幸运值”机制（幸运 >= 9 必出上限伤害）
  const clampedLuck = Math.max(0, Math.min(9, attacker.luck));
  const maxRollChance = clampedLuck / 9;
  let baseAtk: number;
  if (rng() < maxRollChance) {
    baseAtk = attacker.maxAtk;
  } else {
    const span = Math.max(0, attacker.maxAtk - attacker.minAtk);
    baseAtk = attacker.minAtk + rng() * span;
  }

  // 3. 技能倍率与暴击判定
  const critChance = Math.min(0.85, attacker.critRate + skill.bonusCritRate);
  const isCrit = rng() < critChance;
  const critMult = isCrit ? 1.65 : 1.0;

  // 4. 防御减伤（保底至少造成 1 点伤害）
  const rawDamage = baseAtk * skill.damageMultiplier * critMult;
  const finalDamage = Math.max(1, Math.round(rawDamage - defenderDef * 0.75));
  const lifestealAmount =
    attacker.lifesteal > 0 ? Math.max(1, Math.round(finalDamage * attacker.lifesteal)) : 0;

  return {
    amount: finalDamage,
    isCrit,
    isMiss: false,
    lifestealAmount,
  };
}

export function canAcceptMoveDuringLock(lock: ActionLock | null): boolean {
  if (!lock) return true;
  if (lock.kind === 'move') return false;
  // 攻击后摇末尾允许走位取消（走砍）
  return lock.remainingMs <= lock.cancelWindowMs;
}
