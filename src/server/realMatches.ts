import { desc, eq, inArray } from 'drizzle-orm';
import { db, isPostgresConfigured } from '../db/index.ts';
import { realMatches, realMatchSyncState } from '../db/schema.ts';
import { parseGroundedLineupOutput } from '../shared/groundedLineupParser.ts';
import {
  classifyCricApiPhase,
  computeRealMatchCounts,
  extractJsonFromGroundedText,
  filterAndSortRealMatches,
  inferMatchTypeFromName,
  isMajorCricketFixture,
  mergeAndDeduplicateCricApiMatches,
  normalizeWebSearchMatches,
  parseCricApiQuota,
  pickNewerLiveMatchEntry,
  reconcileStaleLiveMatches,
  sanitizeUrl,
  verifyRealMatchParity,
  type RawCricApiMatch,
  type RawCricApiResponse,
} from '../shared/realMatchParser.ts';
import {
  computeQuotaRemaining,
  evaluateAutoSyncState,
  FULL_SCHEDULE_TTL_MS,
  isQuotaExhaustedSameUtcDay,
  LIVE_SYNC_INTERVAL_MS,
  MANUAL_REFRESH_COOLDOWN_MS,
  shouldPauseAutoSyncForQuota,
  SPORTSCORE_COMPLETED_DETAIL_CACHE_TTL_MS,
  SPORTSCORE_DETAIL_CACHE_TTL_MS,
  SPORTSCORE_IDLE_SYNC_INTERVAL_MS,
  SPORTSCORE_LIVE_SYNC_INTERVAL_MS,
  SPORTSCORE_TEAM_CACHE_TTL_MS,
} from '../shared/realMatchSyncPolicy.ts';
import {
  applyDetailSnapshotToRecord,
  getSportScoreQuerySlug,
  mergeSportScoreMatches,
  normalizeSportScoreDetail,
  pickFresherRealScores,
  type RawSportScoreDetailResponse,
  type RawSportScoreFixturesResponse,
  type RawSportScoreMatch,
  type RawSportScoreTeamResponse,
} from '../shared/sportScoreParser.ts';
import type {
  RealMatchCitation,
  RealMatchDetailResponse,
  RealMatchGroundedLineupResponse,
  RealMatchesApiResponse,
  RealMatchesSocketPayload,
  RealMatchParityReport,
  RealMatchQuotaInfo,
  RealMatchRecord,
  RealMatchSource,
  RealMatchSyncStatus,
} from '../shared/realMatchTypes.ts';
import {
  getGeminiClient,
  getQuotaCooldownUntil,
  isQuotaCooldownActive,
  MODEL_ID,
  noteUpstreamError,
} from './gemini.ts';

// Cache TTLs to protect daily API & Gemini quotas
const CRICAPI_SERIES_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes for series_info cache
const WEB_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const COMMENTARY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes per match

// Cached series_info / SportScore team schedules & scorecard detail cache
let cachedSeriesFixtures: RawCricApiMatch[] = [];
let lastSeriesFetchMs = 0;
let lastFullScheduleSyncMs = 0;
let cachedSportScoreTeamRows: RawSportScoreMatch[] = [];
let lastSportScoreTeamFetchMs = 0;
const sportScoreDetailCache = new Map<string, { detail: RealMatchDetailResponse; cachedAtMs: number }>();
const inflightDetailRequests = new Map<string, Promise<RealMatchDetailResponse>>();

const SPORTSCORE_BASE_URL = 'https://sportscore.com';
const SPORTSCORE_MAJOR_TEAM_SLUGS = ['india', 'australia', 'england', 'south-africa', 'new-zealand', 'india-women'] as const;

// Viewer-gated background scheduler state
let currentViewerCount = 0;
let currentRevision = 0;
let autoSyncTimer: NodeJS.Timeout | null = null;
let onUpdateBroadcast: ((payload: RealMatchesSocketPayload) => void) | null = null;
let schedulerStopped = false;

function nextRevision(): number {
  const now = Date.now();
  currentRevision = now > currentRevision ? now : currentRevision + 1;
  return currentRevision;
}

function getLiveMatchCount(): number {
  let count = 0;
  for (const m of memoryMatches) {
    if (m.record.phase === 'live') count += 1;
  }
  return count;
}

// In-memory mirror so responses are instant even before/without Postgres writes
let memoryMatches: Array<{ record: RealMatchRecord; rawPayload: unknown }> = [];
let memorySync: {
  source: RealMatchSource | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  quotaInfo: RealMatchQuotaInfo | null;
  cooldownUntil: string | null;
} = {
  source: null,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
  quotaInfo: null,
  cooldownUntil: null,
};
let memoryLoadedFromDb = false;
let inflightSync: Promise<{
  reason: RealMatchSyncStatus['refreshReason'];
  source: RealMatchSource | null;
  error: string | null;
}> | null = null;

function isCricApiConfigured(): boolean {
  const key = process.env.CRICKET_API_KEY?.trim();
  return Boolean(key && key.length > 5 && !key.startsWith('MY_'));
}

function isGeminiConfigured(): boolean {
  return getGeminiClient() !== null;
}

function getSportScoreHeaders(): Record<string, string> {
  const key = process.env.SPORTSCORE_API_KEY?.trim();
  return key && key.length > 5 && !key.startsWith('MY_') ? { 'X-Api-Key': key } : {};
}

