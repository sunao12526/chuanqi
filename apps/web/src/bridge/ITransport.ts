import type { GameCommand, GameEvent } from '@chuanqi/shared';

/**
 * 统一会话传输抽象接口：
 * - 阶段一（当前）：LocalTransport 内存直连 packages/core
 * - 阶段三（远期）：WebSocketTransport 远程连接 Node.js 场景服，客户端表现层零改动
 */
export interface ITransport {
  start(): void;
  stop(): void;
  sendCommand(command: GameCommand): void;
  subscribe(listener: (event: GameEvent) => void): () => void;
}
