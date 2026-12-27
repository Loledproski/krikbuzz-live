import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuotaRemaining,
  evaluateAutoSyncState,
  IDLE_SYNC_INTERVAL_MS,
  isQuotaExhaustedSameUtcDay,
  LIVE_SYNC_INTERVAL_MS,
  MIN_SCHEDULER_DELAY_MS,
  shouldAcceptRealMatchSnapshot,
  shouldPauseAutoSyncForQuota,
  SPORTSCORE_IDLE_SYNC_INTERVAL_MS,
  SPORTSCORE_LIVE_SYNC_INTERVAL_MS,
} from './realMatchSyncPolicy';

test('computeQuotaRemaining and shouldPauseAutoSyncForQuota respect low-quota safety floor', () => {
  assert.equal(computeQuotaRemaining(null), null);
  assert.equal(
    computeQuotaRemaining({ hitsToday: 41, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null }),
    59
  );
  assert.equal(
    computeQuotaRemaining({ hitsToday: null, hitsUsed: 90, hitsLimit: 100, credits: null, queryTime: null }),
    10
  );
  assert.equal(
    computeQuotaRemaining({ hitsToday: 105, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null }),
    0
  );

  assert.equal(shouldPauseAutoSyncForQuota(null), false);
  assert.equal(
    shouldPauseAutoSyncForQuota({ hitsToday: 89, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null }),
    false
  );
  assert.equal(
    shouldPauseAutoSyncForQuota({ hitsToday: 90, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null }),
    true
  );
  assert.equal(
    shouldPauseAutoSyncForQuota({ hitsToday: 99, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null }),
    true
  );
});

test('evaluateAutoSyncState pauses when unconfigured, low quota, or zero viewers', () => {
  const now = 1_000_000;
  const healthyQuota = { hitsToday: 40, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null };

  assert.equal(
    evaluateAutoSyncState({
      viewerCount: 2,
      liveCount: 1,
      cricApiConfigured: false,
      quotaInfo: healthyQuota,
      lastSuccessMs: now - 30_000,
      nowMs: now,
    }).status,
    'unconfigured'
  );

  const lowQuota = evaluateAutoSyncState({
    viewerCount: 3,
    liveCount: 2,
    cricApiConfigured: true,
    quotaInfo: { hitsToday: 90, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null },
    lastSuccessMs: now - 300_000,
    nowMs: now,
  });
  assert.equal(lowQuota.status, 'paused_quota');
  assert.equal(lowQuota.shouldSyncNow, false);
  assert.equal(lowQuota.nextCheckDelayMs, null);
  assert.equal(lowQuota.remainingHits, 10);

  const noViewers = evaluateAutoSyncState({
    viewerCount: 0,
    liveCount: 2,
    cricApiConfigured: true,
    quotaInfo: healthyQuota,
    lastSuccessMs: now - 300_000,
    nowMs: now,
  });
  assert.equal(noViewers.status, 'paused_no_viewers');
  assert.equal(noViewers.shouldSyncNow, false);
  assert.equal(noViewers.nextCheckDelayMs, null);
});

test('evaluateAutoSyncState uses 2-minute live cadence and 10-minute idle cadence', () => {
  const now = 2_000_000;
  const healthyQuota = { hitsToday: 40, hitsUsed: null, hitsLimit: 100, credits: null, queryTime: null };

  const liveWaiting = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 2,
    cricApiConfigured: true,
    quotaInfo: healthyQuota,
    lastSuccessMs: now - 30_000,
    nowMs: now,
  });
  assert.equal(liveWaiting.status, 'active');
  assert.equal(liveWaiting.intervalMs, LIVE_SYNC_INTERVAL_MS);
  assert.equal(liveWaiting.shouldSyncNow, false);
  assert.equal(liveWaiting.nextCheckDelayMs, 90_000);

  const liveDue = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 2,
    cricApiConfigured: true,
    quotaInfo: healthyQuota,
    lastSuccessMs: now - LIVE_SYNC_INTERVAL_MS - 1_000,
    nowMs: now,
  });
  assert.equal(liveDue.status, 'active');
  assert.equal(liveDue.shouldSyncNow, true);
  assert.equal(liveDue.nextCheckDelayMs, MIN_SCHEDULER_DELAY_MS);

  const idleWaiting = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 0,
    cricApiConfigured: true,
    quotaInfo: healthyQuota,
    lastSuccessMs: now - 60_000,
    nowMs: now,
  });
  assert.equal(idleWaiting.status, 'idle');
  assert.equal(idleWaiting.intervalMs, IDLE_SYNC_INTERVAL_MS);
  assert.equal(idleWaiting.shouldSyncNow, false);
  assert.equal(idleWaiting.nextCheckDelayMs, 540_000);
});

