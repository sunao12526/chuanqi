import { DIR8_OFFSETS, type GridCoord } from '@chuanqi/shared';
import type { GridMap } from './GridMap';

export interface PathfindOptions {
  ignoreEntityId?: string;
  /** 允许终点被占据（例如追击怪物时寻路到怪物所在格相邻处） */
  allowOccupiedGoal?: boolean;
  /** 最大搜索节点数，防止超大地图卡顿 */
  maxExpansions?: number;
}

interface AStarNode {
  x: number;
  y: number;
  g: number;
  f: number;
  parent: AStarNode | null;
}

/**
 * 八方向 A* 寻路算法（支持斜向防切角穿墙与动态实体避障）
 * 返回不含起点、包含终点的整数网格路径数组
 */
export function findPathAStar(
  map: GridMap,
  start: GridCoord,
  goal: GridCoord,
  options: PathfindOptions = {}
): GridCoord[] {
  if (start.x === goal.x && start.y === goal.y) return [];
  if (!map.inBounds(goal.x, goal.y) || !map.isWalkable(goal.x, goal.y)) return [];

  const maxExpansions = options.maxExpansions ?? 600;
  const keyOf = (x: number, y: number) => y * map.width + x;

  const openList: AStarNode[] = [];
  const bestG = new Map<number, number>();
  const closed = new Set<number>();

  const heuristic = (x: number, y: number) => {
    const dx = Math.abs(x - goal.x);
    const dy = Math.abs(y - goal.y);
    // Octile distance
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };

  const startNode: AStarNode = {
    x: start.x,
    y: start.y,
    g: 0,
    f: heuristic(start.x, start.y),
    parent: null,
  };
  openList.push(startNode);
  bestG.set(keyOf(start.x, start.y), 0);

  let expansions = 0;
  let closestNode: AStarNode = startNode;
  let closestH = heuristic(start.x, start.y);

  while (openList.length > 0 && expansions < maxExpansions) {
    // 选取 f 值最小的节点
    let bestIdx = 0;
    for (let i = 1; i < openList.length; i++) {
      if (openList[i]!.f < openList[bestIdx]!.f) {
        bestIdx = i;
      }
    }
    const current = openList.splice(bestIdx, 1)[0]!;
    const currentKey = keyOf(current.x, current.y);
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);
    expansions += 1;

    const hCur = heuristic(current.x, current.y);
    if (hCur < closestH) {
      closestH = hCur;
      closestNode = current;
    }

    if (current.x === goal.x && current.y === goal.y) {
      return reconstructPath(current, false);
    }

    for (const [dx, dy] of DIR8_OFFSETS) {
      const nx = current.x + dx;
      const ny = current.y + dy;
      if (!map.inBounds(nx, ny)) continue;

      const nKey = keyOf(nx, ny);
      if (closed.has(nKey)) continue;

      const isGoal = nx === goal.x && ny === goal.y;
      const passable = isGoal && options.allowOccupiedGoal
        ? map.isWalkable(nx, ny)
        : map.isPassable(nx, ny, options.ignoreEntityId);
      if (!passable) continue;

      // 斜向移动禁止从两块静态阻挡物夹角穿过
      if (dx !== 0 && dy !== 0) {
        if (!map.isWalkable(current.x + dx, current.y) || !map.isWalkable(current.x, current.y + dy)) {
          continue;
        }
      }

      const stepCost = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
      const tentativeG = current.g + stepCost;
      const prevG = bestG.get(nKey);
      if (prevG !== undefined && tentativeG >= prevG) continue;

      bestG.set(nKey, tentativeG);
      openList.push({
        x: nx,
        y: ny,
        g: tentativeG,
        f: tentativeG + heuristic(nx, ny),
        parent: current,
      });
    }
  }

  // 若目标被完全包围，返回逼近最近可达点的路径（避免怪物/角色原地抽搐）
  if (closestNode !== startNode) {
    return reconstructPath(closestNode, false);
  }
  return [];
}

function reconstructPath(node: AStarNode, includeStart: boolean): GridCoord[] {
  const path: GridCoord[] = [];
  let cur: AStarNode | null = node;
  while (cur !== null) {
    if (cur.parent !== null || includeStart) {
      path.push({ x: cur.x, y: cur.y });
    }
    cur = cur.parent;
  }
  path.reverse();
  return path;
}