function formatUtcDateOffset(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function fetchSportScoreJson<T>(path: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${SPORTSCORE_BASE_URL}${path}`, {
      headers: getSportScoreHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`SportScore HTTP ${res.status} on ${path}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSportScoreFixtures(forceTeamRefresh = false): Promise<{
  entries: Array<{ record: RealMatchRecord; rawPayload: unknown }>;
}> {
  const yesterdayUtc = formatUtcDateOffset(-1);
  const todayUtc = formatUtcDateOffset(0);
  const nowMs = Date.now();

  const [yesterdayRes, todayRes] = await Promise.allSettled([
    fetchSportScoreJson<RawSportScoreFixturesResponse>(
      `/api/v1/fixtures/?sport=cricket&date=${yesterdayUtc}&limit=200`,
      8500
    ),
    fetchSportScoreJson<RawSportScoreFixturesResponse>(
      `/api/v1/fixtures/?sport=cricket&date=${todayUtc}&limit=200`,
      8500
    ),
  ]);

  const batches: RawSportScoreMatch[][] = [];
  if (yesterdayRes.status === 'fulfilled' && Array.isArray(yesterdayRes.value?.matches)) {
    batches.push(yesterdayRes.value.matches as RawSportScoreMatch[]);
  }
  if (todayRes.status === 'fulfilled' && Array.isArray(todayRes.value?.matches)) {
    batches.push(todayRes.value.matches as RawSportScoreMatch[]);
  }

  if (batches.length === 0) {
    const errY = yesterdayRes.status === 'rejected' ? String(yesterdayRes.reason) : 'empty';
    const errT = todayRes.status === 'rejected' ? String(todayRes.reason) : 'empty';
    throw new Error(`SportScore fixtures unavailable (${errT}; ${errY})`);
  }

  // Refresh major upcoming bilateral team schedules every 45 min (or on empty cache / forced refresh)
  const teamCacheStale =
    forceTeamRefresh ||
    cachedSportScoreTeamRows.length === 0 ||
    nowMs - lastSportScoreTeamFetchMs >= SPORTSCORE_TEAM_CACHE_TTL_MS;

  if (teamCacheStale) {
    const teamResults = await Promise.allSettled(
      SPORTSCORE_MAJOR_TEAM_SLUGS.map((slug) =>
        fetchSportScoreJson<RawSportScoreTeamResponse>(
          `/api/v1/team/?sport=cricket&slug=${encodeURIComponent(slug)}&limit=15`,
          7000
        )
      )
    );
    const collectedTeamRows: RawSportScoreMatch[] = [];
    for (const r of teamResults) {
      if (r.status === 'fulfilled' && Array.isArray(r.value?.matches)) {
        collectedTeamRows.push(...(r.value.matches as RawSportScoreMatch[]));
      }
    }
    if (collectedTeamRows.length > 0) {
      cachedSportScoreTeamRows = collectedTeamRows;
      lastSportScoreTeamFetchMs = nowMs;
    }
  }

  if (cachedSportScoreTeamRows.length > 0) {
    batches.push(cachedSportScoreTeamRows);
  }

  const fetchedAt = new Date().toISOString();
  const merged = mergeSportScoreMatches(batches, fetchedAt);
  const entries = merged.filter((m) => isMajorCricketFixture(m.record));
  if (entries.length === 0) {
    throw new Error('SportScore returned zero valid major cricket fixtures.');
  }
  return { entries };
}

function mapDbRowToEntry(row: typeof realMatches.$inferSelect): {
  record: RealMatchRecord;
  rawPayload: unknown;
} {
  return {
    record: {
      id: row.id,
      source: row.source,
      externalId: row.externalId,
      name: row.name,
      seriesName: row.seriesName ?? null,
      matchType: row.matchType,
      phase: row.phase,
      statusText: row.statusText,
      venue: row.venue ?? null,
      matchDate: row.matchDate ?? null,
      dateTimeGmt: row.dateTimeGmt ?? null,
      matchStarted: row.matchStarted,
      matchEnded: row.matchEnded,
      teams: Array.isArray(row.teamsJson) ? row.teamsJson : [],
      scores: Array.isArray(row.scoresJson) ? row.scoresJson : [],
      capabilities: row.capabilitiesJson ?? null,
      summaryCommentary: row.summaryCommentary ?? null,
      citations: Array.isArray(row.citationsJson) ? row.citationsJson : [],
      fetchedAt: row.fetchedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
    rawPayload: row.rawPayloadJson,
  };
}

async function ensureLoadedFromDb(): Promise<void> {
  if (memoryLoadedFromDb || !isPostgresConfigured()) return;
  try {
    const [rows, syncRows] = await Promise.all([
      db.select().from(realMatches).orderBy(desc(realMatches.updatedAt)),
      db.select().from(realMatchSyncState).orderBy(desc(realMatchSyncState.updatedAt)),
    ]);

    memoryMatches = rows.map(mapDbRowToEntry);
    const latestSync = syncRows[0];
    if (latestSync) {
      memorySync = {
        source: latestSync.source,
        lastAttemptAt: latestSync.lastAttemptAt?.toISOString() ?? null,
        lastSuccessAt: latestSync.lastSuccessAt?.toISOString() ?? null,
        lastError: latestSync.lastError ?? null,
        quotaInfo: latestSync.quotaInfoJson ?? null,
        cooldownUntil: latestSync.cooldownUntil?.toISOString() ?? null,
      };
      // Avoid burning 9+ schedule hits after a server restart when Cloud SQL already holds the full tour catalog
      if (latestSync.source === 'cricapi' && memoryMatches.length >= 20 && latestSync.lastSuccessAt) {
        lastFullScheduleSyncMs = latestSync.lastSuccessAt.getTime();
      }
      // Demote any stale/ghost "live" rows and backfill missing matchType from title on hydration
      if (latestSync.source === 'cricapi' && latestSync.lastSuccessAt) {
        const reclassifiedIds: string[] = [];
        const updatedTypeEntries: Array<{ id: string; matchType: RealMatchRecord['matchType'] }> = [];
        memoryMatches = memoryMatches.map((entry) => {
          if (entry.record.source !== 'cricapi' || !entry.rawPayload || typeof entry.rawPayload !== 'object') {
            return entry;
          }
          const raw = entry.rawPayload as RawCricApiMatch;
          let nextRecord = entry.record;
          if (nextRecord.phase === 'live' && classifyCricApiPhase(raw) === 'completed') {
            reclassifiedIds.push(nextRecord.id);
            nextRecord = { ...nextRecord, phase: 'completed' };
          }
          if (nextRecord.matchType === 'unknown') {
            const inferred = inferMatchTypeFromName(nextRecord.name);
            if (inferred !== 'unknown') {
              updatedTypeEntries.push({ id: nextRecord.id, matchType: inferred });
              nextRecord = { ...nextRecord, matchType: inferred };
            }
          }
          return nextRecord === entry.record ? entry : { ...entry, record: nextRecord };
        });
        if (reclassifiedIds.length > 0) {
          await db
            .update(realMatches)
            .set({ phase: 'completed', updatedAt: new Date() })
            .where(inArray(realMatches.id, reclassifiedIds));
        }
        for (const item of updatedTypeEntries) {
          await db
            .update(realMatches)
            .set({ matchType: item.matchType, updatedAt: new Date() })
            .where(eq(realMatches.id, item.id));
        }

        const { entries: reconciled, demotedIds } = reconcileStaleLiveMatches(
          memoryMatches,
          latestSync.lastSuccessAt.getTime()
        );
        if (demotedIds.length > 0) {
          memoryMatches = reconciled;
          await db
            .update(realMatches)
            .set({ phase: 'completed', updatedAt: new Date() })
            .where(inArray(realMatches.id, demotedIds));
          console.log(`[realMatches] Demoted ${demotedIds.length} stale live match(es) on hydration:`, demotedIds);
        }
      }
    }
    memoryLoadedFromDb = true;
  } catch (err) {
    console.warn('[realMatches] Could not hydrate cache from PostgreSQL:', err instanceof Error ? err.message : err);
  }
}

async function persistSyncState(params: {
  source: RealMatchSource;
  lastAttemptAt: Date;
  lastSuccessAt: Date | null;
  lastError: string | null;
  quotaInfo: RealMatchQuotaInfo | null;
  matchCount: number;
  cooldownUntil: Date | null;
}): Promise<void> {
  memorySync = {
    source: params.source,
    lastAttemptAt: params.lastAttemptAt.toISOString(),
    lastSuccessAt: params.lastSuccessAt?.toISOString() ?? memorySync.lastSuccessAt,
    lastError: params.lastError,
    quotaInfo: params.quotaInfo ?? memorySync.quotaInfo,
    cooldownUntil: params.cooldownUntil?.toISOString() ?? null,
  };

  if (!isPostgresConfigured()) return;
  try {
    await db
      .insert(realMatchSyncState)
      .values({
        source: params.source,
        lastAttemptAt: params.lastAttemptAt,
        lastSuccessAt: params.lastSuccessAt ?? undefined,
        lastError: params.lastError,
        quotaInfoJson: params.quotaInfo,
        matchCount: params.matchCount,
        cooldownUntil: params.cooldownUntil,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: realMatchSyncState.source,
        set: {
          lastAttemptAt: params.lastAttemptAt,
          ...(params.lastSuccessAt ? { lastSuccessAt: params.lastSuccessAt } : {}),
          lastError: params.lastError,
          ...(params.quotaInfo !== null ? { quotaInfoJson: params.quotaInfo } : {}),
          matchCount: params.matchCount,
          cooldownUntil: params.cooldownUntil,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn('[realMatches] Failed persisting sync state:', err instanceof Error ? err.message : err);
  }
}

async function persistMatchesForSource(
  source: RealMatchSource,
  entries: Array<{ record: RealMatchRecord; rawPayload: unknown }>
): Promise<void> {
  // Replace in-memory rows for this source (and clear opposite source only when new source brings data)
  memoryMatches = entries;

  if (!isPostgresConfigured()) return;
  try {
    const now = new Date();
    const incomingIds = entries.map((e) => e.record.id);

    for (const { record, rawPayload } of entries) {
      await db
        .insert(realMatches)
        .values({
          id: record.id,
          source: record.source,
          externalId: record.externalId,
          name: record.name,
          seriesName: record.seriesName,
          matchType: record.matchType,
          phase: record.phase,
          statusText: record.statusText,
          venue: record.venue,
          matchDate: record.matchDate,
          dateTimeGmt: record.dateTimeGmt,
          matchStarted: record.matchStarted,
          matchEnded: record.matchEnded,
          teamsJson: record.teams,
          scoresJson: record.scores,
          capabilitiesJson: record.capabilities,
          summaryCommentary: record.summaryCommentary,
          citationsJson: record.citations,
          rawPayloadJson: rawPayload,
          fetchedAt: new Date(record.fetchedAt),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: realMatches.id,
          set: {
            source: record.source,
            externalId: record.externalId,
            name: record.name,
            seriesName: record.seriesName,
            matchType: record.matchType,
            phase: record.phase,
            statusText: record.statusText,
            venue: record.venue,
            matchDate: record.matchDate,
            dateTimeGmt: record.dateTimeGmt,
            matchStarted: record.matchStarted,
            matchEnded: record.matchEnded,
            teamsJson: record.teams,
            scoresJson: record.scores,
            capabilitiesJson: record.capabilities,
            summaryCommentary: record.summaryCommentary,
            citationsJson: record.citations,
            rawPayloadJson: rawPayload,
            fetchedAt: new Date(record.fetchedAt),
            updatedAt: now,
          },
        });
    }

    // Remove outdated fixtures no longer returned by upstream source
    if (incomingIds.length > 0) {
      const existingRows = await db.select({ id: realMatches.id }).from(realMatches);
      const staleIds = existingRows.map((r) => r.id).filter((id) => !incomingIds.includes(id));
      if (staleIds.length > 0) {
        await db.delete(realMatches).where(inArray(realMatches.id, staleIds));
      }
    }
    void source;
  } catch (err) {
    console.warn('[realMatches] Failed persisting real matches:', err instanceof Error ? err.message : err);
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface RawCricApiSeriesItem {
  id?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  matches?: number;
}

interface RawCricApiSeriesInfoResponse {
  status?: string;
  data?: {
    info?: { id?: string; name?: string };
    matchList?: RawCricApiMatch[];
  };
  info?: RawCricApiResponse['info'];
}

async function fetchCricApiPages(
  endpoint: 'currentMatches' | 'matches',
  apiKey: string,
  maxPages: number,
  startPage = 0
): Promise<{ rows: RawCricApiMatch[]; quotaInfo: RealMatchQuotaInfo | null; failedReason: string | null }> {
  const rows: RawCricApiMatch[] = [];
  let quotaInfo: RealMatchQuotaInfo | null = null;
  let failedReason: string | null = null;

  for (let page = startPage; page < startPage + maxPages; page++) {
    const offset = page * 25;
    const res = await fetchJsonWithTimeout(
      `https://api.cricapi.com/v1/${endpoint}?apikey=${encodeURIComponent(apiKey)}&offset=${offset}`
    );
    if (!res.ok) {
      if (page === startPage) failedReason = `CricAPI ${endpoint} HTTP ${res.status}`;
      break;
    }
    const json = (await res.json()) as RawCricApiResponse & { info?: RawCricApiResponse['info'] & { totalRows?: number } };
    if (json.status === 'failure') {
      if (page === 0) {
        failedReason = typeof json.reason === 'string' ? json.reason : `CricAPI ${endpoint} failure`;
      }
      break;
    }
    if (json.info) quotaInfo = parseCricApiQuota(json.info);
    const batch = Array.isArray(json.data) ? (json.data as RawCricApiMatch[]) : [];
    rows.push(...batch);
    const totalRows = typeof json.info?.totalRows === 'number' ? json.info.totalRows : null;
    if (batch.length < 25 || (totalRows !== null && offset + batch.length >= totalRows)) {
      break;
    }
  }
  return { rows, quotaInfo, failedReason };
}

function parseCricApiSeriesDate(raw: string | undefined, refYear: number): number {
  if (!raw) return Number.NaN;
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  // V8's Date.parse defaults yearless strings like "Dec 27" or "Mar 03" to year 2001.
  // Only trust direct parsing when an explicit 4-digit year is present.
  if (/\b\d{4}\b/.test(trimmed)) {
    const direct = Date.parse(trimmed);
    if (!Number.isNaN(direct)) return direct;
  }
  const withYear = Date.parse(`${trimmed} ${refYear} UTC`);
  if (!Number.isNaN(withYear)) return withYear;
  return Number.NaN;
}

function isSeriesInActiveWindow(series: RawCricApiSeriesItem, nowMs: number): boolean {
  const name = (series.name ?? '').toLowerCase();
  if (!series.id || !name) return false;
  // Skip minor/softball/U19/A-team/postponed/domestic filler when allocating senior series_info quota budget
  if (
    /\b(softball|vijay hazare|ranji|syed mushtaq|quadrangular|bhutan|maldives|thailand|uzbekistan|u19|under-19|list a|legends|veterans|masters|ecs|t10|postponed|cancelled)\b|\b(india a|england a|australia a|sri lanka a|south africa a)\b/i.test(
      name
    )
  ) {
    return false;
  }
  const currentYear = new Date(nowMs).getUTCFullYear();
  const startMs = parseCricApiSeriesDate(series.startDate, currentYear);
  const startYear = !Number.isNaN(startMs) ? new Date(startMs).getUTCFullYear() : currentYear;
  let endMs = parseCricApiSeriesDate(series.endDate, startYear);
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs < startMs) {
    endMs = parseCricApiSeriesDate(series.endDate, startYear + 1);
  }
  const pastCutoff = nowMs - 4 * 24 * 60 * 60 * 1000;
  const futureCutoff = nowMs + 180 * 24 * 60 * 60 * 1000;
  if (!Number.isNaN(endMs) && endMs < pastCutoff) return false;
  if (!Number.isNaN(startMs) && startMs > futureCutoff) return false;
  return true;
}

let lastSeriesDebugInfo: Array<{
  id: string;
  name: string;
  startDate?: string;
  endDate?: string;
  matchCount: number;
  note?: string;
}> = [];

export function getLastSeriesDebugInfo() {
  return lastSeriesDebugInfo;
}

async function fetchActiveMajorSeriesMatches(
  apiKey: string,
  forceRefresh: boolean
): Promise<{ rows: RawCricApiMatch[]; quotaInfo: RealMatchQuotaInfo | null; incomplete: boolean }> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedSeriesFixtures.length > 0 && nowMs - lastSeriesFetchMs < CRICAPI_SERIES_CACHE_TTL_MS) {
    return { rows: cachedSeriesFixtures, quotaInfo: null, incomplete: false };
  }

  let latestQuota: RealMatchQuotaInfo | null = null;
  const seriesMap = new Map<string, RawCricApiSeriesItem>();
  const searchTerms = ['tour of India', 'India'];

  for (const term of searchTerms) {
    try {
      const res = await fetchJsonWithTimeout(
        `https://api.cricapi.com/v1/series?apikey=${encodeURIComponent(apiKey)}&search=${encodeURIComponent(term)}&offset=0`,
        8000
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        status?: string;
        data?: RawCricApiSeriesItem[];
        info?: RawCricApiResponse['info'];
      };
      if (json.info) latestQuota = parseCricApiQuota(json.info);
      if (json.status !== 'success' || !Array.isArray(json.data)) continue;
      for (const s of json.data) {
        if (s.id && isSeriesInActiveWindow(s, nowMs) && !seriesMap.has(s.id)) {
          seriesMap.set(s.id, s);
        }
      }
    } catch {
      // Non-fatal: continue with remaining search terms
    }
  }

  // Prefer ISO-dated canonical entries (CricAPI lists some tours twice; yearless stubs often return empty matchList)
  // and nearest start dates first, capped at 8 series_info calls per 45-min window.
  const targetSeries = Array.from(seriesMap.values())
    .sort((a, b) => {
      const aIso = /^\d{4}-\d{2}-\d{2}/.test((a.startDate ?? '').trim()) ? 0 : 1;
      const bIso = /^\d{4}-\d{2}-\d{2}/.test((b.startDate ?? '').trim()) ? 0 : 1;
      if (aIso !== bIso) return aIso - bIso;
      const currentYear = new Date(nowMs).getUTCFullYear();
      const tA = parseCricApiSeriesDate(a.startDate, currentYear);
      const tB = parseCricApiSeriesDate(b.startDate, currentYear);
      return (Number.isNaN(tA) ? Number.MAX_SAFE_INTEGER : tA) - (Number.isNaN(tB) ? Number.MAX_SAFE_INTEGER : tB);
    })
    .slice(0, 8);

  const collected: RawCricApiMatch[] = [];
  const debugItems: typeof lastSeriesDebugInfo = [];
  let incomplete = false;
  for (const s of targetSeries) {
    if (!s.id) continue;
    if (computeQuotaRemaining(latestQuota) === 0) {
      incomplete = true;
      break;
    }
    try {
      const res = await fetchJsonWithTimeout(
        `https://api.cricapi.com/v1/series_info?apikey=${encodeURIComponent(apiKey)}&id=${encodeURIComponent(s.id)}`,
        9000
      );
      if (!res.ok) {
        incomplete = true;
        continue;
      }
      const json = (await res.json()) as RawCricApiSeriesInfoResponse;
      if (json.info) latestQuota = parseCricApiQuota(json.info);
      if (json.status !== 'success') {
        incomplete = true;
        if (computeQuotaRemaining(latestQuota) === 0) break;
        continue;
      }
      const seriesName = json.data?.info?.name ?? s.name ?? null;
      const matchList = Array.isArray(json.data?.matchList) ? json.data.matchList : [];
      debugItems.push({
        id: s.id,
        name: seriesName ?? s.name ?? s.id,
        startDate: s.startDate,
        endDate: s.endDate,
        matchCount: matchList.length,
      });
      for (const m of matchList) {
        collected.push({
          ...m,
          seriesName: m.seriesName ?? seriesName ?? undefined,
        });
      }
    } catch {
      incomplete = true;
      // Non-fatal: continue fetching other active series
    }
  }

  lastSeriesDebugInfo = debugItems;
  if (collected.length > 0 && !incomplete) {
    cachedSeriesFixtures = collected;
    lastSeriesFetchMs = nowMs;
  } else if (collected.length > 0 && cachedSeriesFixtures.length === 0) {
    cachedSeriesFixtures = collected;
    lastSeriesFetchMs = nowMs;
  }
  return {
    rows: collected.length > 0 ? collected : cachedSeriesFixtures,
    quotaInfo: latestQuota,
    incomplete,
  };
}

async function fetchFromCricApi(mode: 'live_only' | 'full'): Promise<{
  entries: Array<{ record: RealMatchRecord; rawPayload: unknown }>;
  quotaInfo: RealMatchQuotaInfo | null;
  partialMerge: boolean;
}> {
  const apiKey = process.env.CRICKET_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('CRICKET_API_KEY is not configured');
  }

  const existingById = new Map(memoryMatches.map((entry) => [entry.record.id, entry]));

  // Fast path: fetch currentMatches?offset=0 (1 hit), and conditionally fetch offset=25 when
  // page 0 is full (25 rows) and either misses a previously live match or contains zero live matches
  // (CricAPI often places active international/BBL/Test matches on page 1 behind completed domestic games).
  if (mode === 'live_only' && memoryMatches.length > 0) {
    const knownLiveIds = new Set(
      memoryMatches.filter((m) => m.record.phase === 'live').map((m) => m.record.id)
    );
    const page0 = await fetchCricApiPages('currentMatches', apiKey, 1, 0);
    if (page0.rows.length === 0) {
      throw new Error(page0.failedReason ?? 'CricAPI returned no current matches.');
    }
    const fetchedAt = new Date().toISOString();
    let freshEntries = mergeAndDeduplicateCricApiMatches(page0.rows, [], fetchedAt);
    let latestQuota = page0.quotaInfo;
    const page0Ids = new Set(freshEntries.map((e) => e.record.id));
    const page0LiveCount = freshEntries.filter((e) => e.record.phase === 'live').length;
    const missingKnownLive = Array.from(knownLiveIds).some((id) => !page0Ids.has(id));
    let scannedAllNeededPages = page0.rows.length < 25;

    if (page0.rows.length >= 25 && (missingKnownLive || page0LiveCount === 0)) {
      const page1 = await fetchCricApiPages('currentMatches', apiKey, 1, 1);
      if (page1.quotaInfo) latestQuota = page1.quotaInfo;
      if (page1.rows.length > 0) {
        freshEntries = mergeAndDeduplicateCricApiMatches([...page0.rows, ...page1.rows], [], fetchedAt);
        scannedAllNeededPages = true;
      } else if (!page1.failedReason) {
        scannedAllNeededPages = true;
      }
    }

    const mergedMap = new Map(existingById);
    for (const incoming of freshEntries) {
      const prev = mergedMap.get(incoming.record.id);
      if (prev) {
        const picked = pickNewerLiveMatchEntry(prev, incoming);
        // Preserve seriesName & venue already hydrated from series_info when currentMatches omits them
        mergedMap.set(incoming.record.id, {
          ...picked,
          record: {
            ...picked.record,
            seriesName: picked.record.seriesName ?? prev.record.seriesName,
            venue: picked.record.venue ?? prev.record.venue,
          },
        });
      } else {
        mergedMap.set(incoming.record.id, incoming);
      }
    }
    const mergedEntries = Array.from(mergedMap.values());
    const finalEntries = scannedAllNeededPages
      ? reconcileStaleLiveMatches(mergedEntries, Date.parse(fetchedAt)).entries
      : mergedEntries;
    return {
      entries: finalEntries,
      quotaInfo: latestQuota,
      partialMerge: true,
    };
  }

  // Full path: 2 pages currentMatches + 2 pages matches + active major bilateral series_info
  const [currentPage, upcomingPage, seriesPage] = await Promise.all([
    fetchCricApiPages('currentMatches', apiKey, 2),
    fetchCricApiPages('matches', apiKey, 2),
    fetchActiveMajorSeriesMatches(apiKey, mode === 'full'),
  ]);

  if (currentPage.rows.length === 0 && upcomingPage.rows.length === 0 && seriesPage.rows.length === 0) {
    throw new Error(currentPage.failedReason ?? upcomingPage.failedReason ?? 'CricAPI returned no matches.');
  }

  const fetchedAt = new Date().toISOString();
  const fetchedAtMs = Date.parse(fetchedAt);
  const rawMerged = mergeAndDeduplicateCricApiMatches(
    currentPage.rows,
    [...upcomingPage.rows, ...seriesPage.rows],
    fetchedAt
  );
  // Protect live scores against stale CDN node rollbacks during full syncs too
  const mergedMap = new Map<string, { record: RealMatchRecord; rawPayload: unknown }>();
  for (const incoming of rawMerged) {
    const prev = existingById.get(incoming.record.id);
    mergedMap.set(incoming.record.id, prev ? pickNewerLiveMatchEntry(prev, incoming) : incoming);
  }

  // Preserve previously cached future-dated upcoming fixtures missing from a full/partial sync
  // so a mid-loop quota cutoff on series_info never silently wipes out upcoming major series.
  for (const [id, prev] of existingById.entries()) {
    if (mergedMap.has(id) || prev.record.phase !== 'upcoming') continue;
    const rawDate = prev.record.dateTimeGmt ?? (prev.record.matchDate ? `${prev.record.matchDate}T23:59:59Z` : null);
    const prevDateMs = rawDate ? Date.parse(rawDate) : Number.NaN;
    if (Number.isFinite(prevDateMs) && prevDateMs > fetchedAtMs) {
      mergedMap.set(id, prev);
    }
  }

  const entries = Array.from(mergedMap.values());
  const quotaInfo = seriesPage.quotaInfo ?? upcomingPage.quotaInfo ?? currentPage.quotaInfo;
  const remaining = computeQuotaRemaining(quotaInfo);
  if (!seriesPage.incomplete && remaining !== 0) {
    lastFullScheduleSyncMs = Date.now();
  }

  return { entries, quotaInfo, partialMerge: seriesPage.incomplete };
}

function extractUrlCitations(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): RealMatchCitation[] {
  const map = new Map<string, RealMatchCitation>();
  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block.type !== 'text') continue;
      for (const ann of block.annotations ?? []) {
        if (ann.type === 'url_citation' && ann.url) {
          const clean = sanitizeUrl(ann.url);
          if (clean && !map.has(clean)) {
            map.set(clean, {
              title: (ann.title?.trim() || new URL(clean).hostname.replace(/^www\./, '')).slice(0, 80),
              url: clean,
            });
          }
        }
      }
    }
  }
  return Array.from(map.values());
}

async function fetchFromWebSearchGrounding(): Promise<{
  entries: Array<{ record: RealMatchRecord; rawPayload: unknown }>;
  citations: RealMatchCitation[];
}> {
  const ai = getGeminiClient();
  if (!ai) {
    throw Object.assign(new Error('GEMINI_API_KEY is not configured for live web search fallback.'), {
      status: 503,
    });
  }
  if (isQuotaCooldownActive()) {
    throw Object.assign(
      new Error('Gemini API quota cooldown active after a recent rate limit. Please try again shortly.'),
      { status: 429 }
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const prompt = [
    `Today's UTC date is ${todayIso}. Search the live web for REAL international and major league cricket matches (Tests, ODIs, T20Is, BBL, SA20, ILT20, IPL, PSL, Women's international cricket, domestic premier leagues) that are:`,
    `1. Currently LIVE or in progress right now on ${todayIso}`,
    `2. UPCOMING in the next 7 days starting from ${todayIso}`,
    `3. RECENTLY COMPLETED in the last 3 days.`,
    `STRICT FACTUAL RULES:`,
    `- Include ONLY real matches confirmed by search results. NEVER invent scores, venues, dates, or teams.`,
    `- If a score is unavailable or a match has not started, return "scores": [].`,
    `- Include up to 18 notable fixtures across live, upcoming, and completed.`,
    `- Return ONLY a valid JSON object matching this exact schema (no prose outside JSON):`,
    `{"matches":[{"name":"Team A vs Team B, Match Label","seriesName":"Series or League name or null","matchType":"t20|odi|test|t10|unknown","phase":"live|upcoming|completed","statusText":"Exact live score summary, result, or start status","venue":"Stadium, City or null","matchDate":"YYYY-MM-DD or null","dateTimeGmt":"ISO 8601 UTC string or null","teams":["Team A","Team B"],"scores":[{"inning":"Team A Inning 1","runs":180,"wickets":4,"overs":20}],"summaryCommentary":"One concise factual sentence about the match state or upcoming fixture preview."}]}`,
  ].join('\n');

  let interaction;
  try {
    interaction = await ai.interactions.create(
      {
        model: MODEL_ID,
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      },
      { retries: { strategy: 'none' }, timeout_ms: 14000 } as never
    );
  } catch (err) {
    const { isQuota, message } = noteUpstreamError(err);
    throw Object.assign(new Error(isQuota ? 'Gemini API daily quota reached (HTTP 429).' : message), {
      status: isQuota ? 429 : 502,
    });
  }

  const rawText = interaction.output_text ?? '';
  const parsed = extractJsonFromGroundedText(rawText);
  if (!parsed) {
    throw new Error('Web search grounding returned an unparseable fixture payload.');
  }

  const citations = extractUrlCitations(interaction as never);
  const fetchedAt = new Date().toISOString();
  const entries = normalizeWebSearchMatches(parsed, citations, fetchedAt);

  return { entries, citations };
}

async function runSync(forceRefresh = false): Promise<{
  reason: RealMatchSyncStatus['refreshReason'];
  source: RealMatchSource | null;
  error: string | null;
}> {
  const attemptAt = new Date();
  const cricConfigured = isCricApiConfigured();
  const geminiConfigured = isGeminiConfigured();

  let primaryError: string | null = null;

  // 1. Primary: SportScore Public API (~10,000 req/24h free, no key required, full scorecards & logos)
  try {
    const { entries } = await fetchSportScoreFixtures(forceRefresh && cachedSportScoreTeamRows.length === 0);
    if (entries.length > 0) {
      // Never let a slightly stale /api/v1/fixtures/ response regress fresher scores
      // already synced from /api/v1/match/ for the same live match.
      const prevById = new Map(memoryMatches.map((m) => [m.record.id, m.record]));
      const reconciledEntries = entries.map((entry) => {
        const prev = prevById.get(entry.record.id);
        if (!prev || prev.phase !== 'live' || entry.record.phase !== 'live') return entry;
        const fresherScores = pickFresherRealScores(entry.record.scores, prev.scores);
        if (fresherScores === entry.record.scores) return entry;
        return {
          ...entry,
          record: {
            ...entry.record,
            scores: fresherScores,
          },
        };
      });
      await persistMatchesForSource('sportscore', reconciledEntries);
      await persistSyncState({
        source: 'sportscore',
        lastAttemptAt: attemptAt,
        lastSuccessAt: attemptAt,
        lastError: null,
        quotaInfo: null, // Preserve any stored CricAPI quota state
        matchCount: entries.length,
        cooldownUntil: new Date(Date.now() + MANUAL_REFRESH_COOLDOWN_MS),
      });
      return { reason: 'fresh', source: 'sportscore', error: null };
    }
    primaryError = 'SportScore returned zero cricket fixtures.';
  } catch (err) {
    primaryError = err instanceof Error ? err.message : String(err);
    console.warn('[realMatches] SportScore sync failed, trying fallback:', primaryError);
  }

  // 2. Fallback: CricAPI / CricketData.org when configured (strictly quota-guarded)
  if (cricConfigured) {
    const cricExhaustedToday = isQuotaExhaustedSameUtcDay(
      memorySync.quotaInfo,
      memorySync.lastAttemptAt,
      Date.now()
    );
    if (cricExhaustedToday) {
      const msg = `${primaryError ? `${primaryError} | ` : ''}CricAPI fallback skipped (daily quota exhausted today).`;
      await persistSyncState({
        source: memorySync.source ?? 'cricapi',
        lastAttemptAt: attemptAt,
        lastSuccessAt: null,
        lastError: msg,
        quotaInfo: null,
        matchCount: memoryMatches.length,
        cooldownUntil: new Date(Date.now() + 60 * 1000),
      });
      return {
        reason: memoryMatches.length > 0 ? 'stale_cache_error' : 'upstream_quota_exceeded',
        source: memorySync.source,
        error: msg,
      };
    }

    try {
      const scheduleAgeMs = Date.now() - lastFullScheduleSyncMs;
      // Keep manual Refresh strictly live_only (1-2 hits) when a CricAPI catalog is already loaded
      // so clicking Refresh never burns ~12 schedule hits and exhausts the free-tier daily quota.
      const needFullSchedule =
        memoryMatches.length === 0 ||
        memorySync.source !== 'cricapi' ||
        scheduleAgeMs >= FULL_SCHEDULE_TTL_MS;
      void forceRefresh;
      const { entries, quotaInfo } = await fetchFromCricApi(needFullSchedule ? 'full' : 'live_only');
      if (entries.length > 0) {
        await persistMatchesForSource('cricapi', entries);
        await persistSyncState({
          source: 'cricapi',
          lastAttemptAt: attemptAt,
          lastSuccessAt: attemptAt,
          lastError: primaryError,
          quotaInfo,
          matchCount: entries.length,
          cooldownUntil: new Date(Date.now() + MANUAL_REFRESH_COOLDOWN_MS),
        });
        return { reason: 'fallback_used', source: 'cricapi', error: primaryError };
      }
      primaryError = `${primaryError ? `${primaryError} | ` : ''}CricAPI returned zero active/upcoming matches.`;
    } catch (err) {
      const cricErr = err instanceof Error ? err.message : String(err);
      primaryError = `${primaryError ? `${primaryError} | ` : ''}CricAPI: ${cricErr}`;
      console.warn('[realMatches] CricAPI fallback sync failed (preserving cached matches):', cricErr);
    }

    const isQuotaErr = Boolean(primaryError && /quota|limit|429|hits/i.test(primaryError));
    await persistSyncState({
      source: memorySync.source ?? 'cricapi',
      lastAttemptAt: attemptAt,
      lastSuccessAt: null,
      lastError: primaryError,
      quotaInfo: null,
      matchCount: memoryMatches.length,
      cooldownUntil: new Date(Date.now() + (isQuotaErr ? 60 * 1000 : MANUAL_REFRESH_COOLDOWN_MS)),
    });
    return {
      reason: isQuotaErr ? 'upstream_quota_exceeded' : 'stale_cache_error',
      source: memorySync.source,
      error: primaryError,
    };
  }

  // 2. Fallback: Gemini Google Search Grounding (used only when CricAPI is not configured)
  if (geminiConfigured) {
    try {
      const { entries } = await fetchFromWebSearchGrounding();
      if (entries.length > 0) {
        await persistMatchesForSource('web_search', entries);
        await persistSyncState({
          source: 'web_search',
          lastAttemptAt: attemptAt,
          lastSuccessAt: attemptAt,
          lastError: primaryError,
          quotaInfo: null,
          matchCount: entries.length,
          cooldownUntil: new Date(Date.now() + MANUAL_REFRESH_COOLDOWN_MS),
        });
        return {
          reason: cricConfigured ? 'fallback_used' : 'fresh',
          source: 'web_search',
          error: primaryError,
        };
      }
      const emptyErr = 'Live web search returned zero verified fixtures right now.';
      await persistSyncState({
        source: 'web_search',
        lastAttemptAt: attemptAt,
        lastSuccessAt: null,
        lastError: emptyErr,
        quotaInfo: null,
        matchCount: memoryMatches.length,
        cooldownUntil: new Date(Date.now() + MANUAL_REFRESH_COOLDOWN_MS),
      });
      return { reason: 'stale_cache_error', source: memorySync.source, error: emptyErr };
    } catch (err) {
      const e = err as { status?: number; message?: string };
      const msg = e?.message ?? String(err);
      const isQuota = e?.status === 429 || /quota|429|RESOURCE_EXHAUSTED/i.test(msg);
      const combined = primaryError ? `${primaryError} | Web search: ${msg}` : msg;
      await persistSyncState({
        source: cricConfigured ? 'cricapi' : 'web_search',
        lastAttemptAt: attemptAt,
        lastSuccessAt: null,
        lastError: combined,
        quotaInfo: null,
        matchCount: memoryMatches.length,
        cooldownUntil: new Date(Date.now() + (isQuota ? 60 * 1000 : MANUAL_REFRESH_COOLDOWN_MS)),
      });
      return {
        reason: isQuota ? 'upstream_quota_exceeded' : 'stale_cache_error',
        source: memorySync.source,
        error: combined,
      };
    }
  }

  // Only CricAPI configured and it failed
  await persistSyncState({
    source: 'cricapi',
    lastAttemptAt: attemptAt,
    lastSuccessAt: null,
    lastError: primaryError,
    quotaInfo: null,
    matchCount: memoryMatches.length,
    cooldownUntil: new Date(Date.now() + MANUAL_REFRESH_COOLDOWN_MS),
  });
  return {
    reason: 'stale_cache_error',
    source: memorySync.source,
    error: primaryError,
  };
}

function buildStatusMessage(sync: RealMatchSyncStatus, totalCount: number): string {
  if (sync.refreshReason === 'unconfigured') {
    return 'Configure CRICKET_API_KEY on the server to fetch live and upcoming real-world cricket matches.';
  }
  if (sync.refreshReason === 'upstream_quota_exceeded') {
    const q = sync.quotaInfo;
    const quotaDetail =
      q && q.hitsLimit !== null && q.hitsToday !== null
        ? ` (${q.hitsToday}/${q.hitsLimit})`
        : '';
    return totalCount > 0
      ? `CricAPI daily quota reached${quotaDetail}. Live scores will resume after the daily reset (UTC).`
      : `CricAPI daily quota reached${quotaDetail}. Try again after the daily reset (UTC).`;
  }
  if (sync.autoSyncStatus === 'paused_quota') {
    const remaining = computeQuotaRemaining(sync.quotaInfo);
    return `Auto-sync paused to protect CricAPI free-tier quota${remaining !== null ? ` (${remaining} hits left today)` : ''}. Cached matches remain available and manual Refresh still works.`;
  }
  if (sync.refreshReason === 'stale_cache_error') {
    return totalCount > 0
      ? `Showing last synced real matches (${sync.lastError ?? 'upstream unavailable'}).`
      : sync.lastError ?? 'Unable to fetch real cricket matches right now.';
  }
  if (sync.refreshReason === 'fallback_used') {
    if (sync.source === 'cricapi') {
      return `Showing ${totalCount} verified fixtures from CricAPI fallback.`;
    }
    return `Live web search fallback active (${totalCount} grounded fixtures).`;
  }
  if (sync.source === 'sportscore') {
    return `${totalCount} live and scheduled fixtures synced from SportScore.`;
  }
  if (sync.source === 'cricapi') {
    return `${totalCount} verified fixtures synced from CricAPI.`;
  }
  if (sync.source === 'web_search') {
    return `${totalCount} grounded real-world fixtures from live web search.`;
  }
  return totalCount > 0 ? `${totalCount} real fixtures cached.` : 'No real-world matches cached yet.';
}

function buildResponseFromMemory(opts?: {
  phase?: string;
  format?: string;
  q?: string;
  refreshReason?: RealMatchSyncStatus['refreshReason'];
  errorDetail?: string | null;
  revision?: number;
}): RealMatchesApiResponse {
  const cricApiConfigured = isCricApiConfigured();
  const geminiConfigured = isGeminiConfigured();
  const now = Date.now();
  const lastSuccessMs = memorySync.lastSuccessAt ? Date.parse(memorySync.lastSuccessAt) : 0;
  const allRecords = memoryMatches.map((m) => m.record).filter(isMajorCricketFixture);
  const counts = computeRealMatchCounts(allRecords);
  const evalState = evaluateAutoSyncState({
    viewerCount: currentViewerCount,
    liveCount: counts.live,
    cricApiConfigured,
    primaryProvider: 'sportscore',
    quotaInfo: memorySync.quotaInfo,
    lastSuccessMs,
    nowMs: now,
  });

  const refreshReason = opts?.refreshReason ?? 'cache_hit';
  const errorDetail = opts?.errorDetail !== undefined ? opts.errorDetail : memorySync.lastError;
  const effectiveTtlMs =
    evalState.intervalMs ??
    (counts.live > 0 ? SPORTSCORE_LIVE_SYNC_INTERVAL_MS : SPORTSCORE_IDLE_SYNC_INTERVAL_MS);
  const stale =
    refreshReason === 'stale_cache_error' ||
    refreshReason === 'upstream_quota_exceeded' ||
    (memoryMatches.length > 0 && refreshReason !== 'fresh' && now - lastSuccessMs > effectiveTtlMs * 4);

  const sync: RealMatchSyncStatus = {
    source: memorySync.source,
    sportScoreAvailable: true,
    cricApiConfigured,
    geminiConfigured,
    lastAttemptAt: memorySync.lastAttemptAt,
    lastSuccessAt: memorySync.lastSuccessAt,
    lastError: errorDetail,
    quotaInfo: memorySync.quotaInfo,
    matchCount: allRecords.length,
    refreshReason,
    stale,
    cooldownUntil: memorySync.cooldownUntil ?? (cricApiConfigured ? null : getQuotaCooldownUntil()),
    autoSyncStatus: evalState.status,
    syncIntervalMs: evalState.intervalMs,
    viewerCount: currentViewerCount,
    revision: opts?.revision ?? (currentRevision || Date.now()),
  };

  const filtered = filterAndSortRealMatches(allRecords, {
    phase: opts?.phase,
    format: opts?.format,
    q: opts?.q,
  });

  return {
    matches: filtered,
    counts,
    sync,
    message: buildStatusMessage(sync, allRecords.length),
  };
}

function buildSocketPayload(
  trigger: RealMatchesSocketPayload['trigger'],
  opts?: { refreshReason?: RealMatchSyncStatus['refreshReason']; errorDetail?: string | null; bumpRevision?: boolean }
): RealMatchesSocketPayload {
  const revision = opts?.bumpRevision ? nextRevision() : currentRevision || nextRevision();
  const base = buildResponseFromMemory({
    phase: 'all',
    refreshReason: opts?.refreshReason,
    errorDetail: opts?.errorDetail,
    revision,
  });
  return {
    ...base,
    revision,
    trigger,
    emittedAt: new Date().toISOString(),
  };
}

function broadcastRealMatchesUpdate(
  trigger: RealMatchesSocketPayload['trigger'],
  opts?: { refreshReason?: RealMatchSyncStatus['refreshReason']; errorDetail?: string | null; bumpRevision?: boolean }
): RealMatchesSocketPayload {
  const payload = buildSocketPayload(trigger, opts);
  if (onUpdateBroadcast && currentViewerCount > 0) {
    try {
      onUpdateBroadcast(payload);
    } catch (err) {
      console.warn('[realMatches] Broadcast error:', err instanceof Error ? err.message : err);
    }
  }
  return payload;
}

function clearAutoSyncTimer(): void {
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
}

function scheduleNextAutoSync(): void {
  clearAutoSyncTimer();
  if (schedulerStopped) return;

  const lastSuccessMs = memorySync.lastSuccessAt ? Date.parse(memorySync.lastSuccessAt) : 0;
  const evalState = evaluateAutoSyncState({
    viewerCount: currentViewerCount,
    liveCount: getLiveMatchCount(),
    cricApiConfigured: isCricApiConfigured(),
    primaryProvider: 'sportscore',
    quotaInfo: memorySync.quotaInfo,
    lastSuccessMs,
    nowMs: Date.now(),
  });

  if (evalState.nextCheckDelayMs === null) {
    return;
  }

  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    void runScheduledAutoSyncTick();
  }, evalState.nextCheckDelayMs);
  autoSyncTimer.unref?.();
}

async function runScheduledAutoSyncTick(): Promise<void> {
  if (schedulerStopped) return;
  await ensureLoadedFromDb();

  const lastSuccessMs = memorySync.lastSuccessAt ? Date.parse(memorySync.lastSuccessAt) : 0;
  const evalState = evaluateAutoSyncState({
    viewerCount: currentViewerCount,
    liveCount: getLiveMatchCount(),
    cricApiConfigured: isCricApiConfigured(),
    primaryProvider: 'sportscore',
    quotaInfo: memorySync.quotaInfo,
    lastSuccessMs,
    nowMs: Date.now(),
  });

  if (evalState.status === 'paused_quota') {
    broadcastRealMatchesUpdate('status', { bumpRevision: true });
    return;
  }
  if (evalState.status === 'paused_no_viewers' || evalState.status === 'unconfigured') {
    return;
  }
  if (!evalState.shouldSyncNow) {
    scheduleNextAutoSync();
    return;
  }

  try {
    if (!inflightSync) {
      inflightSync = runSync(false).finally(() => {
        inflightSync = null;
      });
    }
    const res = await inflightSync;
    broadcastRealMatchesUpdate('scheduled', {
      refreshReason: res.reason,
      errorDetail: res.error,
      bumpRevision: true,
    });
  } catch (err) {
    console.warn('[realMatches] Scheduled auto-sync error:', err instanceof Error ? err.message : err);
  } finally {
    scheduleNextAutoSync();
  }
}

export function setRealMatchesBroadcaster(cb: (payload: RealMatchesSocketPayload) => void): void {
  onUpdateBroadcast = cb;
}

export function setRealMatchesViewerCount(count: number): void {
  const normalized = Math.max(0, Math.floor(count));
  if (normalized === currentViewerCount) return;
  const prevCount = currentViewerCount;
  currentViewerCount = normalized;
  if (normalized === 0) {
    clearAutoSyncTimer();
    return;
  }
  if (prevCount === 0 && normalized > 0) {
    void ensureLoadedFromDb().finally(() => {
      scheduleNextAutoSync();
    });
  } else {
    scheduleNextAutoSync();
  }
}

export function stopRealMatchesScheduler(): void {
  schedulerStopped = true;
  clearAutoSyncTimer();
}

export async function getRealMatchesSnapshot(
  trigger: RealMatchesSocketPayload['trigger'] = 'snapshot'
): Promise<RealMatchesSocketPayload> {
  await ensureLoadedFromDb();
  return buildSocketPayload(trigger, { bumpRevision: false });
}

export async function getRealMatches(opts?: {
  phase?: string;
  format?: string;
  q?: string;
  forceRefresh?: boolean;
}): Promise<RealMatchesApiResponse> {
  await ensureLoadedFromDb();

  const cricApiConfigured = isCricApiConfigured();
  const now = Date.now();
  const lastSuccessMs = memorySync.lastSuccessAt ? Date.parse(memorySync.lastSuccessAt) : 0;
  const cooldownMs = memorySync.cooldownUntil ? Date.parse(memorySync.cooldownUntil) : 0;
  const currentLiveCount = getLiveMatchCount();
  const ttlMs =
    currentLiveCount > 0 ? SPORTSCORE_LIVE_SYNC_INTERVAL_MS : SPORTSCORE_IDLE_SYNC_INTERVAL_MS;
  const cacheEmpty = memoryMatches.length === 0 || memorySync.source !== 'sportscore';
  const cacheExpired = cacheEmpty || now - lastSuccessMs >= ttlMs;
  const inCooldown = now < cooldownMs;

  let refreshReason: RealMatchSyncStatus['refreshReason'] = 'cache_hit';
  let errorDetail = memorySync.lastError;
  let didRunUpstream = false;

  if (opts?.forceRefresh) {
    if (inCooldown && memoryMatches.length > 0) {
      refreshReason = 'cached_cooldown';
    } else {
      if (!inflightSync) {
        inflightSync = runSync(true).finally(() => {
          inflightSync = null;
        });
      }
      const res = await inflightSync;
      refreshReason = res.reason;
      errorDetail = res.error;
      didRunUpstream = true;
    }
  } else if ((cacheEmpty || cacheExpired) && !inCooldown) {
    if (!inflightSync) {
      inflightSync = runSync(false).finally(() => {
        inflightSync = null;
      });
    }
    const res = await inflightSync;
    refreshReason = res.reason;
    errorDetail = res.error;
    didRunUpstream = true;
  } else if (memoryMatches.length === 0 && memorySync.lastError) {
    const isQuotaErr =
      (!cricApiConfigured && isQuotaCooldownActive()) ||
      /quota|limit|429|RESOURCE_EXHAUSTED/i.test(memorySync.lastError);
    refreshReason = isQuotaErr ? 'upstream_quota_exceeded' : 'stale_cache_error';
  }
  void LIVE_SYNC_INTERVAL_MS;
  void shouldPauseAutoSyncForQuota;
  void WEB_SEARCH_CACHE_TTL_MS;

  if (didRunUpstream) {
    const payload = broadcastRealMatchesUpdate(opts?.forceRefresh ? 'manual' : 'scheduled', {
      refreshReason,
      errorDetail,
      bumpRevision: true,
    });
    scheduleNextAutoSync();
    const filtered = filterAndSortRealMatches(payload.matches, {
      phase: opts?.phase,
      format: opts?.format,
      q: opts?.q,
    });
    return {
      matches: filtered,
      counts: payload.counts,
      sync: payload.sync,
      message: payload.message,
    };
  }

  return buildResponseFromMemory({
    phase: opts?.phase,
    format: opts?.format,
    q: opts?.q,
    refreshReason,
    errorDetail,
  });
}

export async function getRealMatchById(matchId: string): Promise<RealMatchRecord | null> {
  await ensureLoadedFromDb();
  const hit = memoryMatches.find((m) => m.record.id === matchId);
  if (hit) return hit.record;
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db.select().from(realMatches).where(eq(realMatches.id, matchId)).limit(1);
    return rows[0] ? mapDbRowToEntry(rows[0]).record : null;
  } catch {
    return null;
  }
}

