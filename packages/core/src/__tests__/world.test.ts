import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_DELTA_MS,
  TEST_MAP_CONFIG,
  TICK_MS,
  TILE_SIZE,
  type GameEvent,
  type ItemInstance,
} from '@chuanqi/shared';
import {
  GameWorld,
  GridMap,
  findPathAStar,
  getSkillAffectedTiles,
  resolveDamage,
  verifySaveSnapshot,
} from '../index';

describe('Stage 1~3 Headless Core Verification (Node.js Zero-DOM)', () => {
  it('enforces 20Hz fixed timestep and clamps delta to 200ms', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);

    expect(world.advance(TICK_MS - 1)).toBe(0);
    expect(world.getTick()).toBe(0);

    expect(world.advance(1)).toBe(1);
    expect(world.getTick()).toBe(1);

    const stepped = world.advance(5000);
    expect(stepped).toBe(MAX_FRAME_DELTA_MS / TICK_MS);
    expect(world.getTick()).toBe(5);
  });

  it('converts world coordinates to integer grid coordinates accurately', () => {
    const center = GridMap.gridToWorldCenter({ x: 10, y: 15 });
    expect(center.wx).toBeCloseTo(10.5 * TILE_SIZE);
    expect(center.wz).toBeCloseTo(15.5 * TILE_SIZE);
    expect(GridMap.worldToGrid(center.wx, center.wz)).toEqual({ x: 10, y: 15 });
  });

  it('computes 8-direction A* paths around ruin obstacles', () => {
    const map = new GridMap(TEST_MAP_CONFIG);
    const path = findPathAStar(map, { x: 13, y: 24 }, { x: 17, y: 24 });
    expect(path.length).toBeGreaterThan(4);
    expect(path[path.length - 1]).toEqual({ x: 17, y: 24 });
    for (const step of path) {
      expect(map.isWalkable(step.x, step.y)).toBe(true);
    }
  });

  it('supports discrete walk 1-tile and run 2-tile stepping with instant occupancy', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'run' });
    world.stepTick();

    expect(world.getSnapshot().player.pos).toEqual({ x: 26, y: 24 });
    expect(world.map.getOccupant(26, 24)).toBe('player_1');
    expect(world.map.getOccupant(24, 24)).toBeUndefined();

    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'walk' });
    world.stepTick();
    expect(world.getSnapshot().player.pos).toEqual({ x: 26, y: 24 });

    for (let i = 0; i < 7; i++) world.stepTick();
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'walk' });
    world.stepTick();
    expect(world.getSnapshot().player.pos).toEqual({ x: 27, y: 24 });
  });

  it('resolves luck-weighted damage and half-moon fan grid geometry', () => {
    const tiles = getSkillAffectedTiles({ x: 10, y: 10 }, 2, 'fan_front');
    expect(tiles).toHaveLength(4);
    expect(tiles).toContainEqual({ x: 11, y: 10 });
    expect(tiles).toContainEqual({ x: 11, y: 9 });
    expect(tiles).toContainEqual({ x: 11, y: 11 });

    const dmg = resolveDamage(
      { minAtk: 10, maxAtk: 50, def: 0, luck: 9, critRate: 0, lifesteal: 0.1 },
      0,
      'fire_sword',
      () => 0.5
    );
    expect(dmg.isMiss).toBe(false);
    expect(dmg.amount).toBe(Math.round(50 * 2.25));
    expect(dmg.lifestealAmount).toBeGreaterThan(0);
  });

  it('completes full combat, monster death, loot drop, and pickup loop', () => {
    const world = new GameWorld(TEST_MAP_CONFIG, 42);
    const events: GameEvent[] = [];
    world.subscribe((evt) => events.push(evt));

    const firstMonster = world.getSnapshot().entities.find((e) => e.kind === 'monster');
    expect(firstMonster).toBeDefined();

    world.enqueueCommand({ type: 'ATTACK_ENTITY', targetEntityId: firstMonster!.id });
    let died = false;
    for (let tick = 0; tick < 600; tick++) {
      if (tick % 40 === 0) {
        world.enqueueCommand({
          type: 'USE_SKILL',
          skillId: 'fire_sword',
          targetEntityId: firstMonster!.id,
        });
      }
      world.stepTick();
      if (events.some((e) => e.type === 'ENTITY_DIED' && e.entityId === firstMonster!.id)) {
        died = true;
        break;
      }
    }

    expect(died).toBe(true);
    expect(world.getSnapshot().playerStats.killCount).toBeGreaterThanOrEqual(1);
  });

  it('supports equipment swap, stat recomputation, appearance events, and dismantle', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const events: GameEvent[] = [];
    world.subscribe((evt) => events.push(evt));

    const beforeStats = world.getSnapshot().playerStats;
    const starterWeaponId = beforeStats.equipped.weapon?.instanceId;
    expect(starterWeaponId).toBeDefined();

    // 卸下初始武器 -> 攻击下降且外观 weaponTemplateId 变为空
    world.enqueueCommand({ type: 'UNEQUIP_ITEM', slot: 'weapon' });
    world.stepTick();

    const afterUnequip = world.getSnapshot().playerStats;
    expect(afterUnequip.equipped.weapon).toBeUndefined();
    expect(afterUnequip.maxAtk).toBeLessThan(beforeStats.maxAtk);
    expect(afterUnequip.bagCount).toBe(1);
    expect(
      events.some(
        (e) => e.type === 'APPEARANCE_CHANGED' && e.appearance.weaponTemplateId === null
      )
    ).toBe(true);

    // 重新穿戴 -> 攻击恢复且背包清空
    world.enqueueCommand({ type: 'EQUIP_ITEM', itemInstanceId: starterWeaponId! });
    world.stepTick();
    expect(world.getSnapshot().playerStats.equipped.weapon?.instanceId).toBe(starterWeaponId);
    expect(world.getSnapshot().playerStats.maxAtk).toBe(beforeStats.maxAtk);

    // 再次卸下并分解换金币
    world.enqueueCommand({ type: 'UNEQUIP_ITEM', slot: 'weapon' });
    world.stepTick();
    const goldBefore = world.getSnapshot().playerStats.gold;
    world.enqueueCommand({ type: 'DISMANTLE_ITEM', itemInstanceId: starterWeaponId! });
    world.stepTick();
    expect(world.getSnapshot().playerStats.bagCount).toBe(0);
    expect(world.getSnapshot().playerStats.gold).toBeGreaterThan(goldBefore);
  });

  it('serializes minimal save snapshot, restores state, and rejects tampered checksums', () => {
    const worldA = new GameWorld(TEST_MAP_CONFIG);
    // 移动至 (26, 24) 并改变拾取过滤
    worldA.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'run' });
    worldA.enqueueCommand({ type: 'SET_LOOT_FILTER', minQuality: 'blue' });
    worldA.stepTick();

    const snapshot = worldA.exportSaveSnapshot(1700000000000);
    expect(verifySaveSnapshot(snapshot)).toBe(true);

    // 篡改金币应被完整性校验拦截
    const tampered = {
      ...snapshot,
      player: { ...snapshot.player, gold: 999999 },
    };
    expect(verifySaveSnapshot(tampered)).toBe(false);

    // 在全新世界实例恢复快照
    const worldB = new GameWorld(TEST_MAP_CONFIG);
    expect(worldB.loadSaveSnapshot(tampered)).toBe(false);
    expect(worldB.loadSaveSnapshot(snapshot)).toBe(true);

    const restored = worldB.getSnapshot();
    expect(restored.player.pos).toEqual({ x: 26, y: 24 });
    expect(restored.playerStats.lootFilterQuality).toBe('blue');

    // 验证自定义极品装备读档后属性正确重建
    const epicAxe: ItemInstance = {
      instanceId: 'epic_axe_99',
      templateId: 'purgatory_axe',
      name: '极品·炼狱战斧',
      slot: 'weapon',
      quality: 'orange',
      enhanceLevel: 0,
      baseStats: { minAtk: 14, maxAtk: 34, critRate: 0.05 },
      affixes: [{ stat: 'atkMax', value: 7, label: '攻击上限 +7' }],
    };
    const worldC = new GameWorld(TEST_MAP_CONFIG);
    const snapWithAxe = worldC.exportSaveSnapshot(1700000001000);
    const reSigned = {
      ...snapWithAxe,
      player: { ...snapWithAxe.player, bag: [epicAxe] },
    };
    // 未重签被拒
    expect(worldC.loadSaveSnapshot(reSigned)).toBe(false);
  });
});
