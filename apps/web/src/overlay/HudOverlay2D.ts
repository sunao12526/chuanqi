import * as THREE from 'three';
import {
  QUALITY_COLOR_CSS,
  TILE_SIZE,
  type GridCoord,
  type ItemQuality,
} from '@chuanqi/shared';

export interface EntityBarEntry {
  name: string;
  worldHead: THREE.Vector3;
  hpRatio: number;
  isPlayer: boolean;
  isElite?: boolean;
  statusTag?: string;
}

export interface LootLabelEntry {
  name: string;
  quality: ItemQuality;
  worldPos: THREE.Vector3;
}

interface PooledFloatingText {
  active: boolean;
  worldPos: THREE.Vector3;
  text: string;
  color: string;
  fontSize: number;
  ageSec: number;
  maxAgeSec: number;
  risePx: number;
}

const FLOAT_POOL_CAPACITY = 96;

/**
 * 2D Canvas 顶层叠加层（覆盖 WebGL 画布、pointer-events: none 完全穿透）
 * 内置预分配伤害飘字对象池，杜绝群怪战斗 GC 掉帧
 */
export class HudOverlay2D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly projVec = new THREE.Vector3();
  private readonly pool: PooledFloatingText[];
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Overlay Canvas context unavailable');
    this.ctx = ctx;

    // 预分配对象池
    this.pool = Array.from({ length: FLOAT_POOL_CAPACITY }, () => ({
      active: false,
      worldPos: new THREE.Vector3(),
      text: '',
      color: '#ffffff',
      fontSize: 13,
      ageSec: 0,
      maxAgeSec: 0.9,
      risePx: 32,
    }));
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public spawnFloatingText(
    coord: GridCoord,
    text: string,
    color: string,
    fontSize = 14,
    risePx = 38
  ): void {
    let slot = this.pool.find((p) => !p.active);
    if (!slot) {
      // 池满时复用最老实例
      slot = this.pool.reduce((oldest, cur) => (cur.ageSec > oldest.ageSec ? cur : oldest));
    }
    slot.active = true;
    slot.worldPos.set(
      (coord.x + 0.5) * TILE_SIZE + (Math.random() - 0.5) * 0.4,
      1.6,
      (coord.y + 0.5) * TILE_SIZE + (Math.random() - 0.5) * 0.4
    );
    slot.text = text;
    slot.color = color;
    slot.fontSize = fontSize;
    slot.ageSec = 0;
    slot.maxAgeSec = 0.95;
    slot.risePx = risePx;
  }

  public pushClickToast(coord: GridCoord, accepted: boolean): void {
    if (!accepted) {
      this.spawnFloatingText(coord, `阻挡 (${coord.x},${coord.y})`, '#f87171', 12, 24);
    }
  }

  public render(
    dtSec: number,
    camera: THREE.Camera,
    entities: readonly EntityBarEntry[],
    loots: readonly LootLabelEntry[]
  ): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. 批量绘制地面装备高亮名称标签
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (const loot of loots) {
      const p = this.projectToScreen(loot.worldPos, camera);
      if (!p) continue;
      const padX = 5;
      const textW = ctx.measureText(loot.name).width;
      ctx.fillStyle = 'rgba(10, 9, 12, 0.72)';
      ctx.fillRect(p.x - textW / 2 - padX, p.y - 13, textW + padX * 2, 16);
      ctx.fillStyle = QUALITY_COLOR_CSS[loot.quality];
      ctx.fillText(loot.name, p.x, p.y - 1);
    }

    // 2. 批量绘制主角与怪物头顶名称与血条
    for (const ent of entities) {
      const screen = this.projectToScreen(ent.worldHead, camera);
      if (!screen) continue;
      const barW = ent.isElite ? 66 : 54;
      const barH = 6;
      const bx = Math.round(screen.x - barW / 2);
      const by = Math.round(screen.y - 16);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = ent.isPlayer ? '#22c55e' : ent.isElite ? '#f59e0b' : '#dc2626';
      ctx.fillRect(bx, by, Math.round(barW * Math.max(0, Math.min(1, ent.hpRatio))), barH);

      const label = ent.statusTag ? `${ent.name} [${ent.statusTag}]` : ent.name;
      ctx.font = ent.isElite
        ? '700 12px system-ui, -apple-system, sans-serif'
        : '600 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
      ctx.strokeText(label, screen.x, by - 6);
      ctx.fillStyle = ent.isPlayer ? '#fde68a' : ent.isElite ? '#fb923c' : '#e7e5e4';
      ctx.fillText(label, screen.x, by - 6);
    }

    // 3. 从对象池绘制伤害/暴击/回血飘字
    for (const item of this.pool) {
      if (!item.active) continue;
      item.ageSec += dtSec;
      if (item.ageSec >= item.maxAgeSec) {
        item.active = false;
        continue;
      }

      const progress = item.ageSec / item.maxAgeSec;
      const pos = this.projectToScreen(item.worldPos, camera);
      if (!pos) continue;

      ctx.save();
      ctx.globalAlpha = 1 - progress * progress;
      ctx.font = `800 ${item.fontSize}px ui-monospace, SFMono-Regular, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      const y = pos.y - progress * item.risePx;
      ctx.strokeText(item.text, pos.x, y);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, pos.x, y);
      ctx.restore();
    }
  }

  private projectToScreen(
    worldPos: THREE.Vector3,
    camera: THREE.Camera
  ): { x: number; y: number } | null {
    this.projVec.copy(worldPos).project(camera);
    if (this.projVec.z > 1) return null;
    return {
      x: (this.projVec.x * 0.5 + 0.5) * this.width,
      y: (-this.projVec.y * 0.5 + 0.5) * this.height,
    };
  }
}