export async function getRealMatchDetail(matchId: string): Promise<RealMatchDetailResponse> {
  await ensureLoadedFromDb();
  let entry = memoryMatches.find((m) => m.record.id === matchId) ?? null;
  if (!entry && isPostgresConfigured()) {
    try {
      const rows = await db.select().from(realMatches).where(eq(realMatches.id, matchId)).limit(1);
      if (rows[0]) entry = mapDbRowToEntry(rows[0]);
    } catch {
      entry = null;
    }
  }
  if (!entry) {
    throw Object.assign(new Error(`Real match '${matchId}' not found.`), { status: 404 });
  }

  const nowMs = Date.now();
  const cached = sportScoreDetailCache.get(matchId);
  const cacheTtlMs =
    entry.record.phase === 'completed'
      ? SPORTSCORE_COMPLETED_DETAIL_CACHE_TTL_MS
      : SPORTSCORE_DETAIL_CACHE_TTL_MS;
  if (cached && nowMs - cached.cachedAtMs < cacheTtlMs) {
    return { ...cached.detail, cached: true };
  }

  if (entry.record.source !== 'sportscore') {
    return {
      matchId,
      source: entry.record.source,
      available: false,
      statusText: entry.record.statusText,
      resultText: null,
      phase: entry.record.phase,
      scores: entry.record.scores,
      toss: null,
      lineups: null,
      scorecard: [],
      fetchedAt: entry.record.fetchedAt,
      cached: false,
      unavailableReason: 'Live batting and bowling scorecards are provided via SportScore.',
    };
  }

  const slug = getSportScoreQuerySlug(entry.rawPayload, entry.record.externalId);
  if (!slug) {
    return {
      matchId,
      source: 'sportscore',
      available: false,
      statusText: entry.record.statusText,
      resultText: null,
      phase: entry.record.phase,
      scores: entry.record.scores,
      toss: null,
      lineups: null,
      scorecard: [],
      fetchedAt: new Date().toISOString(),
      cached: false,
      unavailableReason: 'SportScore match identifier missing for scorecard lookup.',
    };
  }

  const existingInflight = inflightDetailRequests.get(matchId);
  if (existingInflight) {
    return existingInflight;
  }

  const currentEntry = entry;
  const request = (async (): Promise<RealMatchDetailResponse> => {
    try {
      const raw = await fetchSportScoreJson<RawSportScoreDetailResponse>(
        `/api/v1/match/?sport=cricket&slug=${encodeURIComponent(slug)}`,
        8500
      );
      const fetchedIso = new Date().toISOString();
      const detail = normalizeSportScoreDetail(raw, matchId, fetchedIso, currentEntry.record.matchType);
      sportScoreDetailCache.set(matchId, { detail, cachedAtMs: Date.now() });

      // Sync fresher scores/status/phase back into memoryMatches & broadcast immediately
      // so hub cards and drawer Scores always match the Scorecard with zero extra API calls.
      const idx = memoryMatches.findIndex((m) => m.record.id === matchId);
      if (idx !== -1) {
        const applied = applyDetailSnapshotToRecord(memoryMatches[idx].record, detail);
        if (applied.changed) {
          memoryMatches[idx] = { ...memoryMatches[idx], record: applied.record };
          broadcastRealMatchesUpdate('scheduled', {
            refreshReason: 'cache_hit',
            bumpRevision: true,
          });
        }
      }
      return detail;
    } catch (err) {
      if (cached) {
        return { ...cached.detail, cached: true };
      }
      const msg = err instanceof Error ? err.message : String(err);
      return {
        matchId,
        source: 'sportscore',
        available: false,
        statusText: currentEntry.record.statusText,
        resultText: null,
        phase: currentEntry.record.phase,
        scores: currentEntry.record.scores,
        toss: null,
        lineups: null,
        scorecard: [],
        fetchedAt: new Date().toISOString(),
        cached: false,
        unavailableReason: `Scorecard temporarily unavailable (${msg}).`,
      };
    } finally {
      inflightDetailRequests.delete(matchId);
    }
  })();

  inflightDetailRequests.set(matchId, request);
  return request;
}

