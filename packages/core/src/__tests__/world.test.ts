import { describe, expect, it } from 'vitest';
import {
  DARK_MINE_MAP_CONFIG,
  DEMON_HALL_MAP_CONFIG,
  MAX_FRAME_DELTA_MS,
  MONSTER_TEMPLATES,
  TEST_MAP_CONFIG,
  TICK_MS,
  TILE_SIZE,
  type GameEvent,
  type ItemInstance,
} from '@chuanqi/shared';
import {
  GameWorld,
  GridMap,
  createSignedSnapshot,
  findPathAStar,
  getSkillAffectedTiles,
  resolveDamage,
  verifySaveSnapshot,
} from '../index';

describe('Stage 1~4 Headless Core Verification (Node.js Zero-DOM)', () => {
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

    for (let i = 0; i < 7; i++) world.stepTick();
    world.enqueueCommand({ type: 'STEP_MOVE', direction: 2, mode: 'walk' });
    world.stepTick();
    expect(world.getSnapshot().player.pos).toEqual({ x: 27, y: 24 });
  });

  it('resolves luck-weighted damage and half-moon fan grid geometry', () => {
    const tiles = getSkillAffectedTiles({ x: 10, y: 10 }, 2, 'fan_front');
    expect(tiles).toHaveLength(4);

    const dmg = resolveDamage(
      { minAtk: 10, maxAtk: 50, def: 0, luck: 9, critRate: 0, lifesteal: 0.1 },
      0,
      'fire_sword',
      () => 0.5
    );
    expect(dmg.isMiss).toBe(false);
    expect(dmg.amount).toBe(Math.round(50 * 2.25));
  });

  it('supports equipment enhancement (+1~+12) and set bonuses (2pc / 4pc)', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const beforeAtk = world.getSnapshot().playerStats.maxAtk;
    const beforeGold = world.getSnapshot().playerStats.gold;

    // +0 -> +1 为 100% 安全强化
    world.enqueueCommand({ type: 'ENHANCE_ITEM', targetKind: 'equipped', slot: 'weapon' });
    world.stepTick();

    const afterEnh = world.getSnapshot().playerStats;
    expect(afterEnh.equipped.weapon?.enhanceLevel).toBe(1);
    expect(afterEnh.maxAtk).toBeGreaterThan(beforeAtk);
    expect(afterEnh.gold).toBeLessThan(beforeGold);

    // 验证穿戴 2 件圣战套装激活 (2) 套装加成
    const saintWeapon: ItemInstance = {
      instanceId: 'sw_1',
      templateId: 'judgment_rod',
      name: '裁决之杖',
      slot: 'weapon',
      quality: 'purple',
      enhanceLevel: 0,
      baseStats: { minAtk: 18, maxAtk: 44, critRate: 0.08 },
      affixes: [],
      setId: 'saint_war',
    };
    const saintHelm: ItemInstance = {
      instanceId: 'sh_1',
      templateId: 'saint_helmet',
      name: '圣战头盔',
      slot: 'helmet',
      quality: 'purple',
      enhanceLevel: 0,
      baseStats: { def: 12, hpMax: 95 },
      affixes: [],
      setId: 'saint_war',
    };

    const snap = world.exportSaveSnapshot();
    const withSet = createSignedSnapshot(snap.mapId, {
      ...snap.player,
      equipped: { ...snap.player.equipped, weapon: saintWeapon, helmet: saintHelm },
    });
    expect(world.loadSaveSnapshot(withSet)).toBe(true);

    const setSummary = world.getSnapshot().playerStats.activeSets.find(
      (s) => s.setId === 'saint_war'
    );
    expect(setSummary?.equippedCount).toBe(2);
    expect(setSummary?.activeDescriptions).toHaveLength(1);
  });

  it('teleports across progressive maps and spawns Crimson Demon Lord Boss', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const events: GameEvent[] = [];
    world.subscribe((e) => events.push(e));

    world.enqueueCommand({ type: 'TELEPORT_MAP', targetMapId: DARK_MINE_MAP_CONFIG.id });
    world.stepTick();
    expect(world.getSnapshot().mapId).toBe(DARK_MINE_MAP_CONFIG.id);

    world.enqueueCommand({ type: 'TELEPORT_MAP', targetMapId: DEMON_HALL_MAP_CONFIG.id });
    world.stepTick();
    const hallSnap = world.getSnapshot();
    expect(hallSnap.mapId).toBe(DEMON_HALL_MAP_CONFIG.id);
    const boss = hallSnap.entities.find((e) => e.isBoss);
    expect(boss).toBeDefined();
    expect(boss?.name).toContain('赤月魔君');
    expect(events.some((e) => e.type === 'MAP_CHANGED' && e.mapId === DEMON_HALL_MAP_CONFIG.id)).toBe(true);
  });

  it('serializes minimal save snapshot across maps and rejects tampered checksums', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    world.enqueueCommand({ type: 'TELEPORT_MAP', targetMapId: DARK_MINE_MAP_CONFIG.id });
    world.stepTick();

    const snap = world.exportSaveSnapshot(1700000000000);
    expect(verifySaveSnapshot(snap)).toBe(true);
    expect(snap.mapId).toBe(DARK_MINE_MAP_CONFIG.id);

    const tampered = { ...snap, player: { ...snap.player, gold: 9999999 } };
    expect(verifySaveSnapshot(tampered)).toBe(false);

    const restored = new GameWorld(TEST_MAP_CONFIG);
    expect(restored.loadSaveSnapshot(snap)).toBe(true);
    expect(restored.getSnapshot().mapId).toBe(DARK_MINE_MAP_CONFIG.id);
  });

  it('spawns Lv.1 scarecrow monsters in Luoxia Outskirts with GLB modelUrl configured', () => {
    const world = new GameWorld(TEST_MAP_CONFIG);
    const scarecrows = world
      .getSnapshot()
      .entities.filter((e) => e.kind === 'monster' && e.templateId === 'scarecrow');
    expect(scarecrows.length).toBeGreaterThanOrEqual(3);
    expect(MONSTER_TEMPLATES.scarecrow?.modelUrl).toBe('/assets/models/scarecrow.glb');
  });
});
