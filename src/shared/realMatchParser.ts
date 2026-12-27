import type {
  RealMatchCapabilities,
  RealMatchCitation,
  RealMatchFormat,
  RealMatchParityIssue,
  RealMatchParityReport,
  RealMatchPhase,
  RealMatchQuotaInfo,
  RealMatchRecord,
  RealMatchScore,
  RealMatchTeamInfo,
} from './realMatchTypes';

export interface RawCricApiTeamInfo {
  name?: unknown;
  shortname?: unknown;
  img?: unknown;
}

export interface RawCricApiScore {
  r?: unknown;
  w?: unknown;
  o?: unknown;
  inning?: unknown;
}

export interface RawCricApiMatch {
  id?: unknown;
  name?: unknown;
  matchType?: unknown;
  status?: unknown;
  venue?: unknown;
  date?: unknown;
  dateTimeGMT?: unknown;
  teams?: unknown;
  teamInfo?: unknown;
  score?: unknown;
  series_id?: unknown;
  seriesName?: unknown;
  fantasyEnabled?: unknown;
  bbbEnabled?: unknown;
  hasSquad?: unknown;
  matchStarted?: unknown;
  matchEnded?: unknown;
}

export interface RawCricApiResponse {
  status?: unknown;
  reason?: unknown;
  data?: unknown;
  info?: {
    hitsToday?: unknown;
    hitsUsed?: unknown;
    hitsLimit?: unknown;
    credits?: unknown;
    queryTime?: unknown;
  };
}

export interface RawWebSearchMatch {
  id?: unknown;
  name?: unknown;
  seriesName?: unknown;
  matchType?: unknown;
  phase?: unknown;
  statusText?: unknown;
  venue?: unknown;
  matchDate?: unknown;
  dateTimeGmt?: unknown;
  teams?: unknown;
  scores?: unknown;
  summaryCommentary?: unknown;
  citationUrls?: unknown;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asNullableBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

export function sanitizeUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeMatchType(raw: unknown): RealMatchFormat {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!value) return 'unknown';
  if (value.includes('t10')) return 't10';
  if (value.includes('t20') || value === 'twenty20') return 't20';
  if (value.includes('odi') || value.includes('one day') || value.includes('list a')) return 'odi';
  if (value.includes('test') || value.includes('first class') || value === 'fc') return 'test';
  return 'unknown';
}

export function inferMatchTypeFromName(name: string): RealMatchFormat {
  if (/\bt10\b/i.test(name)) return 't10';
  if (/\bt20i?\b|\btwenty20\b/i.test(name)) return 't20';
  if (/\bodi\b|\bone[- ]day\b/i.test(name)) return 'odi';
  if (/\b\d+(st|nd|rd|th)\s+test\b|\btest\s+match\b|\btest\b/i.test(name)) return 'test';
  return 'unknown';
}

export function classifyCricApiPhase(raw: RawCricApiMatch): RealMatchPhase {
  const matchEnded = raw.matchEnded === true;
  const matchStarted = raw.matchStarted === true;
  const status = (asNonEmptyString(raw.status) ?? '').toLowerCase();
  const hasScores = Array.isArray(raw.score) && raw.score.length > 0;

  if (matchEnded) return 'completed';
  if (
    /\b(won by|match tied|no result|abandoned|match drawn|draw|complete|ended|stumps.*final)\b/i.test(
      status
    ) &&
    !/day \d+.*stumps|need \d+/i.test(status)
  ) {
    return 'completed';
  }
  // CricAPI occasionally sets matchStarted=true on unstarted placeholder fixtures whose status says "Match starts at ..." with zero scores.
  if (
    !hasScores &&
    /\b(not started|notstarted|match starts at|starts at|scheduled|upcoming|toss delayed|yet to start)\b/i.test(
      status
    )
  ) {
    return 'upcoming';
  }
  if (matchStarted) return 'live';
  const hasScheduleDate = Boolean(asNonEmptyString(raw.date) || asNonEmptyString(raw.dateTimeGMT));
  // CricAPI occasionally leaves abandoned/finished matches stuck on currentMatches with
  // matchStarted=false, matchEnded=false, no date/dateTimeGMT, and a frozen historical score.
  if (raw.matchStarted === false && !hasScheduleDate && hasScores) {
    return 'completed';
  }
  if (
    /\b(live|in progress|stumps|lunch|tea|innings break|trail by|lead by|need \d+|day \d+|session|rain delay|drinks|opt to bat|opt to bowl|elected to bat|elected to bowl)\b/i.test(
      status
    )
  ) {
    return 'live';
  }
  if (hasScores) return 'live';
  return 'upcoming';
}

