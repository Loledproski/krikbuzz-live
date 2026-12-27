import type { RealMatchAutoSyncStatus, RealMatchQuotaInfo } from './realMatchTypes';

// SportScore public free-tier sync policy constants (~10,000 hits/24h budget)
export const SPORTSCORE_LIVE_SYNC_INTERVAL_MS = 20 * 1000; // 20 seconds while live matches exist and viewers are watching
export const SPORTSCORE_IDLE_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes when zero matches are live
export const SPORTSCORE_TEAM_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes for upcoming team schedules
export const SPORTSCORE_DETAIL_CACHE_TTL_MS = 20 * 1000; // 20 seconds (aligned with live fixture poll to reduce API calls)
export const SPORTSCORE_COMPLETED_DETAIL_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes for finished match scorecards

// Viewer-gated CricAPI free-tier fallback sync policy constants (100 hits/day budget)
export const LIVE_SYNC_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes while live matches exist and viewers are watching
export const IDLE_SYNC_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes when zero matches are live
export const LOW_QUOTA_PAUSE_REMAINING = 10; // Pause automatic background sync when <= 10 hits remain
export const MANUAL_REFRESH_COOLDOWN_MS = 10 * 1000; // 10-second button cooldown against accidental spam
export const MIN_SCHEDULER_DELAY_MS = 5 * 1000; // Guard against tight retry loops
export const FULL_SCHEDULE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for full upcoming series schedule
export const MANUAL_FULL_MIN_GAP_MS = 30 * 60 * 1000; // Avoid burning 9+ schedule hits on rapid manual refreshes

export interface AutoSyncEvaluationInput {
  viewerCount: number;
  liveCount: number;
  cricApiConfigured: boolean;
  primaryProvider?: 'sportscore' | 'cricapi' | 'gemini' | 'none';
  quotaInfo: RealMatchQuotaInfo | null;
  lastSuccessMs: number;
  nowMs: number;
}

export interface AutoSyncEvaluation {
  status: RealMatchAutoSyncStatus;
  intervalMs: number | null;
  shouldSyncNow: boolean;
  nextCheckDelayMs: number | null;
  remainingHits: number | null;
}

/**
 * Returns remaining CricAPI daily hits if known, or null when unavailable.
 */
export function computeQuotaRemaining(quotaInfo: RealMatchQuotaInfo | null): number | null {
  if (!quotaInfo || quotaInfo.hitsLimit === null || !Number.isFinite(quotaInfo.hitsLimit)) {
    return null;
  }
  const used =
    quotaInfo.hitsToday !== null && Number.isFinite(quotaInfo.hitsToday)
      ? quotaInfo.hitsToday
      : quotaInfo.hitsUsed !== null && Number.isFinite(quotaInfo.hitsUsed)
        ? quotaInfo.hitsUsed
        : null;
  if (used === null) return null;
  return Math.max(0, quotaInfo.hitsLimit - used);
}

/**
 * True when remaining daily CricAPI quota has reached the safety floor (<= 10 hits left).
 */
export function shouldPauseAutoSyncForQuota(quotaInfo: RealMatchQuotaInfo | null): boolean {
  const remaining = computeQuotaRemaining(quotaInfo);
  return remaining !== null && remaining <= LOW_QUOTA_PAUSE_REMAINING;
}

/**
 * True when CricAPI daily quota is exhausted (0 hits remaining) AND the last
 * upstream attempt occurred on the same UTC calendar day. After UTC midnight,
 * this returns false so a manual Refresh can probe the newly reset quota.
 */
export function isQuotaExhaustedSameUtcDay(
  quotaInfo: RealMatchQuotaInfo | null,
  lastAttemptIso: string | null | undefined,
  nowMs: number
): boolean {
  const remaining = computeQuotaRemaining(quotaInfo);
  if (remaining !== 0) return false;
  if (!lastAttemptIso) return false;
  const attemptMs = Date.parse(lastAttemptIso);
  if (!Number.isFinite(attemptMs) || !Number.isFinite(nowMs)) return false;
  const attemptUtcDay = new Date(attemptMs).toISOString().slice(0, 10);
  const nowUtcDay = new Date(nowMs).toISOString().slice(0, 10);
  return attemptUtcDay === nowUtcDay;
}

/**
 * Evaluates whether the viewer-gated background scheduler should run, idle, or pause.
 */
export function evaluateAutoSyncState(input: AutoSyncEvaluationInput): AutoSyncEvaluation {
  const remainingHits = computeQuotaRemaining(input.quotaInfo);
  const usingSportScore = input.primaryProvider === 'sportscore';

  if (!usingSportScore && !input.cricApiConfigured) {
    return {
      status: 'unconfigured',
      intervalMs: null,
      shouldSyncNow: false,
      nextCheckDelayMs: null,
      remainingHits,
    };
  }

  if (!usingSportScore && remainingHits !== null && remainingHits <= LOW_QUOTA_PAUSE_REMAINING) {
    return {
      status: 'paused_quota',
      intervalMs: null,
      shouldSyncNow: false,
      nextCheckDelayMs: null,
      remainingHits,
    };
  }

  if (input.viewerCount <= 0) {
    return {
      status: 'paused_no_viewers',
      intervalMs: null,
      shouldSyncNow: false,
      nextCheckDelayMs: null,
      remainingHits,
    };
  }

  const isLive = input.liveCount > 0;
  const intervalMs = usingSportScore
    ? isLive
      ? SPORTSCORE_LIVE_SYNC_INTERVAL_MS
      : SPORTSCORE_IDLE_SYNC_INTERVAL_MS
    : isLive
      ? LIVE_SYNC_INTERVAL_MS
      : IDLE_SYNC_INTERVAL_MS;
  const status: RealMatchAutoSyncStatus = isLive ? 'active' : 'idle';
  const elapsedMs = input.lastSuccessMs > 0 ? Math.max(0, input.nowMs - input.lastSuccessMs) : intervalMs;
  const shouldSyncNow = elapsedMs >= intervalMs;
  const nextCheckDelayMs = shouldSyncNow
    ? MIN_SCHEDULER_DELAY_MS
    : Math.max(MIN_SCHEDULER_DELAY_MS, intervalMs - elapsedMs);

  return {
    status,
    intervalMs,
    shouldSyncNow,
    nextCheckDelayMs,
    remainingHits,
  };
}

/**
 * Monotonic revision check so clients never overwrite newer Socket.IO frames with stale ones.
 */
export function shouldAcceptRealMatchSnapshot(currentRevision: number, incomingRevision: number): boolean {
  if (!Number.isFinite(incomingRevision)) return false;
  if (currentRevision <= 0) return true;
  return incomingRevision >= currentRevision;
}
