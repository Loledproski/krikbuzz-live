import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { WebSocket, WebSocketServer } from 'ws';
import { matchBus } from './pubsub.ts';
import {
  getRealMatchesSnapshot,
  setRealMatchesBroadcaster,
  setRealMatchesViewerCount,
} from './realMatches.ts';
import { store } from './store.ts';
import type { WSServerMessage } from '../shared/types.ts';

const REAL_MATCHES_ROOM = 'real-matches';

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  highestSentSeq: number;
  isReplaying: boolean;
  liveBuffer: WSServerMessage[];
  isAlive: boolean;
}

interface IOClientMeta {
  socket: Socket;
  matchId: string;
  highestSentSeq: number;
  isReplaying: boolean;
  liveBuffer: WSServerMessage[];
}

export class MatchWebSocketHub {
  private wss: WebSocketServer;
  private io: SocketIOServer;
  private clientsByMatch = new Map<string, Set<ClientMeta>>();
  private ioClientsByMatch = new Map<string, Set<IOClientMeta>>();
  private realMatchesClients = new Set<Socket>();
  private unsubscribeBus: (() => void) | null = null;
  private heartbeatInterval: NodeJS.Timeout | null = null;

  constructor(server: HttpServer) {
    // 1. Native WebSocket hub at /ws?matchId=<id>&since=<seq> (required contract)
    // Use noServer so ws does not reject /socket.io upgrade handshakes with HTTP 400.
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req.url ?? '/ws'));
    this.wss.on('error', (err) => {
      console.error('[wsHub] WebSocketServer error:', err.message);
    });

    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => {
        socket.destroy();
      });
      try {
        const parsed = new URL(req.url ?? '/', 'http://localhost');
        if (parsed.pathname === '/ws') {
          this.wss.handleUpgrade(req, socket, head, (ws) => {
            this.wss.emit('connection', ws, req);
          });
        }
      } catch {
        socket.destroy();
      }
    });

    // 2. Socket.IO hub at /socket.io (supports real-time rooms, replay, and horizontal scaling adapter)
    this.io = new SocketIOServer(server, {
      path: '/socket.io',
      cors: { origin: true, methods: ['GET', 'POST'] },
      transports: ['websocket', 'polling'],
    });
    this.io.engine.on('connection_error', (err) => {
      console.warn('[wsHub] Socket.IO connection error:', err.message);
    });
    this.io.on('connection', (socket) => this.handleSocketIOConnection(socket));

    // Register isolated broadcaster for real-world CricAPI live pushes
    setRealMatchesBroadcaster((payload) => {
      this.io.to(REAL_MATCHES_ROOM).emit('real_matches:update', payload);
    });

    this.unsubscribeBus = matchBus.subscribe((matchId, event) => {
      this.broadcastToMatch(matchId, event);
    });

    this.heartbeatInterval = setInterval(() => {
      for (const clients of this.clientsByMatch.values()) {
        for (const meta of clients) {
          if (!meta.isAlive) {
            meta.ws.terminate();
            continue;
          }
          meta.isAlive = false;
          if (meta.ws.readyState === WebSocket.OPEN) {
            meta.ws.ping();
          }
        }
      }
    }, 25000);
  }

  getConnectedCount(matchId: string): number {
    return (
      (this.clientsByMatch.get(matchId)?.size ?? 0) +
      (this.ioClientsByMatch.get(matchId)?.size ?? 0)
    );
  }

  getTotalConnectedClients(): number {
    let total = 0;
    for (const s of this.clientsByMatch.values()) total += s.size;
    for (const s of this.ioClientsByMatch.values()) total += s.size;
    return total;
  }

  private handleSocketIOConnection(socket: Socket): void {
    const rawMatchId = String(socket.handshake.query.matchId ?? 'demo').trim() || 'demo';

    // Dedicated room for real-world CricAPI matches (completely isolated from Demo Arena)
    if (rawMatchId === REAL_MATCHES_ROOM) {
      this.handleRealMatchesSocketIO(socket);
      return;
    }

    const sinceRaw = socket.handshake.query.since;
    const sinceSeq =
      sinceRaw !== undefined ? Math.max(0, Number.parseInt(String(sinceRaw), 10) || 0) : 0;

    const isHub = rawMatchId === 'hub';
    if (!isHub && !store.getMatch(rawMatchId)) {
      socket.emit('error', { message: `Match '${rawMatchId}' not found` });
      socket.disconnect(true);
      return;
    }

    const meta: IOClientMeta = {
      socket,
      matchId: rawMatchId,
      highestSentSeq: sinceSeq,
      isReplaying: !isHub,
      liveBuffer: [],
    };

    if (!this.ioClientsByMatch.has(rawMatchId)) {
      this.ioClientsByMatch.set(rawMatchId, new Set());
    }
    const room = this.ioClientsByMatch.get(rawMatchId)!;
    room.add(meta);
    void socket.join(`match:${rawMatchId}`);

    socket.on('disconnect', () => {
      room.delete(meta);
      if (!isHub) this.broadcastPresence(rawMatchId);
    });

    socket.on('sync', (payload: { since?: number }) => {
      if (isHub || typeof payload?.since !== 'number') return;
      this.replayBallsIO(meta, payload.since);
    });

    if (isHub) {
      socket.emit('message', {
        type: 'connected',
        matchId: 'hub',
        latestSeq: 0,
        replayedCount: 0,
        connectedFans: this.getConnectedCount('hub'),
      } satisfies WSServerMessage);
      return;
    }

    const replayed = this.replayBallsIO(meta, sinceSeq);
    const match = store.getMatch(rawMatchId);
    socket.emit('message', {
      type: 'connected',
      matchId: rawMatchId,
      latestSeq: match?.lastSeq ?? 0,
      replayedCount: replayed,
      connectedFans: this.getConnectedCount(rawMatchId),
    } satisfies WSServerMessage);

    meta.isReplaying = false;
    const buffered = meta.liveBuffer.splice(0);
    for (const evt of buffered) {
      this.deliverEventToIOClient(meta, evt);
    }

    this.broadcastPresence(rawMatchId);
  }

  private handleRealMatchesSocketIO(socket: Socket): void {
    this.realMatchesClients.add(socket);
    void socket.join(REAL_MATCHES_ROOM);
    setRealMatchesViewerCount(this.realMatchesClients.size);

    const emitSnapshot = () => {
      void getRealMatchesSnapshot('snapshot')
        .then((payload) => {
          if (socket.connected) {
            socket.emit('real_matches:update', payload);
          }
        })
        .catch((err) => {
          console.warn('[wsHub] Failed to emit real matches snapshot:', err instanceof Error ? err.message : err);
        });
    };

    socket.on('real_matches:sync_request', () => {
      emitSnapshot();
    });

    socket.on('disconnect', () => {
      this.realMatchesClients.delete(socket);
      setRealMatchesViewerCount(this.realMatchesClients.size);
    });

    emitSnapshot();
  }

  private replayBallsIO(meta: IOClientMeta, sinceSeq: number): number {
    const missed = store.getBallsSince(meta.matchId, sinceSeq);
    let sent = 0;
    for (const ball of missed) {
      if (ball.seq <= meta.highestSentSeq) continue;
      const msg: WSServerMessage = {
        type: 'ball',
        matchId: meta.matchId,
        seq: ball.seq,
        ball,
      };
      meta.socket.emit('message', msg);
      meta.socket.emit('ball', msg);
      meta.highestSentSeq = ball.seq;
      sent += 1;
    }
    return sent;
  }

  private deliverEventToIOClient(meta: IOClientMeta, event: WSServerMessage): void {
    if (event.type === 'ball') {
      if (event.seq <= meta.highestSentSeq) return;
      meta.highestSentSeq = event.seq;
    } else if (event.type === 'match_reset') {
      meta.highestSentSeq = 0;
    }
    meta.socket.emit('message', event);
    meta.socket.emit(event.type, event);
  }

  private handleConnection(ws: WebSocket, rawUrl: string): void {
    const parsed = new URL(rawUrl, 'http://localhost');
    const matchId = parsed.searchParams.get('matchId')?.trim() || 'demo';
    const sinceParam = parsed.searchParams.get('since');
    const sinceSeq = sinceParam !== null ? Math.max(0, Number.parseInt(sinceParam, 10) || 0) : 0;

    const isHub = matchId === 'hub';
    if (!isHub && !store.getMatch(matchId)) {
      ws.close(4004, `Match '${matchId}' not found`);
      return;
    }

    const meta: ClientMeta = {
      ws,
      matchId,
      highestSentSeq: sinceSeq,
      isReplaying: !isHub,
      liveBuffer: [],
      isAlive: true,
    };

    if (!this.clientsByMatch.has(matchId)) {
      this.clientsByMatch.set(matchId, new Set());
    }
    const room = this.clientsByMatch.get(matchId)!;
    room.add(meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('close', () => {
      room.delete(meta);
      if (!isHub) this.broadcastPresence(matchId);
    });

    ws.on('error', () => {
      room.delete(meta);
    });

    ws.on('message', (data) => {
      if (isHub) return;
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; since?: number };
        if (msg.type === 'sync' && typeof msg.since === 'number') {
          this.replayBalls(meta, msg.since);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    if (isHub) {
      this.safeSend(
        ws,
        JSON.stringify({
          type: 'connected',
          matchId: 'hub',
          latestSeq: 0,
          replayedCount: 0,
          connectedFans: this.getConnectedCount('hub'),
        } satisfies WSServerMessage)
      );
      return;
    }

    const replayedBalls = this.replayBalls(meta, sinceSeq);
    const match = store.getMatch(matchId);

    this.safeSend(
      ws,
      JSON.stringify({
        type: 'connected',
        matchId,
        latestSeq: match?.lastSeq ?? 0,
        replayedCount: replayedBalls,
        connectedFans: this.getConnectedCount(matchId),
      } satisfies WSServerMessage)
    );

    meta.isReplaying = false;
    const buffered = meta.liveBuffer.splice(0);
    for (const evt of buffered) {
      this.deliverEventToClient(meta, evt, JSON.stringify(evt));
    }

    this.broadcastPresence(matchId);
  }

  private replayBalls(meta: ClientMeta, sinceSeq: number): number {
    const missed = store.getBallsSince(meta.matchId, sinceSeq);
    let sent = 0;
    for (const ball of missed) {
      if (ball.seq <= meta.highestSentSeq) continue;
      const msg: WSServerMessage = {
        type: 'ball',
        matchId: meta.matchId,
        seq: ball.seq,
        ball,
      };
      this.safeSend(meta.ws, JSON.stringify(msg));
      meta.highestSentSeq = ball.seq;
      sent += 1;
    }
    return sent;
  }

  private broadcastToMatch(matchId: string, event: WSServerMessage): void {
    // Broadcast to native /ws clients
    const wsRoom = this.clientsByMatch.get(matchId);
    if (wsRoom && wsRoom.size > 0) {
      const serialized = JSON.stringify(event);
      for (const meta of wsRoom) {
        if (meta.ws.readyState !== WebSocket.OPEN) continue;
        if (meta.isReplaying) {
          meta.liveBuffer.push(event);
        } else {
          this.deliverEventToClient(meta, event, serialized);
        }
      }
    }

    // Broadcast to Socket.IO clients
    const ioRoom = this.ioClientsByMatch.get(matchId);
    if (ioRoom && ioRoom.size > 0) {
      for (const meta of ioRoom) {
        if (meta.isReplaying) {
          meta.liveBuffer.push(event);
        } else {
          this.deliverEventToIOClient(meta, event);
        }
      }
    }
  }

  private deliverEventToClient(
    meta: ClientMeta,
    event: WSServerMessage,
    serialized: string
  ): void {
    if (event.type === 'ball') {
      if (event.seq <= meta.highestSentSeq) return;
      meta.highestSentSeq = event.seq;
    } else if (event.type === 'match_reset') {
      meta.highestSentSeq = 0;
    }
    this.safeSend(meta.ws, serialized);
  }

  private broadcastPresence(matchId: string): void {
    const count = this.getConnectedCount(matchId);
    const event: WSServerMessage = {
      type: 'presence',
      matchId,
      connectedFans: count,
    };
    const wsRoom = this.clientsByMatch.get(matchId);
    if (wsRoom && wsRoom.size > 0) {
      const msg = JSON.stringify(event);
      for (const meta of wsRoom) {
        if (meta.ws.readyState === WebSocket.OPEN) {
          this.safeSend(meta.ws, msg);
        }
      }
    }
    const ioRoom = this.ioClientsByMatch.get(matchId);
    if (ioRoom && ioRoom.size > 0) {
      for (const meta of ioRoom) {
        meta.socket.emit('message', event);
        meta.socket.emit('presence', event);
      }
    }
  }

  private safeSend(ws: WebSocket, payload: string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(payload);
    } catch {
      // Socket closed mid-write
    }
  }

  close(): void {
    this.realMatchesClients.clear();
    setRealMatchesViewerCount(0);
    if (this.unsubscribeBus) this.unsubscribeBus();
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    this.io.close();
    this.wss.close();
  }
}
