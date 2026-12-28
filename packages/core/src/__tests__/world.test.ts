import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_DELTA_MS,
  TEST_MAP_CONFIG,
  TICK_MS,
  TILE_SIZE,
  type GameEvent,
} from '@chuanqi/shared';
import { GameWorld, GridMap } from '../index';

describe('Stage 1 Headless Core Verification (Node.js Zero-DOM)', () => {
  it('enforces 20Hz fixed timestep and clamps delta to 200ms', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);

    // 49ms 不足 1 个逻辑刻（50ms）
    expect(world.advance(TICK_MS - 1)).toBe(0);
    expect(world.getTick()).toBe(0);

    // 补足 1ms 后推进 1 刻
    expect(world.advance(1)).toBe(1);
    expect(world.getTick()).toBe(1);

    // 模拟切换标签页返回产生 5000ms 巨大时间差，应被钳制在 200ms（最多 4 刻）
    const stepped = world.advance(5000);
    expect(stepped).toBe(MAX_FRAME_DELTA_MS / TICK_MS);
    expect(world.getTick()).toBe(5);
  });

  it('converts world coordinates to integer grid coordinates accurately', () => {
    const center = GridMap.gridToWorldCenter({ x: 10, y: 15 });
    expect(center.wx).toBeCloseTo(10.5 * TILE_SIZE);
    expect(center.wz).toBeCloseTo(15.5 * TILE_SIZE);

    expect(GridMap.worldToGrid(center.wx, center.wz)).toEqual({ x: 10, y: 15 });
    expect(GridMap.worldToGrid(0.01, 0.01)).toEqual({ x: 0, y: 0 });
    expect(GridMap.worldToGrid(TILE_SIZE - 0.001, TILE_SIZE + 0.001)).toEqual({ x: 0, y: 1 });
  });

  it('processes CLICK_TILE commands and blocks unwalkable boundary walls', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const events: GameEvent[] = [];
    world.subscribe((evt) => events.push(evt));

    // 1. 点击边界城墙 (0, 0) 应被拒绝
    world.enqueueCommand({ type: 'CLICK_TILE', target: { x: 0, y: 0 }, mode: 'run' });
    world.stepTick();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'TILE_CLICK_RESULT',
      target: { x: 0, y: 0 },
      walkable: false,
      accepted: false,
    });
    expect(world.getSnapshot().player.pos).toEqual(TEST_MAP_CONFIG.playerSpawn);

    // 2. 点击安全区内可行走格子 (25, 24) 应接受并广播 ENTITY_MOVED
    events.length = 0;
    world.enqueueCommand({ type: 'CLICK_TILE', target: { x: 25, y: 24 }, mode: 'run' });
    world.stepTick();

    expect(events.map((e) => e.type)).toEqual(['TILE_CLICK_RESULT', 'ENTITY_MOVED']);
    expect(world.getSnapshot().player.pos).toEqual({ x: 25, y: 24 });
  });
});
