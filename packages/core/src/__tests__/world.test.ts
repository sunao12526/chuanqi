import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_DELTA_MS,
  TEST_MAP_CONFIG,
  TICK_MS,
  TILE_SIZE,
  type GameEvent,
} from '@chuanqi/shared';
import {
  GameWorld,
  GridMap,
  findPathAStar,
  getSkillAffectedTiles,
  resolveDamage,
} from '../index';

describe('Stage 1 & Stage 2 Headless Core Verification (Node.js Zero-DOM)', () => {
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
    // 地图在 x=15, y=22..25 处有石墙掩体
    const path = findPathAStar(map, { x: 13, y: 24 }, { x: 17, y: 24 });
    expect(path.length).toBeGreaterThan(4);
    expect(path[path.length - 1]).toEqual({ x: 17, y: 24 });
    for (const step of path) {
      expect(map.isWalkable(step.x, step.y)).toBe(true);
    }
  });

  it('supports discrete walk 1-tile and run 2-tile stepping with instant occupancy', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const events: GameEvent[] = [];
    world.subscribe((evt) => events.push(evt));

    // 向东跑 2 格：从 (24,24) 一步推进至 (26,24)
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'run' });
    world.stepTick();

    expect(world.getSnapshot().player.pos).toEqual({ x: 26, y: 24 });
    expect(world.map.getOccupant(26, 24)).toBe('player_1');
    expect(world.map.getOccupant(24, 24)).toBeUndefined();

    // 动作锁期间再发移动指令应被忽略
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'walk' });
    world.stepTick();
    expect(world.getSnapshot().player.pos).toEqual({ x: 26, y: 24 });

    // 等待 350ms 动作锁结束（7 逻辑刻）后再向东走 1 格
    for (let i = 0; i < 7; i++) world.stepTick();
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'walk' });
    world.stepTick();
    expect(world.getSnapshot().player.pos).toEqual({ x: 27, y: 24 });
  });

  it('resolves luck-weighted damage and half-moon fan grid geometry', () => {
    const tiles = getSkillAffectedTiles({ x: 10, y: 10 }, 2, 'fan_front');
    expect(tiles).toHaveLength(4);
    expect(tiles).toContainEqual({ x: 11, y: 10 }); // E
    expect(tiles).toContainEqual({ x: 11, y: 9 });  // NE
    expect(tiles).toContainEqual({ x: 11, y: 11 }); // SE

    // 幸运=9 必出上限伤害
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

    const snap = world.getSnapshot();
    const firstMonster = snap.entities.find((e) => e.kind === 'monster');
    expect(firstMonster).toBeDefined();

    // 寻路靠近目标怪物并发起持续攻击直至击杀
    world.enqueueCommand({ type: 'ATTACK_ENTITY', targetEntityId: firstMonster!.id });
    let died = false;
    for (let tick = 0; tick < 600; tick++) {
      // 间隔穿插烈火剑法加速击杀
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

    const droppedEvent = events.find((e) => e.type === 'LOOT_DROPPED');
    if (droppedEvent && droppedEvent.type === 'LOOT_DROPPED') {
      world.enqueueCommand({ type: 'PICKUP_LOOT', lootId: droppedEvent.loot.lootId });
      world.stepTick();
      const picked = events.some(
        (e) => e.type === 'LOOT_PICKED' && e.lootId === droppedEvent.loot.lootId
      );
      expect(picked).toBe(true);
    }
  });
});