test('shouldAcceptRealMatchSnapshot rejects stale out-of-order Socket.IO revisions', () => {
  assert.equal(shouldAcceptRealMatchSnapshot(0, 100), true);
  assert.equal(shouldAcceptRealMatchSnapshot(100, 100), true);
  assert.equal(shouldAcceptRealMatchSnapshot(100, 105), true);
  assert.equal(shouldAcceptRealMatchSnapshot(105, 100), false);
  assert.equal(shouldAcceptRealMatchSnapshot(105, Number.NaN), false);
});

test('isQuotaExhaustedSameUtcDay blocks only on same UTC day when 0 hits remain', () => {
  const exhausted = { hitsToday: 101, hitsUsed: 1, hitsLimit: 100, credits: 0, queryTime: null };
  const exactZero = { hitsToday: 100, hitsUsed: 1, hitsLimit: 100, credits: 0, queryTime: null };
  const oneLeft = { hitsToday: 99, hitsUsed: 1, hitsLimit: 100, credits: 0, queryTime: null };

  const attemptIso = '2026-12-26T12:31:03.136Z';
  const sameDayNow = Date.parse('2026-12-26T23:59:59.000Z');
  const nextDayNow = Date.parse('2026-12-27T00:00:01.000Z');

  assert.equal(isQuotaExhaustedSameUtcDay(exhausted, attemptIso, sameDayNow), true);
  assert.equal(isQuotaExhaustedSameUtcDay(exactZero, attemptIso, sameDayNow), true);
  assert.equal(isQuotaExhaustedSameUtcDay(exhausted, attemptIso, nextDayNow), false);
  assert.equal(isQuotaExhaustedSameUtcDay(oneLeft, attemptIso, sameDayNow), false);
  assert.equal(isQuotaExhaustedSameUtcDay(null, attemptIso, sameDayNow), false);
  assert.equal(isQuotaExhaustedSameUtcDay(exhausted, null, sameDayNow), false);
  assert.equal(isQuotaExhaustedSameUtcDay(exhausted, 'not-a-date', sameDayNow), false);
});

test('evaluateAutoSyncState uses 20s live / 5m idle cadence for SportScore and ignores CricAPI quota exhaustion', () => {
  const now = 5_000_000;
  const exhaustedQuota = { hitsToday: 100, hitsUsed: 1, hitsLimit: 100, credits: 0, queryTime: null };

  const liveWaiting = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 3,
    cricApiConfigured: false,
    primaryProvider: 'sportscore',
    quotaInfo: exhaustedQuota,
    lastSuccessMs: now - 5_000,
    nowMs: now,
  });
  assert.equal(liveWaiting.status, 'active');
  assert.equal(liveWaiting.intervalMs, SPORTSCORE_LIVE_SYNC_INTERVAL_MS);
  assert.equal(SPORTSCORE_LIVE_SYNC_INTERVAL_MS, 20_000);
  assert.equal(liveWaiting.shouldSyncNow, false);
  assert.equal(liveWaiting.nextCheckDelayMs, 15_000);

  const liveDue = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 3,
    cricApiConfigured: false,
    primaryProvider: 'sportscore',
    quotaInfo: exhaustedQuota,
    lastSuccessMs: now - 21_000,
    nowMs: now,
  });
  assert.equal(liveDue.status, 'active');
  assert.equal(liveDue.shouldSyncNow, true);

  const idleWaiting = evaluateAutoSyncState({
    viewerCount: 1,
    liveCount: 0,
    cricApiConfigured: false,
    primaryProvider: 'sportscore',
    quotaInfo: exhaustedQuota,
    lastSuccessMs: now - 60_000,
    nowMs: now,
  });
  assert.equal(idleWaiting.status, 'idle');
  assert.equal(idleWaiting.intervalMs, SPORTSCORE_IDLE_SYNC_INTERVAL_MS);
  assert.equal(SPORTSCORE_IDLE_SYNC_INTERVAL_MS, 300_000);
  assert.equal(idleWaiting.shouldSyncNow, false);
  assert.equal(idleWaiting.nextCheckDelayMs, 240_000);

  const noViewers = evaluateAutoSyncState({
    viewerCount: 0,
    liveCount: 3,
    cricApiConfigured: true,
    primaryProvider: 'sportscore',
    quotaInfo: exhaustedQuota,
    lastSuccessMs: now - 60_000,
    nowMs: now,
  });
  assert.equal(noViewers.status, 'paused_no_viewers');
  assert.equal(noViewers.shouldSyncNow, false);
});
