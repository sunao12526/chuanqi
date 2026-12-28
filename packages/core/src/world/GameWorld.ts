import {
  DIR8_OFFSETS,
  DISMANTLE_GOLD_BY_QUALITY,
  EQUIPMENT_SETS,
  ITEM_TEMPLATES,
  LOOT_EXPIRE_MS,
  MAX_ENHANCE_LEVEL,
  MAX_FRAME_DELTA_MS,
  MONSTER_TEMPLATES,
  QUALITY_RANK,
  RUN_STEP_MS,
  TICK_MS,
  WALK_STEP_MS,
  WARRIOR_SKILLS,
  WORLD_MAPS,
  getEnhanceGoldCost,
  getEnhanceMultiplier,
  getEnhanceSuccessRate,
  type ActiveSetSummary,
  type Direction8,
  type EntitySnapshot,
  type EquipSlot,
  type EquipmentSetId,
  type GameCommand,
  type GameEvent,
  type GridCoord,
  type ItemInstance,
  type ItemQuality,
  type MapConfig,
  type MoveMode,
  type PlayerAppearance,
  type PlayerHudStats,
  type SaveSnapshot,
  type SkillId,
  type WorldSnapshot,
} from '@chuanqi/shared';
import { findPathAStar } from '../map/AStar';
import { GridMap } from '../map/GridMap';
import {
  createSignedSnapshot,
  migrateSaveSnapshot,
  verifySaveSnapshot,
} from '../save/SaveSerializer';
import {
  canAcceptMoveDuringLock,
  getSkillAffectedTiles,
  resolveDamage,
  type ActionLock,
} from '../systems/CombatSystem';
import { LootSystem, type ActiveGroundLoot } from '../systems/LootSystem';
import { updateMonsterFSM, type MonsterRuntime } from '../systems/MonsterAISystem';

const BAG_CAPACITY = 40;
const MAX_PLAYER_LEVEL = 30;

const SLOT_SORT_ORDER: Readonly<Record<EquipSlot, number>> = {
  weapon: 0,
  armor: 1,
  helmet: 2,
  ring: 3,
  wings: 4,
};

interface PendingSkillHit {
  remainingMs: number;
  skillId: SkillId;
  facing: Direction8;
  origin: GridCoord;
  affectedTiles: GridCoord[];
}

interface MutablePlayer {
  id: string;
  name: string;
  pos: GridCoord;
  facing: Direction8;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  level: number;
  exp: number;
  nextLevelExp: number;
  gold: number;
  potions: number;
  killCount: number;
  minAtk: number;
  maxAtk: number;
  def: number;
  luck: number;
  critRate: number;
  lifesteal: number;
  alive: boolean;
  lootFilterQuality: ItemQuality;
  equipped: Partial<Record<EquipSlot, ItemInstance>>;
  bag: ItemInstance[];
  activeSets: ActiveSetSummary[];
  actionLock: ActionLock | null;
  movePath: GridCoord[];
  moveMode: MoveMode;
  chaseTargetId: string | null;
  cooldownsMs: Record<SkillId, number>;
  pendingHit: PendingSkillHit | null;
  mpRegenAccMs: number;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function createStarterEquip(templateId: string, instanceId: string): ItemInstance | undefined {
  const tpl = ITEM_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return undefined;
  return {
    instanceId,
    templateId: tpl.id,
    name: tpl.name,
    slot: tpl.slot,
    quality: 'white',
    enhanceLevel: 0,
    baseStats: { ...tpl.baseStats },
    affixes: [],
    setId: tpl.setId,
  };
}

/**
 * 20Hz 固定步长纯逻辑世界主控（Headless Simulation）
 * 阶段四扩充：多张递进地图切换与传送门、装备强化（+1~+12）、圣战/赤月套装激活、1~30 级成长曲线与 Boss 殿堂
 */
export class GameWorld {
  public map: GridMap;
  private mapConfig: MapConfig;
  private readonly player: MutablePlayer;
  private readonly monsters = new Map<string, MonsterRuntime>();
  private readonly groundLoots = new Map<string, ActiveGroundLoot>();
  private readonly lootSystem = new LootSystem();
  private readonly rng: () => number;

  private tick = 0;
  private accumulatorMs = 0;
  private commandQueue: GameCommand[] = [];
  private eventListeners = new Set<(event: GameEvent) => void>();

  constructor(initialMapConfig: MapConfig, seed = 20261228) {
    this.mapConfig = initialMapConfig;
    this.map = new GridMap(initialMapConfig);
    this.rng = createSeededRng(seed);

    const starterWeapon = createStarterEquip('bronze_sword', 'starter_weapon_1');
    const starterArmor = createStarterEquip('light_armor', 'starter_armor_1');

    this.player = {
      id: 'player_1',
      name: '落霞战神',
      pos: { ...initialMapConfig.playerSpawn },
      facing: 4,
      hp: 360,
      maxHp: 360,
      mp: 120,
      maxMp: 120,
      level: 1,
      exp: 0,
      nextLevelExp: 100,
      gold: 180,
      potions: 5,
      killCount: 0,
      minAtk: 12,
      maxAtk: 18,
      def: 4,
      luck: 2,
      critRate: 0.12,
      lifesteal: 0.04,
      alive: true,
      lootFilterQuality: 'white',
      equipped: {
        ...(starterWeapon ? { weapon: starterWeapon } : {}),
        ...(starterArmor ? { armor: starterArmor } : {}),
      },
      bag: [],
      activeSets: [],
      actionLock: null,
      movePath: [],
      moveMode: 'run',
      chaseTargetId: null,
      cooldownsMs: {
        basic_slash: 0,
        half_moon: 0,
        fire_sword: 0,
      },
      pendingHit: null,
      mpRegenAccMs: 0,
    };

    this.recomputePlayerStats(true);
    this.map.setOccupant(this.player.pos.x, this.player.pos.y, this.player.id);
    this.spawnInitialMonsters();
  }

