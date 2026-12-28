import {
  DIR8_OFFSETS,
  LOOT_EXPIRE_MS,
  MAX_FRAME_DELTA_MS,
  MONSTER_TEMPLATES,
  RUN_STEP_MS,
  TICK_MS,
  WALK_STEP_MS,
  WARRIOR_SKILLS,
  type Direction8,
  type EntitySnapshot,
  type GameCommand,
  type GameEvent,
  type GridCoord,
  type ItemInstance,
  type MapConfig,
  type MoveMode,
  type PlayerHudStats,
  type SkillId,
  type WorldSnapshot,
} from '@chuanqi/shared';
import { findPathAStar } from '../map/AStar';
import { GridMap } from '../map/GridMap';
import {
  canAcceptMoveDuringLock,
  getSkillAffectedTiles,
  resolveDamage,
  type ActionLock,
} from '../systems/CombatSystem';
import { LootSystem, type ActiveGroundLoot } from '../systems/LootSystem';
import { updateMonsterFSM, type MonsterRuntime } from '../systems/MonsterAISystem';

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
  weaponId: string | null;
  bag: ItemInstance[];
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

/**
 * 20Hz 固定步长纯逻辑世界主控（Headless Simulation）
 * 阶段二完整闭环：
 * - 离散网格走 1 格 / 跑 2 格 + 瞬时占位 + 8 方向 A* 寻路
 * - 战士普攻 + 半月弯刀（扇形）+ 烈火剑法（高爆）+ 前后摇与走砍取消
 * - 2 种怪物 5 状态 FSM（巡逻/追击/攻击/脱战回血归位/死亡重生）
 * - 分级掉落池 + 极品词条 + 拾取与过期清理
 */
export class GameWorld {
  public readonly map: GridMap;
  private readonly mapConfig: MapConfig;
  private readonly player: MutablePlayer;
  private readonly monsters = new Map<string, MonsterRuntime>();
  private readonly groundLoots = new Map<string, ActiveGroundLoot>();
  private readonly lootSystem = new LootSystem();
  private readonly rng: () => number;

  private tick = 0;
  private accumulatorMs = 0;
  private commandQueue: GameCommand[] = [];
  private eventListeners = new Set<(event: GameEvent) => void>();

  constructor(mapConfig: MapConfig, seed = 20261228) {
    this.mapConfig = mapConfig;
    this.map = new GridMap(mapConfig);
    this.rng = createSeededRng(seed);

    this.player = {
      id: 'player_1',
      name: '落霞战神',
      pos: { ...mapConfig.playerSpawn },
      facing: 4,
      hp: 360,
      maxHp: 360,
      mp: 120,
      maxMp: 120,
      level: 1,
      exp: 0,
      nextLevelExp: 100,
      gold: 0,
      potions: 5,
      killCount: 0,
      minAtk: 18,
      maxAtk: 32,
      def: 6,
      luck: 2,
      critRate: 0.14,
      lifesteal: 0.05,
      alive: true,
      weaponId: 'bronze_sword',
      bag: [],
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

    this.map.setOccupant(this.player.pos.x, this.player.pos.y, this.player.id);
    this.spawnInitialMonsters();
  }

  private spawnInitialMonsters(): void {
    let seq = 1;
    for (const zone of this.mapConfig.spawnZones) {
      const tpl = MONSTER_TEMPLATES[zone.monsterTemplateId];
      if (!tpl) continue;

      for (let i = 0; i < zone.maxCount; i++) {
        const angle = (i / zone.maxCount) * Math.PI * 2;
        const dist = 1 + (i % Math.max(1, zone.radius - 1));
        const candidate: GridCoord = {
          x: Math.round(zone.center.x + Math.cos(angle) * dist),
          y: Math.round(zone.center.y + Math.sin(angle) * dist),
        };
        const tile = this.map.findNearestFreeTile(candidate, 4);
        if (!tile) continue;

        const id = `monster_${seq++}`;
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

  /**
   * 确定性 20Hz 单刻主循环：
   * 1. 消费外部指令 -> 2. 推进玩家移动与动作锁 -> 3. 驱动怪物 5 状态 FSM -> 4. 技能判定帧与掉落清理
   */
  public stepTick(): void {
    this.tick += 1;

    // 1. 消费外部指令队列
    const pending = this.commandQueue;
    this.commandQueue = [];
    for (const cmd of pending) {
      this.handleCommand(cmd);
    }

    // 2. 推进玩家冷却、动作锁、移动步进与自动追击
    this.updatePlayer(TICK_MS);

    // 3. 驱动怪物 AI 状态机
    this.updateMonsters(TICK_MS);

    // 4. 结算待触发技能判定帧与地面掉落过期清理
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

        // 点击地面取消追击锁定；若处于攻击后摇取消窗口则立即打断（走砍）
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

      default:
        break;
    }
  }

  private updatePlayer(dtMs: number): void {
    const p = this.player;
    if (!p.alive) return;

    // 冷却推进
    let cdChanged = false;
    (Object.keys(p.cooldownsMs) as SkillId[]).forEach((skillId) => {
      if (p.cooldownsMs[skillId] > 0) {
        p.cooldownsMs[skillId] = Math.max(0, p.cooldownsMs[skillId] - dtMs);
        cdChanged = true;
      }
    });

    // 自然回蓝（每秒 +3 MP）
    p.mpRegenAccMs += dtMs;
    if (p.mpRegenAccMs >= 1000) {
      p.mpRegenAccMs -= 1000;
      if (p.mp < p.maxMp) {
        p.mp = Math.min(p.maxMp, p.mp + 3);
        cdChanged = true;
      }
    }

    // 推进动作锁
    if (p.actionLock) {
      p.actionLock.remainingMs -= dtMs;
      if (p.actionLock.remainingMs <= 0) {
        p.actionLock = null;
      }
    }

    // 处理追击锁定目标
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
          // 去掉怪物自身所占的终点格
          const last = p.movePath[p.movePath.length - 1];
          if (last && last.x === target.pos.x && last.y === target.pos.y) {
            p.movePath.pop();
          }
        }
      }
    }

    // 离散网格步进：走 1 格 / 跑 2 格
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
      // 动态障碍重算
      const goal = p.movePath[p.movePath.length - 1];
      p.movePath = goal
        ? findPathAStar(this.map, p.pos, goal, { ignoreEntityId: p.id })
        : [];
      return;
    }

