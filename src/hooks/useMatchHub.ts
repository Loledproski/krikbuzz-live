import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, type MatchListItem } from '../lib/api';
import type { SeriesInfo, WSServerMessage } from '../shared/types';

const HUB_CACHE_KEY = 'krikbuzz-hub-cache-v1';

interface CachedHub {
  matches: MatchListItem[];
  series: SeriesInfo[];
  savedAt: string;
}

export type HubSocketStatus = 'connecting' | 'connected' | 'offline';

function readCachedHub(): CachedHub | null {
  try {
    const raw = localStorage.getItem(HUB_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedHub;
    if (Array.isArray(parsed.matches) && Array.isArray(parsed.series)) return parsed;
  } catch {
    // ignore corrupted cache
  }
  return null;
}

function writeCachedHub(matches: MatchListItem[], series: SeriesInfo[]): void {
  try {
    const payload: CachedHub = { matches, series, savedAt: new Date().toISOString() };
    localStorage.setItem(HUB_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function useMatchHub() {
  const initialCache = readCachedHub();
  const [matches, setMatches] = useState<MatchListItem[]>(initialCache?.matches ?? []);
  const [series, setSeries] = useState<SeriesInfo[]>(initialCache?.series ?? []);
  const [lastBallByMatch, setLastBallByMatch] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(!initialCache);
  const [error, setError] = useState<string | null>(null);
  const [hubStatus, setHubStatus] = useState<HubSocketStatus>('connecting');

  const loadHub = useCallback(async () => {
    try {
      const [matchRes, seriesRes] = await Promise.all([api.getMatches(), api.getSeries()]);
      setMatches(matchRes.matches);
      setSeries(seriesRes.series);
      setError(null);
      writeCachedHub(matchRes.matches, seriesRes.series);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cricket hub.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  // Connect to lightweight Socket.IO hub room for real-time score ticks across ALL live matches
  useEffect(() => {
    if (!navigator.onLine) {
      setHubStatus('offline');
    } else {
      setHubStatus('connecting');
    }

    const socket: Socket = io({
      path: '/socket.io',
      query: { matchId: 'hub' },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });

    socket.on('connect', () => {
      setHubStatus('connected');
    });

    socket.on('message', (msg: WSServerMessage) => {
      if (msg.type === 'hub_tick') {
        const { tick } = msg;
        setMatches((prev) =>
          prev.map((m) =>
            m.id === tick.matchId
              ? {
                  ...m,
                  status: tick.status,
                  lastSeq: tick.lastSeq,
                  resultText: tick.resultText,
                  currentInnings: tick.scorecard.currentInnings,
                  target: tick.scorecard.target,
                  scorecard: tick.scorecard,
                }
              : m
          )
        );
        if (tick.lastBallLabel) {
          setLastBallByMatch((prev) => ({
            ...prev,
            [tick.matchId]: tick.lastBallLabel!,
          }));
        }
      }
    });

    socket.on('disconnect', () => {
      setHubStatus(navigator.onLine ? 'connecting' : 'offline');
    });

    socket.on('connect_error', () => {
      setHubStatus(navigator.onLine ? 'connecting' : 'offline');
    });

    const handleOnline = () => {
      void loadHub();
      if (!socket.connected) socket.connect();
    };
    const handleOffline = () => {
      setHubStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      socket.disconnect();
    };
  }, [loadHub]);

  return {
    matches,
    series,
    lastBallByMatch,
    loading,
    error,
    hubStatus,
    refreshHub: loadHub,
  };
}
