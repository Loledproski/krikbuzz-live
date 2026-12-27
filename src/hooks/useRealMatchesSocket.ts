import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, type RealMatchesApiResponse } from '../lib/api';
import {
  MANUAL_REFRESH_COOLDOWN_MS,
  shouldAcceptRealMatchSnapshot,
} from '../shared/realMatchSyncPolicy';
import type { RealMatchesSocketPayload } from '../shared/realMatchTypes';

export type RealMatchesSocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface UseRealMatchesSocketOptions {
  onFirstData?: (res: RealMatchesApiResponse) => void;
  onPushUpdate?: (payload: RealMatchesSocketPayload) => void;
}

const FALLBACK_POLL_INTERVAL_MS = 60_000;

export function useRealMatchesSocket(options?: UseRealMatchesSocketOptions) {
  const [data, setData] = useState<RealMatchesApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [socketStatus, setSocketStatus] = useState<RealMatchesSocketStatus>('connecting');
  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState(0);

  const lastRevisionRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);
  const hasCalledFirstDataRef = useRef(false);
  const onFirstDataRef = useRef(options?.onFirstData);
  onFirstDataRef.current = options?.onFirstData;
  const onPushUpdateRef = useRef(options?.onPushUpdate);
  onPushUpdateRef.current = options?.onPushUpdate;

  const applyResponse = useCallback((incoming: RealMatchesApiResponse, incomingRevision?: number) => {
    const rev = incomingRevision ?? incoming.sync.revision ?? 0;
    if (rev > 0 && !shouldAcceptRealMatchSnapshot(lastRevisionRef.current, rev)) {
      return false;
    }
    if (rev > lastRevisionRef.current) {
      lastRevisionRef.current = rev;
    }
    setData(incoming);
    if (!hasCalledFirstDataRef.current) {
      hasCalledFirstDataRef.current = true;
      onFirstDataRef.current?.(incoming);
    }
    return true;
  }, []);

  const loadSnapshot = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      setError(null);
      try {
        const res = await api.getRealMatches({ phase: 'all' });
        applyResponse(res, res.sync.revision);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load real cricket matches.');
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [applyResponse]
  );

  // Initial fast HTTP load from PostgreSQL cache
  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Dedicated Socket.IO room for real-world matches (zero browser polling while connected)
  useEffect(() => {
    if (!navigator.onLine) {
      setSocketStatus('disconnected');
    } else {
      setSocketStatus('connecting');
    }

    const socket: Socket = io({
      path: '/socket.io',
      query: { matchId: 'real-matches' },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });

    socket.on('connect', () => {
      const isReconnect = hasConnectedOnceRef.current;
      hasConnectedOnceRef.current = true;
      setSocketStatus('connected');
      if (isReconnect) {
        socket.emit('real_matches:sync_request');
      }
    });

    socket.on('real_matches:update', (payload: RealMatchesSocketPayload) => {
      if (!payload || !Array.isArray(payload.matches)) return;
      const applied = applyResponse(payload, payload.revision);
      if (applied) {
        setLoading(false);
        setError(null);
        onPushUpdateRef.current?.(payload);
      }
    });

    socket.on('disconnect', () => {
      setSocketStatus(navigator.onLine ? 'reconnecting' : 'disconnected');
    });

    socket.on('connect_error', () => {
      setSocketStatus(navigator.onLine ? 'reconnecting' : 'disconnected');
    });

    const handleOnline = () => {
      setSocketStatus('reconnecting');
      void loadSnapshot({ silent: true });
      if (!socket.connected) socket.connect();
    };
    const handleOffline = () => {
      setSocketStatus('disconnected');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      socket.disconnect();
    };
  }, [applyResponse, loadSnapshot]);

  // Gentle fallback HTTP poll ONLY when Socket.IO is disconnected
  useEffect(() => {
    if (socketStatus === 'connected') return;
    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadSnapshot({ silent: true });
      }
    }, FALLBACK_POLL_INTERVAL_MS);
    return () => window.clearInterval(pollId);
  }, [socketStatus, loadSnapshot]);

  // Tick button cooldown countdown cleanly
  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) {
      setCooldownRemainingSec(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((cooldownUntilMs - Date.now()) / 1000));
      setCooldownRemainingSec(rem);
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntilMs]);

  const manualRefresh = useCallback(async (): Promise<RealMatchesApiResponse> => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await api.refreshRealMatches();
      applyResponse(res, res.sync.revision);
      const serverCooldown = res.sync.cooldownUntil ? Date.parse(res.sync.cooldownUntil) : 0;
      const fallbackCooldown = Date.now() + MANUAL_REFRESH_COOLDOWN_MS;
      const nextCooldown =
        Number.isFinite(serverCooldown) && serverCooldown > Date.now()
          ? Math.min(serverCooldown, Date.now() + MANUAL_REFRESH_COOLDOWN_MS)
          : fallbackCooldown;
      setCooldownUntilMs(nextCooldown);
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to refresh real matches.';
      setError(msg);
      throw err;
    } finally {
      setRefreshing(false);
    }
  }, [applyResponse]);

  return {
    data,
    loading,
    refreshing,
    error,
    socketStatus,
    cooldownRemainingSec,
    manualRefresh,
    reloadSnapshot: loadSnapshot,
  };
}
