import type { SkillId, SkillTemplate } from '../types/combat';

export const WARRIOR_SKILLS: Readonly<Record<SkillId, SkillTemplate>> = {
  basic_slash: {
    id: 'basic_slash',
    name: '基础剑术',
    keyHint: 'LMB',
    mpCost: 0,
    cooldownMs: 650,
    windupMs: 150,
    activeMs: 50,
    recoveryMs: 200,
    range: 1,
    damageMultiplier: 1.0,
    bonusCritRate: 0,
    areaShape: 'single',
  },
  half_moon: {
    id: 'half_moon',
    name: '半月弯刀',
    keyHint: '1',
    mpCost: 8,
    cooldownMs: 1800,
    windupMs: 150,
    activeMs: 50,
    recoveryMs: 200,
    range: 1,
    damageMultiplier: 1.15,
    bonusCritRate: 0.08,
    areaShape: 'fan_front',
  },
  fire_sword: {
    id: 'fire_sword',
    name: '烈火剑法',
    keyHint: '2',
    mpCost: 16,
    cooldownMs: 4000,
    windupMs: 200,
    activeMs: 50,
    recoveryMs: 250,
    range: 1,
    damageMultiplier: 2.25,
    bonusCritRate: 0.25,
    areaShape: 'single',
  },
};

export const WARRIOR_SKILL_LIST: readonly SkillTemplate[] = [
  WARRIOR_SKILLS.basic_slash,
  WARRIOR_SKILLS.half_moon,
  WARRIOR_SKILLS.fire_sword,
];
