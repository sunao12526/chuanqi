import * as THREE from 'three';
import { TILE_SIZE, type GridCoord } from '@chuanqi/shared';

interface FloatingToast {
  worldPos: THREE.Vector3;
  text: string;
  color: string;
  ageSec: number;
  maxAgeSec: number;
}

export interface OverlayRenderInput {
  playerName: string;
  playerHeadWorld: THREE.Vector3;
  hpRatio: number;
}

/**
 * 2D Canvas 顶层叠加层（覆盖 WebGL 画布、pointer-events: none 完全穿透）
 * 批量投影 3D 坐标绘制头顶名称、血条与点击坐标飘字，避免高频 DOM 重排
 */
export class HudOverlay2D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly projVec = new THREE.Vector3();
  private width = 1;
  private height = 1;
  private toasts: FloatingToast[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Overlay Canvas context unavailable');
    this.ctx = ctx;
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public pushClickToast(coord: GridCoord, accepted: boolean): void {
    this.toasts.push({
      worldPos: new THREE.Vector3(
        (coord.x + 0.5) * TILE_SIZE,
        0.55,
        (coord.y + 0.5) * TILE_SIZE
      ),
      text: accepted ? `(${coord.x}, ${coord.y})` : `阻挡 (${coord.x}, ${coord.y})`,
      color: accepted ? '#f5d07a' : '#f87171',
      ageSec: 0,
      maxAgeSec: 0.9,
    });
    if (this.toasts.length > 16) {
      this.toasts.shift();
    }
  }

  public render(dtSec: number, camera: THREE.Camera, input: OverlayRenderInput): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. 绘制主角头顶名称与血条
    const screen = this.projectToScreen(input.playerHeadWorld, camera);
    if (screen) {
      const barW = 54;
      const barH = 6;
      const bx = Math.round(screen.x - barW / 2);
      const by = Math.round(screen.y - 16);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = '#c82828';
      ctx.fillRect(bx, by, Math.round(barW * input.hpRatio), barH);

      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.strokeText(input.playerName, screen.x, by - 6);
      ctx.fillStyle = '#f8e7c2';
      ctx.fillText(input.playerName, screen.x, by - 6);
    }

    // 2. 绘制点击网格坐标飘字反馈
    const remaining: FloatingToast[] = [];
    for (const toast of this.toasts) {
      toast.ageSec += dtSec;
      if (toast.ageSec >= toast.maxAgeSec) continue;

      const progress = toast.ageSec / toast.maxAgeSec;
      const pos = this.projectToScreen(toast.worldPos, camera);
      if (pos) {
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        const y = pos.y - progress * 26;
        ctx.strokeText(toast.text, pos.x, y);
        ctx.fillStyle = toast.color;
        ctx.fillText(toast.text, pos.x, y);
        ctx.restore();
      }
      remaining.push(toast);
    }
    this.toasts = remaining;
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