    const dir1 = GridMap.computeFacing(p.pos, step1);

    // 跑步模式：若连续两格同方向且中点与终点均无障碍，一次性推进 2 格（经典传世手感）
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

    // 步行或转弯格推进 1 格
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
    // 发出步进瞬间即刻逻辑占位目标格，防止与怪物重叠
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

    // 确定朝向：优先面向指定目标或当前追击怪物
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

    // 单体技能限制在射程内命中目标格，否则朝面朝方向挥空斩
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
    // 后摇最后 100ms 允许走砍取消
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

      // 受击建立仇恨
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

    while (p.exp >= p.nextLevelExp) {
      p.exp -= p.nextLevelExp;
      p.level += 1;
      p.nextLevelExp = Math.round(p.nextLevelExp * 1.5);
      p.maxHp += 55;
      p.maxMp += 20;
      p.hp = p.maxHp;
      p.mp = p.maxMp;
      p.minAtk += 3;
      p.maxAtk += 5;
      p.def += 2;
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

    // 生成周边掉落坐标并执行分级掉落池抽取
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
        critRate: m.template.isElite ? 0.12 : 0.05,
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
      // 单机防挫败：阵亡后自动在落霞安全区满血复活
      const oldPos = { ...p.pos };
      const spawn = this.map.findNearestFreeTile(this.mapConfig.playerSpawn, 3) ?? this.mapConfig.playerSpawn;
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
      this.emitStatsChanged('力竭倒下，已自动传回落霞安全区休整！');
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
      // 未指定 ID 时一键拾取角色周围 2 格内最近的掉落
      let bestDist = Infinity;
      for (const entry of this.groundLoots.values()) {
        const d = GridMap.chebyshevDist(p.pos, entry.snapshot.pos);
        if (d <= 2 && d < bestDist) {
          bestDist = d;
          target = entry;
        }
      }
    }

    if (!target) return;
    if (GridMap.chebyshevDist(p.pos, target.snapshot.pos) > 2) {
      // 距离较远时自动寻路过去
      p.moveMode = 'run';
      p.movePath = findPathAStar(this.map, p.pos, target.snapshot.pos, {
        ignoreEntityId: p.id,
      });
      return;
    }

    const loot = target.snapshot;
    this.groundLoots.delete(loot.lootId);

    let msg = `拾取了【${loot.name}】`;
    if (loot.kind === 'gold') {
      p.gold += loot.goldAmount ?? 0;
    } else if (loot.kind === 'potion') {
      p.potions += 1;
    } else if (loot.kind === 'equipment' && loot.item) {
      p.bag.push(loot.item);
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
      weaponId: p.weaponId,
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
      killCount: p.killCount,
      minAtk: p.minAtk,
      maxAtk: p.maxAtk,
      def: p.def,
      luck: p.luck,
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
