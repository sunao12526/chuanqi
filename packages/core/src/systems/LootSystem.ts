import {
  ITEM_TEMPLATES,
  type AffixStat,
  type GroundLootSnapshot,
  type GridCoord,
  type ItemAffix,
  type ItemInstance,
  type ItemQuality,
  type MonsterTemplate,
} from '@chuanqi/shared';

interface AffixDef {
  stat: AffixStat;
  min: number;
  max: number;
  format: (v: number) => string;
}

const AFFIX_POOL: readonly AffixDef[] = [
  { stat: 'atkMax', min: 2, max: 8, format: (v) => `攻击上限 +${v}` },
  { stat: 'def', min: 2, max: 6, format: (v) => `防御 +${v}` },
  { stat: 'hpMax', min: 20, max: 70, format: (v) => `生命 +${v}` },
  { stat: 'critRate', min: 2, max: 6, format: (v) => `暴击率 +${v}%` },
  { stat: 'lifesteal', min: 2, max: 5, format: (v) => `吸血 +${v}%` },
  { stat: 'luck', min: 1, max: 2, format: (v) => `幸运 +${v}` },
];

export interface ActiveGroundLoot {
  readonly snapshot: GroundLootSnapshot;
  remainingMs: number;
}

/**
 * 分级掉落池与极品词条生成器（含 Boss 专属稀有掉落池与伪随机保底计数）
 */
export class LootSystem {
  private nextLootSeq = 1;
  private nextItemSeq = 1;
  private elitePityCounter = 0;
  private bossPityCounter = 0;

  public rollDropsForMonster(
    template: MonsterTemplate,
    dropPositions: readonly GridCoord[],
    rng: () => number
  ): GroundLootSnapshot[] {
    const drops: GroundLootSnapshot[] = [];
    let posIdx = 0;
    const nextPos = (): GridCoord => {
      const p = dropPositions[posIdx % dropPositions.length] ?? { x: 0, y: 0 };
      posIdx += 1;
      return { ...p };
    };

    // 1. 金币池
    if (template.isBoss || rng() < 0.85) {
      const baseGold = template.isBoss ? 360 : template.isElite ? 75 : 24;
      const goldAmount = Math.round(baseGold + rng() * baseGold * 0.8 + template.level * 5);
      drops.push({
        lootId: `loot_${this.nextLootSeq++}`,
        pos: nextPos(),
        kind: 'gold',
        name: `${goldAmount} 金币`,
        quality: template.isBoss ? 'orange' : 'white',
        goldAmount,
      });
    }

    // 2. 消耗品池
    if (template.isBoss || rng() < (template.isElite ? 0.55 : 0.3)) {
      drops.push({
        lootId: `loot_${this.nextLootSeq++}`,
        pos: nextPos(),
        kind: 'potion',
        name: '强效金创药',
        quality: 'green',
      });
    }

    // 3. Boss 专属多件高阶掉落池（必爆 2 件紫/橙装，含保底极品赤月/屠龙）
    if (template.isBoss) {
      for (let i = 0; i < 2; i++) {
        const orangeChance = 0.42 + this.bossPityCounter * 0.2;
        const quality: ItemQuality = rng() < orangeChance ? 'orange' : 'purple';
        if (quality === 'orange') this.bossPityCounter = 0;
        else this.bossPityCounter += 1;

        const item = this.generateEquipmentInstance(quality, true, template.level, rng);
        drops.push({
          lootId: `loot_${this.nextLootSeq++}`,
          pos: nextPos(),
          kind: 'equipment',
          name: item.name,
          quality: item.quality,
          item,
        });
      }
      return drops;
    }

    // 4. 常规/精英装备池
    const baseEquipChance = template.isElite ? 0.72 + this.elitePityCounter * 0.12 : 0.42;
    if (rng() < baseEquipChance) {
      const quality = this.rollQuality(template.isElite, rng);
      if (template.isElite) {
        if (quality === 'purple' || quality === 'orange') this.elitePityCounter = 0;
        else this.elitePityCounter += 1;
      }
      const item = this.generateEquipmentInstance(quality, false, template.level, rng);
      drops.push({
        lootId: `loot_${this.nextLootSeq++}`,
        pos: nextPos(),
        kind: 'equipment',
        name: item.name,
        quality: item.quality,
        item,
      });
    } else if (template.isElite) {
      this.elitePityCounter += 1;
    }

    return drops;
  }

  private rollQuality(isElite: boolean, rng: () => number): ItemQuality {
    const r = rng();
    if (isElite) {
      if (r < 0.14 + this.elitePityCounter * 0.04) return 'orange';
      if (r < 0.44) return 'purple';
      if (r < 0.78) return 'blue';
      return 'green';
    }
    if (r < 0.04) return 'orange';
    if (r < 0.16) return 'purple';
    if (r < 0.42) return 'blue';
    if (r < 0.75) return 'green';
    return 'white';
  }

  private generateEquipmentInstance(
    quality: ItemQuality,
    allowBossOnly: boolean,
    monsterLevel: number,
    rng: () => number
  ): ItemInstance {
    const eligible = ITEM_TEMPLATES.filter((t) => {
      if (t.bossOnly && !allowBossOnly) return false;
      if (allowBossOnly && t.setId) return true;
      return t.minLevel <= monsterLevel + 4;
    });
    const pool = eligible.length > 0 ? eligible : ITEM_TEMPLATES;
    const tpl = pool[Math.floor(rng() * pool.length)] ?? ITEM_TEMPLATES[0]!;

    const affixCountByQuality: Record<ItemQuality, number> = {
      white: 0,
      green: 1,
      blue: 2,
      purple: 3,
      orange: 4,
    };
    const count = affixCountByQuality[quality];
    const affixes: ItemAffix[] = [];
    const used = new Set<AffixStat>();

    for (let i = 0; i < count; i++) {
      const candidates = AFFIX_POOL.filter((a) => !used.has(a.stat));
      if (candidates.length === 0) break;
      const pick = candidates[Math.floor(rng() * candidates.length)]!;
      used.add(pick.stat);
      const rawVal = pick.min + Math.floor(rng() * (pick.max - pick.min + 1));
      const value =
        pick.stat === 'critRate' || pick.stat === 'lifesteal' ? rawVal / 100 : rawVal;
      affixes.push({
        stat: pick.stat,
        value,
        label: pick.format(rawVal),
      });
    }

    const prefix =
      quality === 'orange'
        ? '极品·'
        : quality === 'purple'
        ? '史诗·'
        : quality === 'blue'
        ? '精良·'
        : '';

    return {
      instanceId: `item_${this.nextItemSeq++}`,
      templateId: tpl.id,
      name: `${prefix}${tpl.name}`,
      slot: tpl.slot,
      quality,
      enhanceLevel: 0,
      baseStats: { ...tpl.baseStats },
      affixes,
      setId: tpl.setId,
    };
  }
}
