import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { computeMatchScorecard } from '../shared/cricketEngine';
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryAI,
  LeaderboardEntry,
  MatchInfo,
  MatchScorecard,
  WSServerMessage,
} from '../shared/types';
import { api } from '../lib/api';

const OFFLINE_CACHE_PREFIX = 'krikbuzz_offline_v1_';

interface OfflineSnapshot {
  match: MatchInfo;
  scorecard: MatchScorecard;
  balls: BallEvent[];
  inningsSummaries: InningsSummaryAI[];
  cachedAt: string;
}

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

function saveOfflineSnapshot(matchId: string, snap: OfflineSnapshot): void {
  try {
    localStorage.setItem(
      `${OFFLINE_CACHE_PREFIX}${matchId}`,
      JSON.stringify({
        ...snap,
        balls: snap.balls.slice(-40),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadOfflineSnapshot(matchId: string): OfflineSnapshot | null {
  try {
    const raw = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineSnapshot;
  } catch {
    return null;
  }
}

export interface WicketAlert {
  seq: number;
  title: string;
  body: string;
}

export function useMatchSocket(
  matchId: string,
  options: {
    onWicket?: (alert: WicketAlert) => void;
    onScoredOver?: (info: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: string }) => void;
  } = {}
) {
  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummaryAI[]>([]);
  const [connectedFans, setConnectedFans] = useState(1);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedSeq, setLastUpdatedSeq] = useState(0);
  const [isUsingCachedData, setIsUsingCachedData] = useState(false);

  const lastSeqRef = useRef(0);
  const matchRef = useRef<MatchInfo | null>(null);
  const ballsRef = useRef<BallEvent[]>([]);
  const summariesRef = useRef<InningsSummaryAI[]>([]);
  const onWicketRef = useRef(options.onWicket);
  const onScoredOverRef = useRef(options.onScoredOver);
  onWicketRef.current = options.onWicket;
  onScoredOverRef.current = options.onScoredOver;

  useEffect(() => {
    matchRef.current = match;
  }, [match]);
  useEffect(() => {
    ballsRef.current = balls;
  }, [balls]);
  useEffect(() => {
    summariesRef.current = inningsSummaries;
  }, [inningsSummaries]);

  const applyNewBall = useCallback(
    (incoming: BallEvent, providedScorecard?: MatchScorecard, isReplay = false) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === incoming.seq)) return prev;
        const next = [...prev, incoming].sort((a, b) => a.seq - b.seq);
        ballsRef.current = next;
        lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);
        setLastUpdatedSeq(lastSeqRef.current);

        const activeMatch = matchRef.current;
        if (activeMatch) {
          const nextScorecard = providedScorecard ?? computeMatchScorecard(activeMatch, next);
          setScorecard(nextScorecard);
          saveOfflineSnapshot(matchId, {
            match: { ...activeMatch, lastSeq: lastSeqRef.current },
            scorecard: nextScorecard,
            balls: next,
            inningsSummaries: summariesRef.current,
            cachedAt: new Date().toISOString(),
          });
        }
        return next;
      });

      if (incoming.isWicket && !isReplay && onWicketRef.current) {
        onWicketRef.current({
          seq: incoming.seq,
          title: `WICKET! ${incoming.dismissedBatter ?? incoming.batter} OUT`,
          body: `${incoming.factText} Score: ${incoming.scoreAfter.runs}/${incoming.scoreAfter.wickets} (${incoming.scoreAfter.overs})`,
        });
      }
    },
    [matchId]
  );

  const appendChatMessage = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-120);
    });
  }, []);

  // Load initial snapshot via REST + connect auto-reconnecting Socket.IO client
  useEffect(() => {
    let cancelled = false;
    let socket: Socket | null = null;
    let hasConnectedOnce = false;

    async function bootstrapAndConnect() {
      setLoading(true);
      setError(null);
      setMatch(null);
      matchRef.current = null;
      setScorecard(null);
      setBalls([]);
      ballsRef.current = [];
      setChatMessages([]);
      setLeaderboard([]);
      setInningsSummaries([]);
      summariesRef.current = [];
      lastSeqRef.current = 0;
      setLastUpdatedSeq(0);

      try {
        const [matchData, ballsData, chatData, lbData] = await Promise.all([
          api.getMatch(matchId),
          api.getBallsSince(matchId, 0),
          api.getChat(matchId),
          api.getLeaderboard(matchId),
        ]);
        if (cancelled) return;

        setMatch(matchData.match);
        matchRef.current = matchData.match;
        setScorecard(matchData.scorecard);
        setBalls(ballsData.balls);
        ballsRef.current = ballsData.balls;
        setInningsSummaries(matchData.inningsSummaries ?? []);
        summariesRef.current = matchData.inningsSummaries ?? [];
        setChatMessages(chatData.messages);
        setLeaderboard(lbData.leaderboard);
        setConnectedFans(Math.max(1, matchData.connectedFans ?? 1));
        setIsUsingCachedData(false);

        const maxSeq = ballsData.balls.length > 0 ? ballsData.balls[ballsData.balls.length - 1].seq : 0;
        lastSeqRef.current = maxSeq;
        setLastUpdatedSeq(maxSeq);

        saveOfflineSnapshot(matchId, {
          match: matchData.match,
          scorecard: matchData.scorecard,
          balls: ballsData.balls,
          inningsSummaries: matchData.inningsSummaries ?? [],
          cachedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (cancelled) return;
        const cached = loadOfflineSnapshot(matchId);
        if (cached) {
          setMatch(cached.match);
          matchRef.current = cached.match;
          setScorecard(cached.scorecard);
          setBalls(cached.balls);
          ballsRef.current = cached.balls;
          setInningsSummaries(cached.inningsSummaries ?? []);
          setIsUsingCachedData(true);
          setConnectionState('offline');
          const maxSeq = cached.balls.length > 0 ? cached.balls[cached.balls.length - 1].seq : 0;
          lastSeqRef.current = maxSeq;
          setLastUpdatedSeq(maxSeq);
        } else {
          setError((err as Error).message || 'Could not load live match data.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }

      if (!cancelled) connectSocketIO();
    }

    function connectSocketIO() {
      if (cancelled) return;
      setConnectionState('connecting');

      socket = io({
        path: '/socket.io',
        query: { matchId, since: String(lastSeqRef.current) },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 800,
        reconnectionDelayMax: 8000,
      });

      let initialReplayComplete = false;

      socket.on('connect', () => {
        if (cancelled) return;
        setConnectionState('live');
        setIsUsingCachedData(false);
        if (hasConnectedOnce && socket) {
          socket.emit('sync', { since: lastSeqRef.current });
        }
        hasConnectedOnce = true;
      });

      socket.on('message', (msg: WSServerMessage) => {
        if (cancelled) return;
        if (msg.type === 'connected') {
          initialReplayComplete = true;
          setConnectedFans(Math.max(1, msg.connectedFans));
          setConnectionState('live');
        } else if (msg.type === 'presence') {
          setConnectedFans(Math.max(1, msg.connectedFans));
        } else if (msg.type === 'ball') {
          applyNewBall(msg.ball, msg.scorecard, !initialReplayComplete);
        } else if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.seq
                ? { ...b, commentary: msg.commentary, commentaryStatus: msg.status }
                : b
            )
          );
        } else if (msg.type === 'chat') {
          appendChatMessage(msg.message);
        } else if (msg.type === 'leaderboard') {
          setLeaderboard(msg.leaderboard);
          if (msg.scoredOver && onScoredOverRef.current) {
            onScoredOverRef.current(msg.scoredOver);
          }
        } else if (msg.type === 'innings_summary') {
          setInningsSummaries((prev) => {
            const idx = prev.findIndex((s) => s.innings === msg.summary.innings);
            const next = idx >= 0
              ? prev.map((s, i) => (i === idx ? msg.summary : s))
              : [...prev, msg.summary];
            summariesRef.current = next;
            return next;
          });
        } else if (msg.type === 'match_reset') {
          lastSeqRef.current = 0;
          setLastUpdatedSeq(0);
          setMatch(msg.match);
          matchRef.current = msg.match;
          setScorecard(msg.scorecard);
          setBalls([]);
          ballsRef.current = [];
          setInningsSummaries([]);
          summariesRef.current = [];
          setLeaderboard([]);
        } else if (msg.type === 'match_status') {
          setMatch(msg.match);
          matchRef.current = msg.match;
        }
      });

      socket.on('disconnect', () => {
        if (cancelled) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
      });

      socket.on('connect_error', () => {
        if (cancelled) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
      });
    }

    void bootstrapAndConnect();

    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, [matchId, applyNewBall, appendChatMessage]);

  const refreshMatch = useCallback(async () => {
    try {
      const [matchData, lbData] = await Promise.all([
        api.getMatch(matchId),
        api.getLeaderboard(matchId),
      ]);
      setMatch(matchData.match);
      matchRef.current = matchData.match;
      setScorecard(matchData.scorecard);
      setLeaderboard(lbData.leaderboard);
    } catch {
      // Ignore refresh error silently when offline
    }
  }, [matchId]);

  return {
    match,
    scorecard,
    balls,
    chatMessages,
    leaderboard,
    inningsSummaries,
    connectedFans,
    connectionState,
    loading,
    error,
    lastUpdatedSeq,
    isUsingCachedData,
    appendChatMessage,
    setLeaderboard,
    refreshMatch,
  };
}