// Per-match cache + in-flight coalescing for manual Google Search grounded Playing XI lookups
const groundedLineupCache = new Map<string, RealMatchGroundedLineupResponse>();
const inflightLineupRequests = new Map<string, Promise<RealMatchGroundedLineupResponse>>();

export function getCachedRealMatchGroundedLineup(
  matchId: string
): RealMatchGroundedLineupResponse | null {
  const hit = groundedLineupCache.get(matchId);
  return hit ? { ...hit, cached: true } : null;
}

export async function fetchRealMatchGroundedLineup(
  matchId: string,
  opts?: { forceRefresh?: boolean }
): Promise<RealMatchGroundedLineupResponse> {
  const match = await getRealMatchById(matchId);
  if (!match) {
    throw Object.assign(new Error(`Real match '${matchId}' not found.`), { status: 404 });
  }

  if (!opts?.forceRefresh) {
    const cached = groundedLineupCache.get(matchId);
    if (cached && cached.status === 'verified') {
      return { ...cached, cached: true };
    }
  }

  const existing = inflightLineupRequests.get(matchId);
  if (existing) return existing;

  const homeTeamName = match.teams[0]?.name ?? null;
  const awayTeamName = match.teams[1]?.name ?? null;

  const task = (async (): Promise<RealMatchGroundedLineupResponse> => {
    const nowIso = new Date().toISOString();
    const ai = getGeminiClient();
    if (!ai) {
      return {
        matchId,
        status: 'unavailable',
        toss: null,
        homeTeamName,
        awayTeamName,
        home: [],
        away: [],
        sources: [],
        fetchedAt: nowIso,
        cached: false,
        note: 'Google Search lineup lookup requires GEMINI_API_KEY on the server.',
      };
    }

    if (isQuotaCooldownActive()) {
      return {
        matchId,
        status: 'quota_limited',
        toss: null,
        homeTeamName,
        awayTeamName,
        home: [],
        away: [],
        sources: [],
        fetchedAt: nowIso,
        cached: false,
        note: 'API rate limit cooldown is active (HTTP 429). Please retry in a few minutes.',
      };
    }

    const matchDateHint = match.matchDate ?? match.dateTimeGmt?.slice(0, 10) ?? 'today';
    const prompt = [
      `Use Google Search to find the OFFICIAL announced Playing XI and toss result for this cricket match:`,
      `Match: ${match.name}`,
      `Teams: ${homeTeamName ?? 'Home'} vs ${awayTeamName ?? 'Away'}`,
      `Series: ${match.seriesName ?? 'N/A'}`,
      `Format: ${match.matchType.toUpperCase()}`,
      `Date: ${matchDateHint}`,
      `Current Status: ${match.statusText}`,
      ``,
      `STRICT RULES:`,
      `1. Return ONLY verified, officially announced Playing XI lineups (after toss). NEVER return predicted XIs, probable XIs, or guessed players.`,
      `2. If the official Playing XI is NOT clearly confirmed by reliable live cricket sources (e.g. ESPNcricinfo, Cricbuzz, ICC, official boards), set "confirmed": false and return empty arrays for "home" and "away".`,
      `3. Respond ONLY with a single raw JSON object (no markdown commentary) with this exact schema:`,
      `{"confirmed": boolean, "toss": string|null, "homeTeamName": string|null, "awayTeamName": string|null, "home": [{"name": string, "role": string|null, "isCaptain": boolean, "isKeeper": boolean}], "away": [{"name": string, "role": string|null, "isCaptain": boolean, "isKeeper": boolean}], "note": string|null}`,
    ].join('\n');

    try {
      const interaction = await ai.interactions.create(
        {
          model: MODEL_ID,
          input: prompt,
          tools: [{ type: 'google_search' }],
          store: false,
        },
        { retries: { strategy: 'none' }, timeout_ms: 20000 } as never
      );

      const sources = extractUrlCitations(interaction as never);
      const result = parseGroundedLineupOutput(interaction.output_text, {
        matchId,
        homeTeamName,
        awayTeamName,
        sources,
        fetchedAt: new Date().toISOString(),
      });

      if (result.status === 'verified' || result.status === 'unconfirmed') {
        groundedLineupCache.set(matchId, result);
      }
      return result;
    } catch (err) {
      const { isQuota, message } = noteUpstreamError(err);
      return {
        matchId,
        status: isQuota ? 'quota_limited' : 'error',
        toss: null,
        homeTeamName,
        awayTeamName,
        home: [],
        away: [],
        sources: [],
        fetchedAt: new Date().toISOString(),
        cached: false,
        note: isQuota
          ? 'API rate limit reached (HTTP 429). Please wait a few minutes before retrying.'
          : `Could not complete Google Search lineup lookup (${message}).`,
      };
    } finally {
      inflightLineupRequests.delete(matchId);
    }
  })();

  inflightLineupRequests.set(matchId, task);
  return task;
}

export async function getRealMatchParityAudit(): Promise<RealMatchParityReport> {
  await ensureLoadedFromDb();
  return verifyRealMatchParity(memoryMatches);
}

// Legacy compatibility alias
export async function fetchRealMatches(): Promise<RealMatchesApiResponse> {
  return getRealMatches();
}
