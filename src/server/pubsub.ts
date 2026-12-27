import { EventEmitter } from 'node:events';
import type { WSServerMessage } from '../shared/types';

export interface MatchEventBus {
  publish(matchId: string, event: WSServerMessage): void;
  subscribe(handler: (matchId: string, event: WSServerMessage) => void): () => void;
  readonly mode: 'in-process' | 'redis';
}

/**
 * In-process pub/sub hub supporting high-throughput fan-out to local WebSocket sockets.
 * To scale across multiple instances (G1), swap in a Redis Pub/Sub publisher/subscriber
 * reading process.env.REDIS_URL implementing the exact same MatchEventBus interface.
 */
class InProcessMatchBus implements MatchEventBus {
  private emitter = new EventEmitter();
  readonly mode = 'in-process' as const;

  constructor() {
    this.emitter.setMaxListeners(1000);
  }

  publish(matchId: string, event: WSServerMessage): void {
    this.emitter.emit('message', matchId, event);
  }

  subscribe(handler: (matchId: string, event: WSServerMessage) => void): () => void {
    this.emitter.on('message', handler);
    return () => {
      this.emitter.off('message', handler);
    };
  }
}

export const matchBus: MatchEventBus = new InProcessMatchBus();
