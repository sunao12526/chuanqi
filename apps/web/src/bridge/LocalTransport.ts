import type { GameCommand, GameEvent, MapConfig } from '@chuanqi/shared';
import { GameWorld } from '@chuanqi/core';
import type { ITransport } from './ITransport';

/**
 * 单机本地直连传输适配器：
 * 持有浏览器内存中的 GameWorld 实例，并以 rAF 驱动 20Hz 固定步长累积器
 */
export class LocalTransport implements ITransport {
  public readonly world: GameWorld;
  private rafId: number | null = null;
  private lastTimestamp = 0;

  constructor(mapConfig: MapConfig) {
    this.world = new GameWorld(mapConfig);
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.world.emitInitSnapshot();
    this.lastTimestamp = performance.now();

    const loop = (now: number) => {
      const dt = now - this.lastTimestamp;
      this.lastTimestamp = now;
      this.world.advance(dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public sendCommand(command: GameCommand): void {
    this.world.enqueueCommand(command);
  }

  public subscribe(listener: (event: GameEvent) => void): () => void {
    return this.world.subscribe(listener);
  }
}