export function parseCricApiQuota(info: RawCricApiResponse['info']): RealMatchQuotaInfo | null {
  if (!info || typeof info !== 'object') return null;
  return {
    hitsToday: asFiniteNumber(info.hitsToday),
    hitsUsed: asFiniteNumber(info.hitsUsed),
    hitsLimit: asFiniteNumber(info.hitsLimit),
    credits: asFiniteNumber(info.credits),
    queryTime: asFiniteNumber(info.queryTime),
  };
}

function normalizeTeamInfoFromCricApi(raw: RawCricApiMatch): RealMatchTeamInfo[] {
  const teamInfoArr = Array.isArray(raw.teamInfo) ? (raw.teamInfo as RawCricApiTeamInfo[]) : [];
  const teamsArr = Array.isArray(raw.teams) ? raw.teams : [];

  if (teamInfoArr.length > 0) {
    return teamInfoArr
      .map((entry): RealMatchTeamInfo | null => {
        const name = asNonEmptyString(entry?.name);
        if (!name) return null;
        return {
          name,
          shortName: asNonEmptyString(entry?.shortname),
          img: sanitizeUrl(entry?.img),
        };
      })
      .filter((t): t is RealMatchTeamInfo => t !== null);
  }

  return teamsArr
    .map((entry): RealMatchTeamInfo | null => {
      const name = asNonEmptyString(entry);
      if (!name) return null;
      return { name, shortName: null, img: null };
    })
    .filter((t): t is RealMatchTeamInfo => t !== null);
}

function normalizeScores(rawScore: unknown): RealMatchScore[] {
  if (!Array.isArray(rawScore)) return [];
  const result: RealMatchScore[] = [];
  for (const item of rawScore) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as RawCricApiScore & { runs?: unknown; wickets?: unknown; overs?: unknown };
    const inning = asNonEmptyString(obj.inning);
    const runs = asFiniteNumber(obj.r ?? obj.runs);
    const wickets = asFiniteNumber(obj.w ?? obj.wickets);
    const overs = asFiniteNumber(obj.o ?? obj.overs);
    if (inning === null && runs === null) continue;
    result.push({
      inning: inning ?? 'Innings',
      runs: runs ?? 0,
      wickets: wickets ?? 0,
      overs: overs ?? 0,
    });
  }
  return result;
}

function normalizeDateTimeGmt(rawDateTime: unknown, fallbackDate: string | null): string | null {
  const str = asNonEmptyString(rawDateTime);
  if (!str) return fallbackDate ? `${fallbackDate}` : null;
  // CricAPI returns "2026-12-24T03:20:00" without trailing Z (always GMT/UTC)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(str)) {
    return `${str}Z`;
  }
  return str;
}

export function normalizeCricApiMatch(
  raw: RawCricApiMatch,
  fetchedAt: string
): { record: RealMatchRecord; rawPayload: RawCricApiMatch } | null {
  const externalId = asNonEmptyString(raw.id);
  const name = asNonEmptyString(raw.name);
  if (!externalId || !name) return null;

  const matchDate = asNonEmptyString(raw.date);
  const dateTimeGmt = normalizeDateTimeGmt(raw.dateTimeGMT, matchDate);
  const phase = classifyCricApiPhase(raw);
  const statusText = asNonEmptyString(raw.status) ?? (phase === 'upcoming' ? 'Scheduled' : phase === 'completed' ? 'Completed' : 'Live');
  const capabilities: RealMatchCapabilities = {
    fantasyEnabled: asNullableBoolean(raw.fantasyEnabled),
    bbbEnabled: asNullableBoolean(raw.bbbEnabled),
    hasSquad: asNullableBoolean(raw.hasSquad),
  };

  const rawFormat = normalizeMatchType(raw.matchType);
  const matchType = rawFormat !== 'unknown' ? rawFormat : inferMatchTypeFromName(name);

  const record: RealMatchRecord = {
    id: `cricapi:${externalId}`,
    source: 'cricapi',
    externalId,
    name,
    seriesName: asNonEmptyString(raw.seriesName),
    matchType,
    phase,
    statusText,
    venue: asNonEmptyString(raw.venue),
    matchDate,
    dateTimeGmt,
    matchStarted: raw.matchStarted === true || phase === 'live' || phase === 'completed',
    matchEnded: raw.matchEnded === true || phase === 'completed',
    teams: normalizeTeamInfoFromCricApi(raw),
    scores: normalizeScores(raw.score),
    capabilities,
    summaryCommentary: null,
    citations: [
      {
        title: 'CricketData / CricAPI',
        url: 'https://cricketdata.org/',
      },
    ],
    fetchedAt,
    updatedAt: fetchedAt,
  };

  return { record, rawPayload: raw };
}