  public getCurrentMapConfig(): MapConfig {
    return this.mapConfig;
  }

  /**
   * 结合基础等级成长、穿戴装备（含强化倍率）、极品词条与激活套装效果动态重建角色属性
   */
  private recomputePlayerStats(refillVitals = false): void {
    const p = this.player;
    const lvlOffset = p.level - 1;

    let maxHp = 315 + lvlOffset * 60;
    const maxMp = 120 + lvlOffset * 20;
    let minAtk = 12 + lvlOffset * 3;
    let maxAtk = 18 + lvlOffset * 5;
    let def = 4 + lvlOffset * 2;
    let luck = 2;
    let critRate = 0.12;
    let lifesteal = 0.04;

    const setCounts = new Map<EquipmentSetId, number>();

    for (const item of Object.values(p.equipped)) {
      if (!item) continue;
      const mult = getEnhanceMultiplier(item.enhanceLevel);
      minAtk += Math.round((item.baseStats.minAtk ?? 0) * mult);
      maxAtk += Math.round((item.baseStats.maxAtk ?? 0) * mult);
      def += Math.round((item.baseStats.def ?? 0) * mult);
      maxHp += Math.round((item.baseStats.hpMax ?? 0) * mult);
      critRate += item.baseStats.critRate ?? 0;

      if (item.setId) {
        setCounts.set(item.setId, (setCounts.get(item.setId) ?? 0) + 1);
      }

      for (const affix of item.affixes) {
        switch (affix.stat) {
          case 'atkMax':
            maxAtk += affix.value;
            break;
          case 'def':
            def += affix.value;
            break;
          case 'hpMax':
            maxHp += affix.value;
            break;
          case 'critRate':
            critRate += affix.value;
            break;
          case 'lifesteal':
            lifesteal += affix.value;
            break;
          case 'luck':
            luck += affix.value;
            break;
        }
      }
    }

    // 结算激活的套装效果
    const activeSets: ActiveSetSummary[] = [];
    for (const [setId, count] of setCounts.entries()) {
      const cfg = EQUIPMENT_SETS[setId];
      if (!cfg) continue;
      const activeDescriptions: string[] = [];
      for (const bonus of cfg.bonuses) {
        if (count >= bonus.piecesRequired) {
          activeDescriptions.push(bonus.description);
          minAtk += bonus.minAtk ?? 0;
          maxAtk += bonus.maxAtk ?? 0;
          def += bonus.def ?? 0;
          maxHp += bonus.hpMax ?? 0;
          critRate += bonus.critRate ?? 0;
          lifesteal += bonus.lifesteal ?? 0;
          luck += bonus.luck ?? 0;
        }
      }
      activeSets.push({
        setId,
        name: cfg.name,
        equippedCount: count,
        activeDescriptions,
      });
    }

    p.activeSets = activeSets;
    p.maxHp = maxHp;
    p.maxMp = maxMp;
    p.minAtk = minAtk;
    p.maxAtk = Math.max(minAtk, maxAtk);
    p.def = def;
    p.luck = Math.min(9, luck);
    p.critRate = Math.min(0.85, critRate);
    p.lifesteal = Math.min(0.4, lifesteal);

    if (refillVitals) {
      p.hp = p.maxHp;
      p.mp = p.maxMp;
    } else {
      p.hp = Math.min(p.hp, p.maxHp);
      p.mp = Math.min(p.mp, p.maxMp);
    }
  }

  private getPlayerAppearance(): PlayerAppearance {
    const eq = this.player.equipped;
    return {
      weaponTemplateId: eq.weapon?.templateId ?? null,
      weaponQuality: eq.weapon?.quality ?? null,
      armorTemplateId: eq.armor?.templateId ?? null,
      wingsTemplateId: eq.wings?.templateId ?? null,
    };
  }

