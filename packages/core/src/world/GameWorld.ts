import {
  MAX_FRAME_DELTA_MS,
  TICK_MS,
  type Direction8,
  type EntitySnapshot,
  type GameCommand,
  type GameEvent,
  type GridCoord,
  type MapConfig,
  type WorldSnapshot,
} from '@chuanqi/shared';
import { GridMap } from '../map/GridMap';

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
  weaponId: string | null;
}

/**
 * 20Hz 固定步长纯逻辑世界主控（Headless Simulation）
 * 阶段一实现：确定性固定步长调度 + 指令队列 + 网格合法性校验 + 事件派发
 * 阶段二将在此接入：走1跑2动作锁、八方向 A* 寻路、战斗结算与怪物 5 状态 FSM
 */
export class GameWorld {
  public readonly map: GridMap;
  private readonly mapConfig: MapConfig;
  private readonly player: MutablePlayer;

  private tick = 0;
  private accumulatorMs = 0;
  private commandQueue: GameCommand[] = [];
  private eventListeners = new Set<(event: GameEvent) => void>();

  constructor(mapConfig: MapConfig) {
    this.mapConfig = mapConfig;
    this.map = new GridMap(mapConfig);
    this.player = {
      id: 'player_1',
      name: '落霞战神',
      pos: { ...mapConfig.playerSpawn },
      facing: 4,
      hp: 320,
      maxHp: 320,
      mp: 120,
      maxMp: 120,
      level: 1,
      weaponId: 'starter_iron_blade',
    };
  }

  public subscribe(listener: (event: GameEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  /**
   * 广播初始世界快照（供客户端渲染层与 UI 初始化）
   */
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

  /**
   * 外部驱动器传入真实时间增量（毫秒），内置 200ms 防抖上限与 20Hz 固定步长累积
   * @returns 本次实际推进的逻辑刻数量
   */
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
   * 单次确定性逻辑刻执行（50ms）
   * 顺序：1. 消费外部指令 -> 2. 移动/动作锁 -> 3. 怪物 AI -> 4. 定时技能与清理
   */
  public stepTick(): void {
    this.tick += 1;

    // Step 1: 消费当前帧所有外部指令
    const pending = this.commandQueue;
    this.commandQueue = [];
    for (const cmd of pending) {
      this.handleCommand(cmd);
    }

    // Step 2~4: 阶段二在此按固定顺序接入移动动作锁、怪物 FSM 与 Buff/掉落清理
  }

  public getTick(): number {
    return this.tick;
  }

  public getSnapshot(): WorldSnapshot {
    const playerSnapshot: EntitySnapshot = {
      id: this.player.id,
      kind: 'player',
      name: this.player.name,
      pos: { ...this.player.pos },
      facing: this.player.facing,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      mp: this.player.mp,
      maxMp: this.player.maxMp,
      level: this.player.level,
      weaponId: this.player.weaponId,
    };
    return {
      tick: this.tick,
      mapId: this.mapConfig.id,
      player: playerSnapshot,
      entities: [playerSnapshot],
    };
  }

  private handleCommand(cmd: GameCommand): void {
    if (cmd.type === 'CLICK_TILE') {
      const { target, mode } = cmd;
      const walkable = this.map.isWalkable(target.x, target.y);

      if (!walkable) {
        this.emit({
          type: 'TILE_CLICK_RESULT',
          tick: this.tick,
          target,
          walkable: false,
          accepted: false,
        });
        return;
      }

      const from = { ...this.player.pos };
      const facing = GridMap.computeFacing(from, target);
      this.player.facing = facing;

      if (from.x === target.x && from.y === target.y) {
        this.emit({
          type: 'TILE_CLICK_RESULT',
          tick: this.tick,
          target,
          walkable: true,
          accepted: true,
        });
        return;
      }

      // 阶段一验证闭环：直接校验通过并更新权威逻辑坐标，交由渲染层按距离插值平滑移动
      // （阶段二将替换为 A* 寻路队列 + 走 1 格 / 跑 2 格动作锁逐步推进）
      const gridDist = Math.hypot(target.x - from.x, target.y - from.y);
      const speedTilesPerSec = mode === 'run' ? 6.5 : 3.5;
      const durationMs = Math.max(120, Math.round((gridDist / speedTilesPerSec) * 1000));

      this.player.pos = { x: target.x, y: target.y };

      this.emit({
        type: 'TILE_CLICK_RESULT',
        tick: this.tick,
        target,
        walkable: true,
        accepted: true,
      });

      this.emit({
        type: 'ENTITY_MOVED',
        tick: this.tick,
        entityId: this.player.id,
        from,
        to: { ...this.player.pos },
        facing,
        mode,
        durationMs,
      });
    }
  }

  private emit(event: GameEvent): void {
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }
}