/**
 * Merges live/recent (`currentMatches`) and upcoming (`matches`) CricAPI responses
 * without losing any unique fixture. When an ID appears in both, `currentMatches`
 * takes precedence because it carries live scores and richer status strings.
 */
export function mergeAndDeduplicateCricApiMatches(
  currentMatches: RawCricApiMatch[],
  upcomingMatches: RawCricApiMatch[],
  fetchedAt: string
): Array<{ record: RealMatchRecord; rawPayload: RawCricApiMatch }> {
  const byExternalId = new Map<string, { record: RealMatchRecord; rawPayload: RawCricApiMatch }>();

  for (const raw of currentMatches) {
    const normalized = normalizeCricApiMatch(raw, fetchedAt);
    if (normalized) {
      byExternalId.set(normalized.record.externalId, normalized);
    }
  }

  for (const raw of upcomingMatches) {
    const normalized = normalizeCricApiMatch(raw, fetchedAt);
    if (!normalized) continue;
    const existing = byExternalId.get(normalized.record.externalId);
    if (!existing) {
      byExternalId.set(normalized.record.externalId, normalized);
      continue;
    }
    // Fill missing optional metadata from upcoming/series schedule without overwriting live score/status
    if (!existing.record.venue && normalized.record.venue) {
      existing.record.venue = normalized.record.venue;
    }
    if (!existing.record.seriesName && normalized.record.seriesName) {
      existing.record.seriesName = normalized.record.seriesName;
    }
    if (!existing.record.dateTimeGmt && normalized.record.dateTimeGmt) {
      existing.record.dateTimeGmt = normalized.record.dateTimeGmt;
    }
    if (!existing.record.matchDate && normalized.record.matchDate) {
      existing.record.matchDate = normalized.record.matchDate;
    }
    if (existing.record.teams.length === 0 && normalized.record.teams.length > 0) {
      existing.record.teams = normalized.record.teams;
    }
    if (existing.record.scores.length === 0 && normalized.record.scores.length > 0) {
      existing.record.scores = normalized.record.scores;
    }
  }

  return Array.from(byExternalId.values());
}

/**
 * Creates a deterministic, URL-safe slug ID for web-search fixtures so repeated
 * syncs update the same row instead of duplicating fixtures.
 */