  public switchMap(targetMapId: string, targetSpawn?: GridCoord): boolean {
    const nextConfig = WORLD_MAPS[targetMapId];
    if (!nextConfig) return false;

    this.mapConfig = nextConfig;
    this.map = new GridMap(nextConfig);
    this.monsters.clear();
    this.groundLoots.clear();

    const p = this.player;
    const spawnCandidate = targetSpawn ?? nextConfig.playerSpawn;
    const safeSpawn =
      this.map.findNearestFreeTile(spawnCandidate, 3) ?? nextConfig.playerSpawn;
    p.pos = { ...safeSpawn };
    p.movePath = [];
    p.chaseTargetId = null;
    p.actionLock = null;
    p.pendingHit = null;

    this.map.setOccupant(p.pos.x, p.pos.y, p.id);
    this.spawnInitialMonsters();

    this.emit({
      type: 'MAP_CHANGED',
      tick: this.tick,
      mapId: nextConfig.id,
      snapshot: this.getSnapshot(),
    });
    this.emitStatsChanged(`已传送至【${nextConfig.name}】（推荐 ${nextConfig.recommendedLevel}）`);
    this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'map_change' });
    return true;
  }

  public exportSaveSnapshot(savedAt = Date.now()): SaveSnapshot {
    const p = this.player;
    return createSignedSnapshot(
      this.mapConfig.id,
      {
        name: p.name,
        level: p.level,
        exp: p.exp,
        nextLevelExp: p.nextLevelExp,
        hp: p.hp,
        mp: p.mp,
        pos: { ...p.pos },
        gold: p.gold,
        potions: p.potions,
        killCount: p.killCount,
        lootFilterQuality: p.lootFilterQuality,
        equipped: { ...p.equipped },
        bag: [...p.bag],
      },
      savedAt
    );
  }

  public loadSaveSnapshot(raw: unknown): boolean {
    if (!verifySaveSnapshot(raw)) return false;
    const migrated = migrateSaveSnapshot(raw);
    const saved = migrated.player;
    const p = this.player;

    // 若存档所在地图与当前不同，先切换地图
    const targetMap = WORLD_MAPS[migrated.mapId] ?? this.mapConfig;
    if (targetMap.id !== this.mapConfig.id) {
      this.mapConfig = targetMap;
      this.map = new GridMap(targetMap);
      this.monsters.clear();
      this.groundLoots.clear();
      this.spawnInitialMonsters();
    }

    const oldPos = { ...p.pos };
    const safePos = this.map.isWalkable(saved.pos.x, saved.pos.y)
      ? this.map.findNearestFreeTile(saved.pos, 3, p.id) ?? this.mapConfig.playerSpawn
      : this.mapConfig.playerSpawn;

    this.map.moveOccupant(oldPos, safePos, p.id);
    p.name = saved.name;
    p.level = saved.level;
    p.exp = saved.exp;
    p.nextLevelExp = saved.nextLevelExp;
    p.pos = { ...safePos };
    p.gold = saved.gold;
    p.potions = saved.potions;
    p.killCount = saved.killCount;
    p.lootFilterQuality = saved.lootFilterQuality;
    p.equipped = { ...saved.equipped };
    p.bag = [...saved.bag].slice(0, BAG_CAPACITY);
    p.movePath = [];
    p.chaseTargetId = null;
    p.actionLock = null;
    p.pendingHit = null;

    this.recomputePlayerStats(false);
    p.hp = Math.min(p.maxHp, Math.max(1, saved.hp));
    p.mp = Math.min(p.maxMp, Math.max(0, saved.mp));

    this.emit({
      type: 'MAP_CHANGED',
      tick: this.tick,
      mapId: this.mapConfig.id,
      snapshot: this.getSnapshot(),
    });
    this.emit({
      type: 'APPEARANCE_CHANGED',
      tick: this.tick,
      entityId: p.id,
      appearance: this.getPlayerAppearance(),
    });
    return true;
  }

  private spawnInitialMonsters(): void {
    let seq = 1;
    for (const zone of this.mapConfig.spawnZones) {
      const tpl = MONSTER_TEMPLATES[zone.monsterTemplateId];
      if (!tpl) continue;

      for (let i = 0; i < zone.maxCount; i++) {
        const angle = (i / zone.maxCount) * Math.PI * 2;
        const dist = zone.maxCount === 1 ? 0 : 1 + (i % Math.max(1, zone.radius - 1));
        const candidate: GridCoord = {
          x: Math.round(zone.center.x + Math.cos(angle) * dist),
          y: Math.round(zone.center.y + Math.sin(angle) * dist),
        };
        const tile = this.map.findNearestFreeTile(candidate, 4);
        if (!tile) continue;

        const id = `monster_${this.mapConfig.id}_${seq++}`;
        const runtime: MonsterRuntime = {
          id,
          template: tpl,
          spawnAnchor: { ...zone.center },
          spawnRadius: zone.radius,
          pos: tile,
          facing: Math.floor(this.rng() * 8) as Direction8,
          hp: tpl.maxHp,
          maxHp: tpl.maxHp,
          alive: true,
          aiState: 'idle',
          aggroTargetId: null,
          moveCooldownMs: 0,
          attackCooldownMs: 0,
          patrolWaitMs: 800 + Math.floor(this.rng() * 1800),
          respawnRemainingMs: 0,
          returnHealAccMs: 0,
        };
        this.monsters.set(id, runtime);
        this.map.setOccupant(tile.x, tile.y, id);
      }
    }
  }

  public subscribe(listener: (event: GameEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  public emitInitSnapshot(): void {
    this.emit({
      type: 'WORLD_INIT',
      tick: this.tick,
      snapshot: this.getSnapshot(),
    });
  }

  public enqueueCommand(command: GameCommand): void {
    this.commandQueue.push(command);
  }

  public advance(rawDeltaMs: number): number {
    if (rawDeltaMs <= 0) return 0;
    const clampedDelta = Math.min(rawDeltaMs, MAX_FRAME_DELTA_MS);
    this.accumulatorMs += clampedDelta;

    let stepped = 0;
    while (this.accumulatorMs >= TICK_MS) {
      this.accumulatorMs -= TICK_MS;
      this.stepTick();
      stepped += 1;
    }
    return stepped;
  }

  public stepTick(): void {
    this.tick += 1;

    const pending = this.commandQueue;
    this.commandQueue = [];
    for (const cmd of pending) {
      this.handleCommand(cmd);
    }

    this.updatePlayer(TICK_MS);
    this.updateMonsters(TICK_MS);
    this.updatePendingSkillHit(TICK_MS);
    this.updateGroundLootExpiry(TICK_MS);
  }

  public getTick(): number {
    return this.tick;
  }

  public getPlayerBag(): readonly ItemInstance[] {
    return this.player.bag;
  }

  public getSnapshot(): WorldSnapshot {
    const playerSnap = this.buildPlayerSnapshot();
    const entities: EntitySnapshot[] = [playerSnap];
    for (const m of this.monsters.values()) {
      entities.push(this.buildMonsterSnapshot(m));
    }
    const loots = Array.from(this.groundLoots.values()).map((l) => l.snapshot);
    return {
      tick: this.tick,
      mapId: this.mapConfig.id,
      player: playerSnap,
      playerStats: this.buildPlayerHudStats(),
      entities,
      loots,
    };
  }

  private handleCommand(cmd: GameCommand): void {
    if (!this.player.alive) return;

    switch (cmd.type) {
      case 'CLICK_TILE': {
        const walkable = this.map.isWalkable(cmd.target.x, cmd.target.y);
        this.emit({
          type: 'TILE_CLICK_RESULT',
          tick: this.tick,
          target: cmd.target,
          walkable,
          accepted: walkable,
        });
        if (!walkable) return;

        this.player.chaseTargetId = null;
        if (this.player.actionLock && canAcceptMoveDuringLock(this.player.actionLock)) {
          this.player.actionLock = null;
        }
        this.player.moveMode = cmd.mode;
        this.player.movePath = findPathAStar(this.map, this.player.pos, cmd.target, {
          ignoreEntityId: this.player.id,
        });
        break;
      }

      case 'STEP_MOVE': {
        this.player.chaseTargetId = null;
        this.player.movePath = [];
        if (canAcceptMoveDuringLock(this.player.actionLock)) {
          this.player.actionLock = null;
          this.executePlayerDiscreteStep(cmd.direction, cmd.mode);
        }
        break;
      }

      case 'STOP_MOVE': {
        this.player.movePath = [];
        this.player.chaseTargetId = null;
        break;
      }

      case 'ATTACK_ENTITY': {
        const target = this.monsters.get(cmd.targetEntityId);
        if (!target || !target.alive) return;
        this.player.chaseTargetId = target.id;
        this.player.moveMode = 'run';
        break;
      }

      case 'USE_SKILL': {
        this.tryCastPlayerSkill(cmd.skillId, cmd.targetEntityId, cmd.targetTile);
        break;
      }

      case 'PICKUP_LOOT': {
        this.tryPickupLoot(cmd.lootId);
        break;
      }

      case 'USE_POTION': {
        this.tryUsePotion();
        break;
      }

      case 'EQUIP_ITEM': {
        this.tryEquipItem(cmd.itemInstanceId);
        break;
      }

      case 'UNEQUIP_ITEM': {
        this.tryUnequipItem(cmd.slot);
        break;
      }

      case 'SORT_BAG': {
        this.player.bag.sort((a, b) => {
          const qDiff = QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality];
          if (qDiff !== 0) return qDiff;
          const sDiff = SLOT_SORT_ORDER[a.slot] - SLOT_SORT_ORDER[b.slot];
          if (sDiff !== 0) return sDiff;
          return a.name.localeCompare(b.name, 'zh-CN');
        });
        this.emitStatsChanged('背包已按品质与部位一键整理');
        break;
      }

      case 'DISMANTLE_ITEM': {
        this.tryDismantleItem(cmd.itemInstanceId);
        break;
      }

      case 'ENHANCE_ITEM': {
        this.tryEnhanceItem(cmd.targetKind, cmd.slot, cmd.itemInstanceId);
        break;
      }

      case 'SET_LOOT_FILTER': {
        this.player.lootFilterQuality = cmd.minQuality;
        this.emitStatsChanged();
        break;
      }

      case 'TELEPORT_MAP': {
        this.switchMap(cmd.targetMapId, cmd.targetSpawn);
        break;
      }

      default:
        break;
    }
  }

  private tryEnhanceItem(
    targetKind: 'equipped' | 'bag',
    slot?: EquipSlot,
    itemInstanceId?: string
  ): void {
    const p = this.player;
    let target: ItemInstance | undefined;
    let bagIdx = -1;

    if (targetKind === 'equipped' && slot) {
      target = p.equipped[slot];
    } else if (targetKind === 'bag' && itemInstanceId) {
      bagIdx = p.bag.findIndex((i) => i.instanceId === itemInstanceId);
      if (bagIdx !== -1) target = p.bag[bagIdx];
    }

    if (!target) return;
    if (target.enhanceLevel >= MAX_ENHANCE_LEVEL) {
      this.emitStatsChanged(`【${target.name}】已达最高强化等级 +${MAX_ENHANCE_LEVEL}`);
      return;
    }

    const cost = getEnhanceGoldCost(target.enhanceLevel);
    if (p.gold < cost) {
      this.emitStatsChanged(`金币不足（强化需 ${cost} 金币，当前 ${p.gold} 金币）`);
      return;
    }

    p.gold -= cost;
    const rate = getEnhanceSuccessRate(target.enhanceLevel);
    const success = this.rng() < rate;

    if (success) {
      const nextLevel = target.enhanceLevel + 1;
      const updated: ItemInstance = { ...target, enhanceLevel: nextLevel };
      if (targetKind === 'equipped' && slot) {
        p.equipped[slot] = updated;
        this.recomputePlayerStats(false);
      } else if (bagIdx !== -1) {
        p.bag[bagIdx] = updated;
      }
      this.emitStatsChanged(`强化成功！【${updated.name}】提升至 +${nextLevel}（属性 +${nextLevel * 12}%）`);
    } else {
      this.emitStatsChanged(`强化失败（成功率 ${Math.round(rate * 100)}%），装备完好无损`);
    }

    this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'enhance' });
  }

  private tryEquipItem(itemInstanceId: string): void {
    const p = this.player;
    const idx = p.bag.findIndex((i) => i.instanceId === itemInstanceId);
    if (idx === -1) return;

    const item = p.bag[idx]!;
    p.bag.splice(idx, 1);

    const prev = p.equipped[item.slot];
    if (prev) {
      p.bag.splice(idx, 0, prev);
    }
    p.equipped[item.slot] = item;

    this.recomputePlayerStats(false);
    this.emit({
      type: 'APPEARANCE_CHANGED',
      tick: this.tick,
      entityId: p.id,
      appearance: this.getPlayerAppearance(),
    });
    this.emitStatsChanged(`已穿戴【${item.name}${item.enhanceLevel > 0 ? ` +${item.enhanceLevel}` : ''}】`);
    this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'equip_change' });
  }

  private tryUnequipItem(slot: EquipSlot): void {
    const p = this.player;
    const current = p.equipped[slot];
    if (!current) return;
    if (p.bag.length >= BAG_CAPACITY) {
      this.emitStatsChanged('背包已满，无法卸下装备');
      return;
    }

    delete p.equipped[slot];
    p.bag.push(current);

    this.recomputePlayerStats(false);
    this.emit({
      type: 'APPEARANCE_CHANGED',
      tick: this.tick,
      entityId: p.id,
      appearance: this.getPlayerAppearance(),
    });
    this.emitStatsChanged(`已卸下【${current.name}】`);
    this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'equip_change' });
  }

  private tryDismantleItem(itemInstanceId: string): void {
    const p = this.player;
    const idx = p.bag.findIndex((i) => i.instanceId === itemInstanceId);
    if (idx === -1) return;

    const item = p.bag[idx]!;
    p.bag.splice(idx, 1);
    const goldGain = DISMANTLE_GOLD_BY_QUALITY[item.quality] + item.enhanceLevel * 25;
    p.gold += goldGain;

    this.emitStatsChanged(`分解【${item.name}】获得 ${goldGain} 金币`);
    this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'dismantle' });
  }

  private updatePlayer(dtMs: number): void {
    const p = this.player;
    if (!p.alive) return;

    let cdChanged = false;
    (Object.keys(p.cooldownsMs) as SkillId[]).forEach((skillId) => {
      if (p.cooldownsMs[skillId] > 0) {
        p.cooldownsMs[skillId] = Math.max(0, p.cooldownsMs[skillId] - dtMs);
        cdChanged = true;
      }
    });

    p.mpRegenAccMs += dtMs;
    if (p.mpRegenAccMs >= 1000) {
      p.mpRegenAccMs -= 1000;
      if (p.mp < p.maxMp) {
        p.mp = Math.min(p.maxMp, p.mp + 4);
        cdChanged = true;
      }
    }

    if (p.actionLock) {
      p.actionLock.remainingMs -= dtMs;
      if (p.actionLock.remainingMs <= 0) {
        p.actionLock = null;
      }
    }

    if (p.chaseTargetId) {
      const target = this.monsters.get(p.chaseTargetId);
      if (!target || !target.alive) {
        p.chaseTargetId = null;
        p.movePath = [];
      } else {
        const dist = GridMap.chebyshevDist(p.pos, target.pos);
        if (dist <= WARRIOR_SKILLS.basic_slash.range) {
          p.movePath = [];
          if (!p.actionLock && p.cooldownsMs.basic_slash <= 0) {
            this.tryCastPlayerSkill('basic_slash', target.id, target.pos);
          }
        } else if (p.movePath.length === 0) {
          p.movePath = findPathAStar(this.map, p.pos, target.pos, {
            ignoreEntityId: p.id,
            allowOccupiedGoal: true,
          });
          const last = p.movePath[p.movePath.length - 1];
          if (last && last.x === target.pos.x && last.y === target.pos.y) {
            p.movePath.pop();
          }
        }
      }
    }

    if (p.movePath.length > 0 && canAcceptMoveDuringLock(p.actionLock)) {
      if (p.actionLock) p.actionLock = null;
      this.advancePlayerAlongPath();
    }

    if (cdChanged && this.tick % 2 === 0) {
      this.emitStatsChanged();
    }
  }

  private advancePlayerAlongPath(): void {
    const p = this.player;
    const step1 = p.movePath[0];
    if (!step1) return;

    if (!this.map.isPassable(step1.x, step1.y, p.id)) {
      const goal = p.movePath[p.movePath.length - 1];
      p.movePath = goal
        ? findPathAStar(this.map, p.pos, goal, { ignoreEntityId: p.id })
        : [];
      return;
    }

    const dir1 = GridMap.computeFacing(p.pos, step1);

    if (p.moveMode === 'run' && p.movePath.length >= 2) {
      const step2 = p.movePath[1]!;
      const dir2 = GridMap.computeFacing(step1, step2);
      if (dir1 === dir2 && this.map.isPassable(step2.x, step2.y, p.id)) {
        p.movePath.shift();
        p.movePath.shift();
        this.commitPlayerMove(step2, dir1, 'run', RUN_STEP_MS);
        return;
      }
    }

    p.movePath.shift();
    this.commitPlayerMove(step1, dir1, 'walk', WALK_STEP_MS);
  }

  private executePlayerDiscreteStep(direction: Direction8, mode: MoveMode): boolean {
    const p = this.player;
    const [dx, dy] = DIR8_OFFSETS[direction] ?? [0, 1];
    const mid: GridCoord = { x: p.pos.x + dx, y: p.pos.y + dy };
    if (!this.map.isPassable(mid.x, mid.y, p.id)) return false;

    if (mode === 'run') {
      const end: GridCoord = { x: p.pos.x + dx * 2, y: p.pos.y + dy * 2 };
      if (this.map.isPassable(end.x, end.y, p.id)) {
        this.commitPlayerMove(end, direction, 'run', RUN_STEP_MS);
        return true;
      }
    }

    this.commitPlayerMove(mid, direction, 'walk', WALK_STEP_MS);
    return true;
  }

  private commitPlayerMove(
    to: GridCoord,
    facing: Direction8,
    mode: MoveMode,
    durationMs: number
  ): void {
    const p = this.player;
    const from = { ...p.pos };
    this.map.moveOccupant(from, to, p.id);
    p.pos = { ...to };
    p.facing = facing;
    p.actionLock = { kind: 'move', remainingMs: durationMs, cancelWindowMs: 0 };

    this.emit({
      type: 'ENTITY_MOVED',
      tick: this.tick,
      entityId: p.id,
      from,
      to: { ...to },
      facing,
      mode,
      durationMs,
    });

    // 踏入传送门格子自动触发跨图传送
    const portal = this.mapConfig.portals.find(
      (pt) => GridMap.chebyshevDist(pt.pos, to) === 0
    );
    if (portal) {
      if (p.level < portal.minLevel) {
        this.emitStatsChanged(`需要达到 Lv.${portal.minLevel} 才能进入【${portal.label}】`);
      } else {
        this.switchMap(portal.targetMapId, portal.targetSpawn);
      }
    }
  }

  private tryCastPlayerSkill(
    skillId: SkillId,
    targetEntityId?: string,
    targetTile?: GridCoord
  ): boolean {
    const p = this.player;
    const skill = WARRIOR_SKILLS[skillId];
    if (!skill) return false;
    if (p.actionLock !== null) return false;
    if (p.cooldownsMs[skillId] > 0) return false;
    if (p.mp < skill.mpCost) {
      this.emitStatsChanged(`魔法值不足，无法释放【${skill.name}】`);
      return false;
    }

    let resolvedTargetPos = targetTile;
    const explicitMonster =
      (targetEntityId ? this.monsters.get(targetEntityId) : undefined) ??
      (p.chaseTargetId ? this.monsters.get(p.chaseTargetId) : undefined);

    if (explicitMonster && explicitMonster.alive) {
      resolvedTargetPos = explicitMonster.pos;
      p.facing = GridMap.computeFacing(p.pos, explicitMonster.pos);
    } else if (resolvedTargetPos) {
      p.facing = GridMap.computeFacing(p.pos, resolvedTargetPos);
    }

    const singleTile =
      resolvedTargetPos && GridMap.chebyshevDist(p.pos, resolvedTargetPos) <= skill.range
        ? resolvedTargetPos
        : undefined;
    const affectedTiles = getSkillAffectedTiles(
      p.pos,
      p.facing,
      skill.areaShape,
      singleTile
    );

    p.mp -= skill.mpCost;
    p.cooldownsMs[skillId] = skill.cooldownMs;
    p.movePath = [];

    const totalLockMs = skill.windupMs + skill.activeMs + skill.recoveryMs;
    const cancelWindowMs = Math.min(100, Math.floor(skill.recoveryMs * 0.5));
    p.actionLock = {
      kind: 'attack',
      remainingMs: totalLockMs,
      cancelWindowMs,
    };

    p.pendingHit = {
      remainingMs: skill.windupMs,
      skillId,
      facing: p.facing,
      origin: { ...p.pos },
      affectedTiles,
    };

    this.emit({
      type: 'SKILL_CAST',
      tick: this.tick,
      casterId: p.id,
      skillId,
      facing: p.facing,
      origin: { ...p.pos },
      affectedTiles,
    });
    this.emitStatsChanged();
    return true;
  }

  private updatePendingSkillHit(dtMs: number): void {
    const p = this.player;
    if (!p.pendingHit) return;

    p.pendingHit.remainingMs -= dtMs;
    if (p.pendingHit.remainingMs > 0) return;

    const hit = p.pendingHit;
    p.pendingHit = null;

    const hitSet = new Set(hit.affectedTiles.map((t) => `${t.x},${t.y}`));
    let totalLifesteal = 0;

    for (const m of this.monsters.values()) {
      if (!m.alive || m.aiState === 'return') continue;
      if (!hitSet.has(`${m.pos.x},${m.pos.y}`)) continue;

      m.aggroTargetId = p.id;

      const dmg = resolveDamage(
        {
          minAtk: p.minAtk,
          maxAtk: p.maxAtk,
          def: p.def,
          luck: p.luck,
          critRate: p.critRate,
          lifesteal: p.lifesteal,
        },
        m.template.def,
        hit.skillId,
        this.rng
      );

      if (!dmg.isMiss) {
        m.hp = Math.max(0, m.hp - dmg.amount);
        totalLifesteal += dmg.lifestealAmount;
      }

      this.emit({
        type: 'DAMAGE_DEALT',
        tick: this.tick,
        attackerId: p.id,
        targetId: m.id,
        targetPos: { ...m.pos },
        skillId: hit.skillId,
        amount: dmg.amount,
        isCrit: dmg.isCrit,
        isMiss: dmg.isMiss,
        targetHp: m.hp,
        targetMaxHp: m.maxHp,
      });

      if (m.hp <= 0) {
        this.handleMonsterDeath(m);
      }
    }

    if (totalLifesteal > 0 && p.hp < p.maxHp) {
      const healed = Math.min(p.maxHp - p.hp, totalLifesteal);
      p.hp += healed;
      this.emit({
        type: 'ENTITY_HEALED',
        tick: this.tick,
        entityId: p.id,
        pos: { ...p.pos },
        amount: healed,
        hp: p.hp,
        maxHp: p.maxHp,
      });
      this.emitStatsChanged();
    }
  }

  private handleMonsterDeath(m: MonsterRuntime): void {
    m.alive = false;
    m.aiState = 'dead';
    m.aggroTargetId = null;
    m.respawnRemainingMs = m.template.respawnMs;
    this.map.clearOccupant(m.pos.x, m.pos.y, m.id);

    const p = this.player;
    p.killCount += 1;
    p.exp += m.template.expReward;
    let levelUpMsg: string | undefined;
    let leveledUp = false;

    while (p.level < MAX_PLAYER_LEVEL && p.exp >= p.nextLevelExp) {
      p.exp -= p.nextLevelExp;
      p.level += 1;
      p.nextLevelExp = Math.round(p.nextLevelExp * 1.38);
      leveledUp = true;
      this.recomputePlayerStats(true);
      levelUpMsg = `恭喜升级！当前 Lv.${p.level}，生命与攻击力大幅提升`;
    }

    this.emit({
      type: 'ENTITY_DIED',
      tick: this.tick,
      entityId: m.id,
      killerId: p.id,
      pos: { ...m.pos },
      expGained: m.template.expReward,
    });

    const dropTiles: GridCoord[] = [{ ...m.pos }];
    for (const [dx, dy] of DIR8_OFFSETS) {
      const nx = m.pos.x + dx;
      const ny = m.pos.y + dy;
      if (this.map.isWalkable(nx, ny)) {
        dropTiles.push({ x: nx, y: ny });
      }
    }

    const drops = this.lootSystem.rollDropsForMonster(m.template, dropTiles, this.rng);
    let rareDropLog: string | undefined;
    for (const loot of drops) {
      this.groundLoots.set(loot.lootId, {
        snapshot: loot,
        remainingMs: LOOT_EXPIRE_MS,
      });
      this.emit({
        type: 'LOOT_DROPPED',
        tick: this.tick,
        loot,
      });
      if (loot.quality === 'purple' || loot.quality === 'orange') {
        rareDropLog = `极品光柱！击杀【${m.template.name}】爆出【${loot.name}】`;
      }
    }

    this.emitStatsChanged(levelUpMsg ?? rareDropLog);
    if (leveledUp) {
      this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'level_up' });
    }
  }

  private updateMonsters(dtMs: number): void {
    const p = this.player;
    for (const m of this.monsters.values()) {
      updateMonsterFSM(
        m,
        dtMs,
        this.map,
        p.pos,
        p.alive,
        p.id,
        this.rng,
        {
          onMoved: (mon, from, to, durationMs) => {
            this.emit({
              type: 'ENTITY_MOVED',
              tick: this.tick,
              entityId: mon.id,
              from,
              to,
              facing: mon.facing,
              mode: 'walk',
              durationMs,
            });
          },
          onStateChanged: (mon, aiState) => {
            this.emit({
              type: 'ENTITY_AI_STATE_CHANGED',
              tick: this.tick,
              entityId: mon.id,
              aiState,
            });
          },
          onAttackPlayer: (mon) => {
            this.resolveMonsterAttackPlayer(mon);
          },
          onHealed: (mon, amount) => {
            this.emit({
              type: 'ENTITY_HEALED',
              tick: this.tick,
              entityId: mon.id,
              pos: { ...mon.pos },
              amount,
              hp: mon.hp,
              maxHp: mon.maxHp,
            });
          },
          onRespawned: (mon) => {
            this.emit({
              type: 'ENTITY_SPAWNED',
              tick: this.tick,
              entity: this.buildMonsterSnapshot(mon),
            });
          },
        }
      );
    }
  }

  private resolveMonsterAttackPlayer(m: MonsterRuntime): void {
    const p = this.player;
    if (!p.alive) return;

    const dmg = resolveDamage(
      {
        minAtk: m.template.minAtk,
        maxAtk: m.template.maxAtk,
        def: m.template.def,
        luck: 0,
        critRate: m.template.isBoss ? 0.18 : m.template.isElite ? 0.12 : 0.05,
        lifesteal: 0,
      },
      p.def,
      'basic_slash',
      this.rng
    );

    if (!dmg.isMiss) {
      p.hp = Math.max(0, p.hp - dmg.amount);
    }

    this.emit({
      type: 'DAMAGE_DEALT',
      tick: this.tick,
      attackerId: m.id,
      targetId: p.id,
      targetPos: { ...p.pos },
      skillId: 'basic_slash',
      amount: dmg.amount,
      isCrit: dmg.isCrit,
      isMiss: dmg.isMiss,
      targetHp: p.hp,
      targetMaxHp: p.maxHp,
    });

    if (p.hp <= 0) {
      const oldPos = { ...p.pos };
      const spawn =
        this.map.findNearestFreeTile(this.mapConfig.playerSpawn, 3) ?? this.mapConfig.playerSpawn;
      this.map.moveOccupant(oldPos, spawn, p.id);
      p.pos = { ...spawn };
      p.hp = p.maxHp;
      p.mp = p.maxMp;
      p.movePath = [];
      p.chaseTargetId = null;
      p.actionLock = null;
      p.pendingHit = null;

      this.emit({
        type: 'ENTITY_MOVED',
        tick: this.tick,
        entityId: p.id,
        from: oldPos,
        to: { ...spawn },
        facing: 4,
        mode: 'walk',
        durationMs: 120,
      });
      this.emitStatsChanged(`力竭倒下，已自动传回【${this.mapConfig.name}】安全区休整！`);
      return;
    }

    this.emitStatsChanged();
  }

  private tryPickupLoot(lootId?: string): void {
    const p = this.player;
    let target: ActiveGroundLoot | undefined;

    if (lootId) {
      target = this.groundLoots.get(lootId);
    } else {
      const minRank = QUALITY_RANK[p.lootFilterQuality];
      let bestDist = Infinity;
      for (const entry of this.groundLoots.values()) {
        if (
          entry.snapshot.kind === 'equipment' &&
          QUALITY_RANK[entry.snapshot.quality] < minRank
        ) {
          continue;
        }
        const d = GridMap.chebyshevDist(p.pos, entry.snapshot.pos);
        if (d <= 2 && d < bestDist) {
          bestDist = d;
          target = entry;
        }
      }
    }

    if (!target) return;
    if (GridMap.chebyshevDist(p.pos, target.snapshot.pos) > 2) {
      p.moveMode = 'run';
      p.movePath = findPathAStar(this.map, p.pos, target.snapshot.pos, {
        ignoreEntityId: p.id,
      });
      return;
    }

    const loot = target.snapshot;
    if (loot.kind === 'equipment' && p.bag.length >= BAG_CAPACITY) {
      this.emitStatsChanged('背包已满（40/40），请先整理或分解装备');
      return;
    }

    this.groundLoots.delete(loot.lootId);

    let msg = `拾取了【${loot.name}】`;
    let isRareEquip = false;
    if (loot.kind === 'gold') {
      p.gold += loot.goldAmount ?? 0;
    } else if (loot.kind === 'potion') {
      p.potions += 1;
    } else if (loot.kind === 'equipment' && loot.item) {
      p.bag.push(loot.item);
      if (QUALITY_RANK[loot.item.quality] >= QUALITY_RANK.blue) {
        isRareEquip = true;
      }
      if (loot.item.affixes.length > 0) {
        msg = `拾取【${loot.item.name}】（${loot.item.affixes.map((a) => a.label).join(' / ')}）`;
      }
    }

    this.emit({
      type: 'LOOT_PICKED',
      tick: this.tick,
      lootId: loot.lootId,
      pickerId: p.id,
      loot,
    });
    this.emitStatsChanged(msg);

    if (isRareEquip) {
      this.emit({ type: 'SAVE_TRIGGERED', tick: this.tick, reason: 'rare_loot' });
    }
  }

  private tryUsePotion(): void {
    const p = this.player;
    if (p.potions <= 0 || p.hp >= p.maxHp) return;
    p.potions -= 1;
    const heal = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * 0.45));
    p.hp += heal;
    this.emit({
      type: 'ENTITY_HEALED',
      tick: this.tick,
      entityId: p.id,
      pos: { ...p.pos },
      amount: heal,
      hp: p.hp,
      maxHp: p.maxHp,
    });
    this.emitStatsChanged(`饮用强效金创药，恢复 ${heal} 点生命`);
  }

  private updateGroundLootExpiry(dtMs: number): void {
    for (const [lootId, entry] of this.groundLoots.entries()) {
      entry.remainingMs -= dtMs;
      if (entry.remainingMs <= 0) {
        this.groundLoots.delete(lootId);
        this.emit({
          type: 'LOOT_EXPIRED',
          tick: this.tick,
          lootId,
        });
      }
    }
  }

  private buildPlayerSnapshot(): EntitySnapshot {
    const p = this.player;
    return {
      id: p.id,
      kind: 'player',
      name: p.name,
      pos: { ...p.pos },
      facing: p.facing,
      hp: p.hp,
      maxHp: p.maxHp,
      mp: p.mp,
      maxMp: p.maxMp,
      level: p.level,
      alive: p.alive,
      weaponId: p.equipped.weapon?.templateId ?? null,
      appearance: this.getPlayerAppearance(),
    };
  }

  private buildMonsterSnapshot(m: MonsterRuntime): EntitySnapshot {
    return {
      id: m.id,
      kind: 'monster',
      templateId: m.template.id,
      name: m.template.name,
      pos: { ...m.pos },
      facing: m.facing,
      hp: m.hp,
      maxHp: m.maxHp,
      mp: 0,
      maxMp: 0,
      level: m.template.level,
      alive: m.alive,
      aiState: m.aiState,
      isElite: m.template.isElite,
      isBoss: m.template.isBoss,
      weaponId: null,
    };
  }

  private buildPlayerHudStats(): PlayerHudStats {
    const p = this.player;
    return {
      hp: p.hp,
      maxHp: p.maxHp,
      mp: p.mp,
      maxMp: p.maxMp,
      level: p.level,
      exp: p.exp,
      nextLevelExp: p.nextLevelExp,
      gold: p.gold,
      potions: p.potions,
      bagCount: p.bag.length,
      bagCapacity: BAG_CAPACITY,
      killCount: p.killCount,
      minAtk: p.minAtk,
      maxAtk: p.maxAtk,
      def: p.def,
      luck: p.luck,
      critRate: p.critRate,
      lifesteal: p.lifesteal,
      lootFilterQuality: p.lootFilterQuality,
      equipped: { ...p.equipped },
      bag: [...p.bag],
      activeSets: [...p.activeSets],
      cooldownsMs: { ...p.cooldownsMs },
    };
  }

  private emitStatsChanged(logMessage?: string): void {
    this.emit({
      type: 'PLAYER_STATS_CHANGED',
      tick: this.tick,
      stats: this.buildPlayerHudStats(),
      logMessage,
    });
  }

  private emit(event: GameEvent): void {
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }
}
