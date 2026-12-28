import {
  DIR8_OFFSETS,
  type Direction8,
  type GridCoord,
  type MonsterAIState,
  type MonsterTemplate,
} from '@chuanqi/shared';
import { findPathAStar } from '../map/AStar';
import { GridMap } from '../map/GridMap';

export interface MonsterRuntime {
  readonly id: string;
  readonly template: MonsterTemplate;
  readonly spawnAnchor: GridCoord;
  readonly spawnRadius: number;
  pos: GridCoord;
  facing: Direction8;
  hp: number;
  maxHp: number;
  alive: boolean;
  aiState: MonsterAIState;
  aggroTargetId: string | null;
  moveCooldownMs: number;
  attackCooldownMs: number;
  patrolWaitMs: number;
  respawnRemainingMs: number;
  returnHealAccMs: number;
}

export interface MonsterTickCallbacks {
  onMoved: (m: MonsterRuntime, from: GridCoord, to: GridCoord, durationMs: number) => void;
  onStateChanged: (m: MonsterRuntime, state: MonsterAIState) => void;
  onAttackPlayer: (m: MonsterRuntime) => void;
  onHealed: (m: MonsterRuntime, amount: number) => void;
  onRespawned: (m: MonsterRuntime) => void;
}

/**
 * 怪物 5 状态有限状态机（Idle/Patrol -> Chase -> Attack -> Return -> Dead/Respawn）
 */
export function updateMonsterFSM(
  monster: MonsterRuntime,
  dtMs: number,
  map: GridMap,
  playerPos: GridCoord,
  playerAlive: boolean,
  playerId: string,
  rng: () => number,
  cb: MonsterTickCallbacks
): void {
  // 5. Dead / Respawn 状态
  if (!monster.alive) {
    monster.respawnRemainingMs -= dtMs;
    if (monster.respawnRemainingMs <= 0) {
      const spawnTile = map.findNearestFreeTile(monster.spawnAnchor, 3);
      if (spawnTile) {
        monster.pos = spawnTile;
        monster.hp = monster.maxHp;
        monster.alive = true;
        monster.aggroTargetId = null;
        monster.aiState = 'idle';
        monster.moveCooldownMs = 0;
        monster.attackCooldownMs = 0;
        monster.patrolWaitMs = 1000;
        map.setOccupant(spawnTile.x, spawnTile.y, monster.id);
        cb.onRespawned(monster);
      }
    }
    return;
  }

  monster.moveCooldownMs = Math.max(0, monster.moveCooldownMs - dtMs);
  monster.attackCooldownMs = Math.max(0, monster.attackCooldownMs - dtMs);

  const distToAnchor = GridMap.chebyshevDist(monster.pos, monster.spawnAnchor);
  const distToPlayer = GridMap.chebyshevDist(monster.pos, playerPos);
  const playerInSafeZone = map.isSafeZone(playerPos.x, playerPos.y);

  const transition = (next: MonsterAIState) => {
    if (monster.aiState !== next) {
      monster.aiState = next;
      cb.onStateChanged(monster, next);
    }
  };

  // 4. Return（脱战归位 + 无敌高速回血）
  if (monster.aiState === 'return') {
    monster.returnHealAccMs += dtMs;
    if (monster.returnHealAccMs >= 400 && monster.hp < monster.maxHp) {
      monster.returnHealAccMs = 0;
      const heal = Math.min(monster.maxHp - monster.hp, Math.ceil(monster.maxHp * 0.2));
      monster.hp += heal;
      cb.onHealed(monster, heal);
    }

    if (distToAnchor <= 1) {
      monster.hp = monster.maxHp;
      monster.aggroTargetId = null;
      transition('idle');
      return;
    }

    if (monster.moveCooldownMs <= 0) {
      const path = findPathAStar(map, monster.pos, monster.spawnAnchor, {
        ignoreEntityId: monster.id,
        allowOccupiedGoal: true,
        maxExpansions: 250,
      });
      const nextStep = path[0];
      if (nextStep && map.isPassable(nextStep.x, nextStep.y, monster.id)) {
        const from = { ...monster.pos };
        monster.facing = GridMap.computeFacing(from, nextStep);
        monster.pos = { ...nextStep };
        map.moveOccupant(from, nextStep, monster.id);
        const fastStep = Math.round(monster.template.moveStepMs * 0.75);
        monster.moveCooldownMs = fastStep;
        cb.onMoved(monster, from, nextStep, fastStep);
      }
    }
    return;
  }

  // 检查是否需要触发脱战归位
  const hasAggro = monster.aggroTargetId !== null;
  if (
    hasAggro &&
    (!playerAlive || playerInSafeZone || distToAnchor > monster.template.leashRadius)
  ) {
    monster.aggroTargetId = null;
    monster.returnHealAccMs = 0;
    transition('return');
    return;
  }

  // 1. Idle / Patrol 状态：检测警戒半径
  if (!hasAggro) {
    if (playerAlive && !playerInSafeZone && distToPlayer <= monster.template.aggroRadius) {
      monster.aggroTargetId = playerId;
      transition('chase');
    } else {
      monster.patrolWaitMs -= dtMs;
      if (monster.patrolWaitMs <= 0 && monster.moveCooldownMs <= 0) {
        monster.patrolWaitMs = 1800 + Math.floor(rng() * 2200);
        const dirIdx = Math.floor(rng() * DIR8_OFFSETS.length) as Direction8;
        const [dx, dy] = DIR8_OFFSETS[dirIdx] ?? [0, 1];
        const nx = monster.pos.x + dx;
        const ny = monster.pos.y + dy;
        if (
          GridMap.chebyshevDist({ x: nx, y: ny }, monster.spawnAnchor) <= monster.spawnRadius &&
          map.isPassable(nx, ny, monster.id) &&
          !map.isSafeZone(nx, ny)
        ) {
          const from = { ...monster.pos };
          monster.facing = dirIdx;
          monster.pos = { x: nx, y: ny };
          map.moveOccupant(from, monster.pos, monster.id);
          monster.moveCooldownMs = monster.template.moveStepMs;
          transition('patrol');
          cb.onMoved(monster, from, monster.pos, monster.template.moveStepMs);
        } else {
          transition('idle');
        }
      }
      return;
    }
  }

  // 3. Attack 状态：在攻击距离内
  if (distToPlayer <= monster.template.attackRange) {
    transition('attack');
    monster.facing = GridMap.computeFacing(monster.pos, playerPos);
    if (monster.attackCooldownMs <= 0) {
      monster.attackCooldownMs = monster.template.attackCooldownMs;
      cb.onAttackPlayer(monster);
    }
    return;
  }

  // 2. Chase 状态：使用 8 方向 A* 追击玩家
  transition('chase');
  if (monster.moveCooldownMs <= 0) {
    const path = findPathAStar(map, monster.pos, playerPos, {
      ignoreEntityId: monster.id,
      allowOccupiedGoal: true,
      maxExpansions: 250,
    });
    const nextStep = path[0];
    if (
      nextStep &&
      !(nextStep.x === playerPos.x && nextStep.y === playerPos.y) &&
      map.isPassable(nextStep.x, nextStep.y, monster.id) &&
      !map.isSafeZone(nextStep.x, nextStep.y)
    ) {
      const from = { ...monster.pos };
      monster.facing = GridMap.computeFacing(from, nextStep);
      monster.pos = { ...nextStep };
      map.moveOccupant(from, nextStep, monster.id);
      monster.moveCooldownMs = monster.template.moveStepMs;
      cb.onMoved(monster, from, nextStep, monster.template.moveStepMs);
    }
  }
}