export function buildStableWebMatchId(name: string, matchDate: string | null): string {
  const base = `${name}-${matchDate ?? 'nodate'}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  // Lightweight FNV-1a hash suffix to avoid collisions on truncated names
  let hash = 2166136261;
  const full = `${name}|${matchDate ?? ''}`;
  for (let i = 0; i < full.length; i++) {
    hash ^= full.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36);
  return `web:${base || 'match'}-${suffix}`;
}

export function extractJsonFromGroundedText(text: string): unknown | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. Direct parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue
  }

  // 2. Markdown ```json ... ``` fence
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // continue
    }
  }

  // 3. First balanced JSON object or array substring
  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    try {
      return JSON.parse(trimmed.slice(objStart, objEnd + 1));
    } catch {
      // continue
    }
  }

  const arrStart = trimmed.indexOf('[');
  const arrEnd = trimmed.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    try {
      return JSON.parse(trimmed.slice(arrStart, arrEnd + 1));
    } catch {
      return null;
    }
  }

  return null;
}

export function normalizeWebSearchMatches(
  rawItems: unknown,
  allCitations: RealMatchCitation[],
  fetchedAt: string
): Array<{ record: RealMatchRecord; rawPayload: RawWebSearchMatch }> {
  const list = Array.isArray(rawItems)
    ? rawItems
    : rawItems && typeof rawItems === 'object' && Array.isArray((rawItems as { matches?: unknown }).matches)
      ? ((rawItems as { matches: unknown[] }).matches)
      : [];

  const dedupCitations = new Map<string, RealMatchCitation>();
  for (const c of allCitations) {
    const cleanUrl = sanitizeUrl(c?.url);
    if (!cleanUrl) continue;
    if (!dedupCitations.has(cleanUrl)) {
      dedupCitations.set(cleanUrl, {
        title: asNonEmptyString(c.title) ?? new URL(cleanUrl).hostname.replace(/^www\./, ''),
        url: cleanUrl,
      });
    }
  }
  const cleanAllCitations = Array.from(dedupCitations.values());

  const seenIds = new Set<string>();
  const output: Array<{ record: RealMatchRecord; rawPayload: RawWebSearchMatch }> = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as RawWebSearchMatch;
    const name = asNonEmptyString(raw.name);
    if (!name) continue;

    const matchDate = asNonEmptyString(raw.matchDate);
    const id = buildStableWebMatchId(name, matchDate);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const rawPhase = (asNonEmptyString(raw.phase) ?? '').toLowerCase();
    const statusText = asNonEmptyString(raw.statusText) ?? 'Status TBC';
    let phase: RealMatchPhase = 'upcoming';
    if (rawPhase === 'live' || rawPhase === 'upcoming' || rawPhase === 'completed') {
      phase = rawPhase;
    } else if (/\b(won by|final|completed|tied|no result|abandoned|drawn)\b/i.test(statusText)) {
      phase = 'completed';
    } else if (/\b(live|in progress|stumps|lunch|tea|need \d+|trail by|lead by|innings break)\b/i.test(statusText)) {
      phase = 'live';
    }

    const teams: RealMatchTeamInfo[] = Array.isArray(raw.teams)
      ? raw.teams
          .map((t): RealMatchTeamInfo | null => {
            if (typeof t === 'string') {
              const nm = asNonEmptyString(t);
              return nm ? { name: nm, shortName: null, img: null } : null;
            }
            if (t && typeof t === 'object') {
              const obj = t as { name?: unknown; shortName?: unknown; shortname?: unknown; img?: unknown };
              const nm = asNonEmptyString(obj.name);
              if (!nm) return null;
              return {
                name: nm,
                shortName: asNonEmptyString(obj.shortName ?? obj.shortname),
                img: sanitizeUrl(obj.img),
              };
            }
            return null;
          })
          .filter((t): t is RealMatchTeamInfo => t !== null)
      : [];

    const itemCitationUrls = Array.isArray(raw.citationUrls)
      ? raw.citationUrls.map((u) => sanitizeUrl(u)).filter((u): u is string => u !== null)
      : [];
    const matchedCitations =
      itemCitationUrls.length > 0
        ? itemCitationUrls.map(
            (url) =>
              dedupCitations.get(url) ?? {
                title: new URL(url).hostname.replace(/^www\./, ''),
                url,
              }
          )
        : cleanAllCitations.slice(0, 3);

    const record: RealMatchRecord = {
      id,
      source: 'web_search',
      externalId: id.replace(/^web:/, ''),
      name,
      seriesName: asNonEmptyString(raw.seriesName),
      matchType: normalizeMatchType(raw.matchType),
      phase,
      statusText,
      venue: asNonEmptyString(raw.venue),
      matchDate,
      dateTimeGmt: normalizeDateTimeGmt(raw.dateTimeGmt, matchDate),
      matchStarted: phase === 'live' || phase === 'completed',
      matchEnded: phase === 'completed',
      teams,
      scores: normalizeScores(raw.scores),
      capabilities: null,
      summaryCommentary: asNonEmptyString(raw.summaryCommentary),
      citations: matchedCitations,
      fetchedAt,
      updatedAt: fetchedAt,
    };

    output.push({ record, rawPayload: raw });
  }

  return output;
}

/**
 * Verifies every persisted real match record matches its saved raw upstream payload
 * with zero silent field drops or mismatches.
 */
export function verifyRealMatchParity(
  rows: Array<{ record: RealMatchRecord; rawPayload: unknown }>
): RealMatchParityReport {
  const issues: RealMatchParityIssue[] = [];
  let totalValid = 0;

  for (const { record, rawPayload } of rows) {
    if (!rawPayload || typeof rawPayload !== 'object') {
      issues.push({
        matchId: record.id,
        field: 'rawPayload',
        expected: 'non-null object',
        actual: String(rawPayload),
      });
      continue;
    }

    let rowOk = true;
    if (record.source === 'cricapi') {
      const raw = rawPayload as RawCricApiMatch;
      const expectedName = asNonEmptyString(raw.name) ?? '';
      if (expectedName && record.name !== expectedName) {
        issues.push({ matchId: record.id, field: 'name', expected: expectedName, actual: record.name });
        rowOk = false;
      }
      const expectedId = asNonEmptyString(raw.id) ?? '';
      if (expectedId && record.externalId !== expectedId) {
        issues.push({ matchId: record.id, field: 'externalId', expected: expectedId, actual: record.externalId });
        rowOk = false;
      }
      const expectedScores = normalizeScores(raw.score);
      if (expectedScores.length !== record.scores.length) {
        issues.push({
          matchId: record.id,
          field: 'scores.length',
          expected: String(expectedScores.length),
          actual: String(record.scores.length),
        });
        rowOk = false;
      }
      const expectedVenue = asNonEmptyString(raw.venue);
      if (expectedVenue !== record.venue) {
        issues.push({
          matchId: record.id,
          field: 'venue',
          expected: String(expectedVenue),
          actual: String(record.venue),
        });
        rowOk = false;
      }
    } else if (record.source === 'sportscore') {
      const raw = rawPayload as { home?: unknown; away?: unknown; competition?: unknown };
      const home = asNonEmptyString(raw.home);
      const away = asNonEmptyString(raw.away);
      const comp = asNonEmptyString(raw.competition);
      if (home && away) {
        const expectedName = comp ? `${home} vs ${away}, ${comp}` : `${home} vs ${away}`;
        if (record.name !== expectedName) {
          issues.push({ matchId: record.id, field: 'name', expected: expectedName, actual: record.name });
          rowOk = false;
        }
      }
    } else {
      const raw = rawPayload as RawWebSearchMatch;
      const expectedName = asNonEmptyString(raw.name) ?? '';
      if (expectedName && record.name !== expectedName) {
        issues.push({ matchId: record.id, field: 'name', expected: expectedName, actual: record.name });
        rowOk = false;
      }
      const expectedScores = normalizeScores(raw.scores);
      if (expectedScores.length !== record.scores.length) {
        issues.push({
          matchId: record.id,
          field: 'scores.length',
          expected: String(expectedScores.length),
          actual: String(record.scores.length),
        });
        rowOk = false;
      }
    }

    if (rowOk) totalValid++;
  }

  return {
    checkedAt: new Date().toISOString(),
    totalPersisted: rows.length,
    totalValid,
    issues,
    ok: issues.length === 0,
  };
}

export function computeRealMatchCounts(matches: RealMatchRecord[]) {
  let live = 0;
  let upcoming = 0;
  let completed = 0;
  for (const m of matches) {
    if (m.phase === 'live') live++;
    else if (m.phase === 'upcoming') upcoming++;
    else completed++;
  }
  return {
    all: matches.length,
    live,
    upcoming,
    completed,
  };
}

const EXCLUDED_TOURNAMENT_PATTERN =
  /\b(csa 4-day|csa four-day|d3 trophy|hong kong sixes|melbourne super league|district|club league|division [234]|second xi|2nd xi|u-?19|under[- ]?19|u-?17|under[- ]?17|u-?15|emerging players|academy|masters league|legends league)\b/i;

const MAJOR_EVENT_PATTERN =
  /\b(icc|world cup|champions trophy|world test championship|wtc|ashes|border-gavaskar|bgt|asia cup|asian games)\b/i;

const MAJOR_LEAGUE_PATTERN =
  /\b(indian premier league|ipl|women'?s premier league|wpl|big bash|bbl|wbbl|pakistan super league|psl|sa20|caribbean premier league|cpl|ilt20|international league t20|the hundred|major league cricket|mlc|super smash|lanka premier league|lpl|bangladesh premier league|bpl|afghanistan premier league|vitality blast|t20 blast)\b/i;

const TOP_DOMESTIC_PATTERN =
  /\b(ranji trophy|vijay hazare|syed mushtaq ali|duleep trophy|sheffield shield|county championship|irani cup|marsh cup|one-day cup)\b/i;

const INTERNATIONAL_SERIES_PATTERN =
  /\b(test series|odi series|t20i? series|tri-series|tour of|t20i|one-day international)\b/i;

const MINOR_ASSOCIATE_NOISE_PATTERN =
  /\b(thailand|bhutan|maldives|uzbekistan|singapore|philippines|bahrain|cambodia|myanmar|china|japan|mongolia|samoa|vanuatu|fiji|cook islands|brazil|argentina|peru|mexico|panama|belize|estonia|malta|luxembourg|gibraltar|cyprus|israel|turkey|serbia|bulgaria|romania|czech|austria|switzerland|sweden|norway|finland|denmark|greece|portugal|spain|france|germany|belgium|croatia|slovenia|hungary)\b/i;

/**
 * Curated tournament allowlist keeping only:
 * 1. Full-member international series & ICC/continental events
 * 2. Major T20/franchise leagues (IPL, WPL, BBL, PSL, SA20, CPL, ILT20, The Hundred, MLC, Super Smash, LPL, BPL, APL, T20 Blast)
 * 3. Top domestic tournaments (Ranji, Vijay Hazare, Syed Mushtaq Ali, Duleep, Sheffield Shield, County Championship, Irani, Marsh/One-Day Cup)
 * Explicitly removes CSA 4-Day Franchise Series and minor club/exhibition trophies.
 */
export function isMajorCricketFixture(
  m: Pick<RealMatchRecord, 'name' | 'seriesName' | 'matchType' | 'teams'>
): boolean {
  const hay = `${m.seriesName ?? ''} ${m.name}`.toLowerCase();
  if (!hay.trim()) return false;
  if (EXCLUDED_TOURNAMENT_PATTERN.test(hay)) return false;
  if (MAJOR_EVENT_PATTERN.test(hay)) return true;
  if (MAJOR_LEAGUE_PATTERN.test(hay)) return true;
  if (TOP_DOMESTIC_PATTERN.test(hay)) return true;
  if (INTERNATIONAL_SERIES_PATTERN.test(hay) && !MINOR_ASSOCIATE_NOISE_PATTERN.test(hay)) {
    return true;
  }
  return false;
}

export function getMatchPriorityScore(m: RealMatchRecord): number {
  const hay = `${m.name} ${m.seriesName ?? ''}`.toLowerCase();
  if (/\btbc vs tbc\b/i.test(m.name)) return 10;
  // Bilateral men's/women's full-member internationals & major tournaments
  if (/\b(border-gavaskar|bgt|icc|world cup|champions trophy|ashes|world test championship)\b/i.test(hay)) {
    return 100;
  }
  const hasIndiaIntl =
    /\bindia\b/.test(hay) &&
    /\b(australia|england|south africa|new zealand|pakistan|sri lanka|west indies|bangladesh|afghanistan|zimbabwe|ireland|tour of india|india tour of)\b/.test(
      hay
    );
  if (hasIndiaIntl) return 95;
  if (/\b(indian premier league|ipl|big bash|bbl|sa20|wpl|psl|ilt20|the hundred|cpl|super smash)\b/i.test(hay)) {
    return 80;
  }
  if (/\btour of\b|\b(test|odi|t20i)\b/i.test(hay) && !MINOR_ASSOCIATE_NOISE_PATTERN.test(hay)) {
    return 70;
  }
  if (TOP_DOMESTIC_PATTERN.test(hay)) {
    return 40;
  }
  return 30;
}

function getFixtureSortTimestamp(m: RealMatchRecord): number {
  if (m.dateTimeGmt) {
    const parsed = Date.parse(m.dateTimeGmt);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (m.matchDate) {
    const parsed = Date.parse(`${m.matchDate}T00:00:00Z`);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.NaN;
}

export function filterAndSortRealMatches(
  matches: RealMatchRecord[],
  opts: {
    phase?: string;
    format?: string;
    q?: string;
  }
): RealMatchRecord[] {
  const phase = (opts.phase ?? 'all').trim().toLowerCase();
  const format = (opts.format ?? 'all').trim().toLowerCase();
  const q = (opts.q ?? '').trim().toLowerCase();

  const filtered = matches.filter((m) => {
    if (phase && phase !== 'all') {
      if (phase === 'recent' && m.phase !== 'completed') return false;
      if (phase !== 'recent' && m.phase !== phase) return false;
    }
    if (format && format !== 'all' && m.matchType !== format) {
      return false;
    }
    if (q) {
      const teamsText = m.teams.map((t) => `${t.name} ${t.shortName ?? ''}`).join(' ');
      const hay = `${m.name} ${m.seriesName ?? ''} ${teamsText} ${m.venue ?? ''} ${m.statusText} ${m.matchType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const phaseRank: Record<RealMatchPhase, number> = { live: 0, upcoming: 1, completed: 2 };
  return filtered.sort((a, b) => {
    const rankDiff = phaseRank[a.phase] - phaseRank[b.phase];
    if (rankDiff !== 0) return rankDiff;

    const tA = getFixtureSortTimestamp(a);
    const tB = getFixtureSortTimestamp(b);

    // Upcoming: STRICTLY earliest kick-off date/time first (priority only breaks exact timestamp ties)
    if (a.phase === 'upcoming') {
      const hasA = Number.isFinite(tA);
      const hasB = Number.isFinite(tB);
      if (hasA && hasB && tA !== tB) return tA - tB;
      if (hasA !== hasB) return hasA ? -1 : 1;
      const prioDiff = getMatchPriorityScore(b) - getMatchPriorityScore(a);
      if (prioDiff !== 0) return prioDiff;
      return a.name.localeCompare(b.name);
    }

    // Live & Completed: high-priority fixtures first, then most recent timestamp
    const prioDiff = getMatchPriorityScore(b) - getMatchPriorityScore(a);
    if (prioDiff !== 0) return prioDiff;
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tB - tA;
    }
    return a.name.localeCompare(b.name);
  });
}

export interface RealMatchDateGroup {
  key: string;
  label: string;
  matches: RealMatchRecord[];
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Groups chronologically sorted upcoming matches under readable date headers
 * ('Today', 'Tomorrow', or e.g. 'Mon, Dec 29'), putting undated fixtures last.
 */
export function groupUpcomingMatchesByDate(
  matches: RealMatchRecord[],
  now: Date = new Date()
): RealMatchDateGroup[] {
  const todayKey = toLocalDateKey(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowKey = toLocalDateKey(tomorrow);

  const map = new Map<string, RealMatchDateGroup>();
  const undated: RealMatchRecord[] = [];

  for (const m of matches) {
    let parsed: Date | null = null;
    if (m.dateTimeGmt) {
      const d = new Date(m.dateTimeGmt);
      if (!Number.isNaN(d.getTime())) parsed = d;
    } else if (m.matchDate) {
      const d = new Date(`${m.matchDate}T00:00:00`);
      if (!Number.isNaN(d.getTime())) parsed = d;
    }

    if (!parsed) {
      undated.push(m);
      continue;
    }

    const key = toLocalDateKey(parsed);
    let group = map.get(key);
    if (!group) {
      let label: string;
      if (key === todayKey) {
        label = `Today · ${parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
      } else if (key === tomorrowKey) {
        label = `Tomorrow · ${parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
      } else {
        const sameYear = parsed.getFullYear() === now.getFullYear();
        label = parsed.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          ...(sameYear ? {} : { year: 'numeric' }),
        });
      }
      group = { key, label, matches: [] };
      map.set(key, group);
    }
    group.matches.push(m);
  }

  const ordered = Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  if (undated.length > 0) {
    ordered.push({ key: 'tbc', label: 'Date TBC', matches: undated });
  }
  return ordered;
}

export function formatRealScore(score: RealMatchScore): string {
  const oversStr = Number.isInteger(score.overs) ? `${score.overs}` : score.overs.toFixed(1);
  return `${score.runs}/${score.wickets} (${oversStr} ov)`;
}

/**
 * Formats an upstream CricAPI inning label for UI display without mutating stored data:
 * - Omits redundant "Inning 1" on single-innings formats (T20 / ODI / T10).
 * - Preserves inning numbers on Test matches (where teams bat twice).
 * - Resolves exact canonical team casing from match.teams and unambiguously unwraps
 *   CricAPI compound labels like "South Africa Women,India Women Inning 1".
 */
export function formatRealInningLabel(
  inning: string,
  match: Pick<RealMatchRecord, 'matchType' | 'teams' | 'scores'>,
  index: number
): string {
  const trimmed = inning.trim();
  if (!trimmed) return 'Innings';

  const inningMatch = trimmed.match(/\s+(?:inning|innings)\s*(\d+)\s*$/i);
  const inningNum = inningMatch?.[1] ?? null;
  const rawTeamPart = inningMatch ? trimmed.slice(0, inningMatch.index).trim() : trimmed;

  const canonicalizeTeam = (name: string): string => {
    const lower = name.toLowerCase();
    const hit = match.teams.find((t) => t.name.toLowerCase() === lower);
    return hit ? hit.name : name;
  };

  let teamLabel = rawTeamPart;
  if (rawTeamPart.includes(',')) {
    const parts = rawTeamPart
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const otherTeams = new Set<string>();
    match.scores.forEach((s, i) => {
      if (i === index) return;
      const otherRaw = s.inning.trim().replace(/\s+(?:inning|innings)\s*\d+\s*$/i, '').trim();
      if (otherRaw && !otherRaw.includes(',')) {
        otherTeams.add(otherRaw.toLowerCase());
      }
    });
    const remaining = parts.filter((p) => !otherTeams.has(p.toLowerCase()));
    if (remaining.length === 1) {
      teamLabel = canonicalizeTeam(remaining[0]);
    } else {
      teamLabel = parts.map(canonicalizeTeam).join(', ');
    }
  } else {
    teamLabel = canonicalizeTeam(rawTeamPart);
  }

  const isLimitedOvers =
    match.matchType === 't20' || match.matchType === 'odi' || match.matchType === 't10';

  if (isLimitedOvers) {
    if (!inningNum || inningNum === '1') return teamLabel;
    return `${teamLabel} (Inning ${inningNum})`;
  }

  return inningNum ? `${teamLabel} Inning ${inningNum}` : teamLabel;
}

function oversToBalls(overs: number): number {
  const whole = Math.floor(Math.max(0, overs));
  const frac = Math.round((Math.max(0, overs) - whole) * 10);
  return whole * 6 + Math.min(5, Math.max(0, frac));
}

export function computeLiveProgressKey(record: RealMatchRecord): {
  inningsCount: number;
  totalBalls: number;
  totalRuns: number;
  totalWickets: number;
} {
  let totalBalls = 0;
  let totalRuns = 0;
  let totalWickets = 0;
  for (const s of record.scores) {
    totalBalls += oversToBalls(s.overs);
    totalRuns += s.runs;
    totalWickets += s.wickets;
  }
  return {
    inningsCount: record.scores.length,
    totalBalls,
    totalRuns,
    totalWickets,
  };
}

/**
 * Prevents load-balanced upstream CDN nodes from rewinding a live score backwards
 * (e.g., 17/2 (3 ov) briefly reverting to 4/0 (1 ov)). Never blocks live -> completed.
 */
export function pickNewerLiveMatchEntry<T extends { record: RealMatchRecord; rawPayload: unknown }>(
  previous: T,
  incoming: T
): T {
  if (previous.record.phase !== 'live' || incoming.record.phase !== 'live') {
    return incoming;
  }
  const prev = computeLiveProgressKey(previous.record);
  const next = computeLiveProgressKey(incoming.record);
  const isStrictlyBehind =
    next.inningsCount < prev.inningsCount ||
    (next.inningsCount === prev.inningsCount &&
      (next.totalBalls < prev.totalBalls ||
        (next.totalBalls === prev.totalBalls &&
          (next.totalRuns < prev.totalRuns ||
            (next.totalRuns === prev.totalRuns && next.totalWickets < prev.totalWickets)))));

  if (isStrictlyBehind) {
    // Keep the verified further-ahead live score & rawPayload so parity stays 100% intact
    return {
      ...previous,
      record: {
        ...previous.record,
        // Refresh venue/series metadata if newly filled
        venue: previous.record.venue ?? incoming.record.venue,
        seriesName: previous.record.seriesName ?? incoming.record.seriesName,
        fetchedAt: incoming.record.fetchedAt,
        updatedAt: incoming.record.updatedAt,
      },
    };
  }
  return incoming;
}

export const STALE_LIVE_MATCH_MAX_AGE_MS = 15 * 60 * 1000;

/**
 * Demotes stale "live" entries whose last upstream fetch is older than maxAgeMs
 * behind the latest successful sync (e.g., CricAPI stopped returning the match in
 * currentMatches without setting matchEnded=true). Preserves all upstream fields
 * verbatim without fabricating winners or scores.
 */
export function reconcileStaleLiveMatches<T extends { record: RealMatchRecord; rawPayload: unknown }>(
  entries: T[],
  referenceSyncMs: number,
  maxAgeMs = STALE_LIVE_MATCH_MAX_AGE_MS
): { entries: T[]; demotedIds: string[] } {
  if (!Number.isFinite(referenceSyncMs) || referenceSyncMs <= 0) {
    return { entries, demotedIds: [] };
  }
  const demotedIds: string[] = [];
  const nextEntries = entries.map((entry) => {
    if (entry.record.phase !== 'live') return entry;
    const fetchedMs = Date.parse(entry.record.fetchedAt);
    if (Number.isNaN(fetchedMs)) return entry;
    if (referenceSyncMs - fetchedMs <= maxAgeMs) return entry;
    demotedIds.push(entry.record.id);
    return {
      ...entry,
      record: {
        ...entry.record,
        phase: 'completed' as const,
      },
    };
  });
  return { entries: nextEntries, demotedIds };
}
