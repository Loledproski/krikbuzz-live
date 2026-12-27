import type {
  RealMatchBattingEntry,
  RealMatchBowlingEntry,
  RealMatchDetailResponse,
  RealMatchFormat,
  RealMatchLineupPlayer,
  RealMatchLineups,
  RealMatchPhase,
  RealMatchRecord,
  RealMatchScore,
  RealMatchScorecardInnings,
  RealMatchTeamInfo,
} from './realMatchTypes';

export interface RawSportScoreInnings {
  runs?: unknown;
  wickets?: unknown;
  overs?: unknown;
  super_over?: unknown;
}

export interface RawSportScoreMatch {
  id?: unknown;
  slug?: unknown;
  url?: unknown;
  home?: unknown;
  away?: unknown;
  home_slug?: unknown;
  away_slug?: unknown;
  home_logo?: unknown;
  away_logo?: unknown;
  home_score?: unknown;
  away_score?: unknown;
  home_score_text?: unknown;
  away_score_text?: unknown;
  home_innings?: unknown;
  away_innings?: unknown;
  result_text?: unknown;
  winner?: unknown;
  status?: unknown;
  status_text?: unknown;
  time?: unknown;
  competition?: unknown;
  competition_slug?: unknown;
  competition_logo?: unknown;
  country?: unknown;
  coverage_mlive?: unknown;
}

export interface RawSportScoreFixturesResponse {
  sport?: unknown;
  date?: unknown;
  count?: unknown;
  matches?: unknown;
  updated?: unknown;
}

export interface RawSportScoreTeamResponse {
  sport?: unknown;
  team?: unknown;
  count?: unknown;
  matches?: unknown;
  updated?: unknown;
}

export interface RawSportScoreDetailInnings {
  inning?: unknown;
  team?: unknown;
  batting_runs?: unknown;
  batting_balls?: unknown;
  extras?: unknown;
  batting?: unknown;
  bowling?: unknown;
}

export interface RawSportScoreDetailResponse {
  sport?: unknown;
  match?: {
    status?: unknown;
    status_text?: unknown;
    result_text?: unknown;
    winner?: unknown;
    toss?: unknown;
    toss_text?: unknown;
    home?: unknown;
    away?: unknown;
    home_score?: unknown;
    away_score?: unknown;
    home_score_text?: unknown;
    away_score_text?: unknown;
    home_innings?: unknown;
    away_innings?: unknown;
    competition?: unknown;
    cricket?: {
      home?: RawSportScoreInnings;
      away?: RawSportScoreInnings;
    };
    lineups?: unknown;
    scorecard?: {
      innings?: unknown;
    };
  };
  updated?: unknown;
}

function asStr(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asNum(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function safeUrl(value: unknown): string | null {
  const s = asStr(value);
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

export function extractSportScoreSlug(raw: RawSportScoreMatch): string | null {
  const direct = asStr(raw.slug);
  if (direct) return direct;
  const url = asStr(raw.url);
  if (!url) return null;
  const parts = url.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : null;
}

export function buildSportScoreExternalId(raw: RawSportScoreMatch): string | null {
  const directId = asStr(raw.id);
  if (directId) return directId;
  const slug = extractSportScoreSlug(raw);
  const timeStr = asStr(raw.time);
  const datePart = timeStr ? timeStr.slice(0, 10) : null;
  if (slug && datePart) return `${slug}:${datePart}`;
  return slug;
}

export function parseSportScoreOvers(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
  const s = asStr(value);
  if (!s) return 0;
  const parsed = Number(s);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

export function inferSportScoreMatchType(competition: string | null, name: string): RealMatchFormat {
  const hay = `${competition ?? ''} ${name}`.toLowerCase();
  if (/\bt10\b/.test(hay)) return 't10';
  if (
    /\bt20i?\b|\btwenty20\b|\bbig bash\b|\bbbl\b|\bipl\b|\bpsl\b|\bsa20\b|\bilt20\b|\bcpl\b|\bsuper smash\b|\bpremier league\b/.test(
      hay
    )
  ) {
    return 't20';
  }
  if (/\bodi\b|\bone[- ]day\b|\bvijay hazare\b|\bchampions trophy\b|\bworld cup\b|\blist a\b/.test(hay)) {
    return 'odi';
  }
  if (/\btest\b|\b4-day\b|\bthree-day\b|\bfirst[- ]class\b|\branji\b|\bsheffield\b|\bcounty championship\b/.test(hay)) {
    return 'test';
  }
  return 'unknown';
}

export function classifySportScorePhase(raw: RawSportScoreMatch): RealMatchPhase {
  const status = (asStr(raw.status) ?? '').toLowerCase();
  const resultText = asStr(raw.result_text);
  const winner = (asStr(raw.winner) ?? '').toLowerCase();

  if (status === 'live' || status === 'interrupted') return 'live';
  if (
    status === 'finished' ||
    status === 'abandoned' ||
    status === 'cancelled' ||
    Boolean(resultText) ||
    Boolean(winner)
  ) {
    return 'completed';
  }
  if (status === 'upcoming' || status === 'postponed') return 'upcoming';

  // Fallback on time when upstream sends status='unknown'
  const timeStr = asStr(raw.time);
  const timeMs = timeStr ? Date.parse(timeStr) : Number.NaN;
  if (Number.isFinite(timeMs) && timeMs > Date.now() + 5 * 60 * 1000) return 'upcoming';
  return 'completed';
}

function parseScoreTextPart(part: string): { runs: number; wickets: number } | null {
  const trimmed = part.trim();
  if (!trimmed || trimmed === '-') return null;
  const m = trimmed.match(/^(\d+)(?:\s*\/\s*(\d+))?/);
  if (!m) return null;
  const runs = Number(m[1]);
  const wickets = m[2] !== undefined ? Number(m[2]) : 10;
  if (!Number.isFinite(runs)) return null;
  return { runs, wickets: Number.isFinite(wickets) ? wickets : 0 };
}

function buildScoresFromSide(
  teamName: string,
  inningsRaw: unknown,
  scoreTextRaw: unknown,
  matchType: RealMatchFormat
): RealMatchScore[] {
  const scores: RealMatchScore[] = [];
  if (Array.isArray(inningsRaw) && inningsRaw.length > 0) {
    const regular = inningsRaw.filter((x) => {
      if (!x || typeof x !== 'object') return false;
      return (x as RawSportScoreInnings).super_over !== true;
    }) as RawSportScoreInnings[];
    const list = regular.length > 0 ? regular : (inningsRaw as RawSportScoreInnings[]);
    list.forEach((inn, idx) => {
      if (!inn || typeof inn !== 'object') return;
      const runs = asNum(inn.runs);
      const wickets = asNum(inn.wickets);
      const overs = parseSportScoreOvers(inn.overs);
      if (runs === null && wickets === null) return;
      const inningLabel =
        matchType === 'test' || list.length > 1
          ? `${teamName} Inning ${idx + 1}`
          : teamName;
      scores.push({
        inning: inningLabel,
        runs: runs ?? 0,
        wickets: wickets ?? 0,
        overs,
      });
    });
    if (scores.length > 0) return scores;
  }

  const text = asStr(scoreTextRaw);
  if (!text || text === '-') return [];
  const parts = text.split('&').map((p) => p.trim()).filter(Boolean);
  parts.forEach((part, idx) => {
    const parsed = parseScoreTextPart(part);
    if (!parsed) return;
    const inningLabel =
      matchType === 'test' || parts.length > 1
        ? `${teamName} Inning ${idx + 1}`
        : teamName;
    scores.push({
      inning: inningLabel,
      runs: parsed.runs,
      wickets: parsed.wickets,
      overs: 0,
    });
  });
  return scores;
}

export function normalizeSportScoreScores(raw: RawSportScoreMatch, matchType: RealMatchFormat): RealMatchScore[] {
  const home = asStr(raw.home) ?? 'Home';
  const away = asStr(raw.away) ?? 'Away';
  const homeScores = buildScoresFromSide(home, raw.home_innings, raw.home_score_text ?? raw.home_score, matchType);
  const awayScores = buildScoresFromSide(away, raw.away_innings, raw.away_score_text ?? raw.away_score, matchType);
  return [...homeScores, ...awayScores];
}

function makeShortCode(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 4)
    .toUpperCase();
}

export function hasDuplicateLiveScoreAnomaly(raw: RawSportScoreMatch): boolean {
  const phase = classifySportScorePhase(raw);
  if (phase !== 'live') return false;
  const hs = asStr(raw.home_score_text);
  const as = asStr(raw.away_score_text);
  if (!hs || !as || hs === '-' || as === '-') return false;
  const statusText = (asStr(raw.status_text) ?? '').toLowerCase();
  if (/tie|draw|super over/.test(statusText)) return false;
  return hs === as;
}

export function normalizeSportScoreMatch(
  raw: RawSportScoreMatch,
  fetchedAt: string
): { record: RealMatchRecord; rawPayload: RawSportScoreMatch } | null {
  const home = asStr(raw.home);
  const away = asStr(raw.away);
  const externalId = buildSportScoreExternalId(raw);
  if (!home || !away || !externalId) return null;

  const competition = asStr(raw.competition);
  const name = competition ? `${home} vs ${away}, ${competition}` : `${home} vs ${away}`;
  const matchType = inferSportScoreMatchType(competition, name);
  const phase = classifySportScorePhase(raw);
  const resultText = asStr(raw.result_text);
  const rawStatusText = asStr(raw.status_text);
  const statusText =
    phase === 'completed' && resultText
      ? resultText
      : rawStatusText ?? (phase === 'upcoming' ? 'Scheduled' : phase === 'live' ? 'In progress' : 'Finished');

  const timeStr = asStr(raw.time);
  let dateTimeGmt: string | null = null;
  let matchDate: string | null = null;
  if (timeStr) {
    const ms = Date.parse(timeStr);
    if (Number.isFinite(ms)) {
      const iso = new Date(ms).toISOString();
      dateTimeGmt = iso;
      matchDate = iso.slice(0, 10);
    } else {
      matchDate = timeStr.slice(0, 10);
    }
  }

  const teams: RealMatchTeamInfo[] = [
    {
      name: home,
      shortName: makeShortCode(home),
      img: safeUrl(raw.home_logo),
    },
    {
      name: away,
      shortName: makeShortCode(away),
      img: safeUrl(raw.away_logo),
    },
  ];

  const scores = normalizeSportScoreScores(raw, matchType);
  const urlPath = asStr(raw.url);
  const matchUrl = urlPath
    ? safeUrl(urlPath.startsWith('http') ? urlPath : `https://sportscore.com${urlPath.startsWith('/') ? '' : '/'}${urlPath}`)
    : null;

  const slug = extractSportScoreSlug(raw);
  const id = `sportscore:${externalId}`;
  const anomalyNote = hasDuplicateLiveScoreAnomaly(raw)
    ? 'Score verification pending upstream update.'
    : null;

  const record: RealMatchRecord = {
    id,
    source: 'sportscore',
    externalId,
    name,
    seriesName: competition,
    matchType,
    phase,
    statusText,
    venue: null,
    matchDate,
    dateTimeGmt,
    matchStarted: phase === 'live' || phase === 'completed',
    matchEnded: phase === 'completed',
    teams,
    scores,
    capabilities: {
      fantasyEnabled: null,
      bbbEnabled: null,
      hasSquad: null,
    },
    summaryCommentary: anomalyNote ?? (slug ? null : null),
    citations: matchUrl ? [{ title: 'SportScore', url: matchUrl }] : [],
    fetchedAt,
    updatedAt: fetchedAt,
  };

  return { record, rawPayload: raw };
}

function entryRichness(entry: { record: RealMatchRecord }): number {
  const phaseScore = entry.record.phase === 'live' ? 300 : entry.record.phase === 'completed' ? 200 : 100;
  const scoreCount = entry.record.scores.length * 10;
  const oversSum = entry.record.scores.reduce((acc, s) => acc + s.overs, 0);
  return phaseScore + scoreCount + Math.min(oversSum, 90);
}

/**
 * Merges and deduplicates SportScore fixtures across multiple daily windows
 * (e.g. yesterday + today UTC) and major team schedule calls.
 */
export function mergeSportScoreMatches(
  batches: RawSportScoreMatch[][],
  fetchedAt: string
): Array<{ record: RealMatchRecord; rawPayload: RawSportScoreMatch }> {
  const map = new Map<string, { record: RealMatchRecord; rawPayload: RawSportScoreMatch }>();
  for (const batch of batches) {
    for (const raw of batch) {
      const normalized = normalizeSportScoreMatch(raw, fetchedAt);
      if (!normalized) continue;
      const existing = map.get(normalized.record.id);
      if (!existing || entryRichness(normalized) >= entryRichness(existing)) {
        map.set(normalized.record.id, normalized);
      }
    }
  }
  return Array.from(map.values());
}

/**
 * Extracts the SportScore lookup slug from a stored raw payload (or externalId fallback).
 */
export function getSportScoreQuerySlug(rawPayload: unknown, externalId: string): string | null {
  if (rawPayload && typeof rawPayload === 'object') {
    const slug = extractSportScoreSlug(rawPayload as RawSportScoreMatch);
    if (slug) return slug;
  }
  const clean = externalId.split(':')[0]?.trim();
  return clean || null;
}

function normalizeBattingList(raw: unknown): RealMatchBattingEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RealMatchBattingEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = asStr(obj.name);
    if (!name) continue;
    const srRaw = obj.sr;
    const sr =
      typeof srRaw === 'string' && srRaw.trim()
        ? srRaw.trim()
        : typeof srRaw === 'number' && Number.isFinite(srRaw)
          ? srRaw.toFixed(1)
          : '0.0';
    out.push({
      name,
      runs: asNum(obj.runs) ?? 0,
      balls: asNum(obj.balls) ?? 0,
      fours: asNum(obj.fours) ?? 0,
      sixes: asNum(obj.sixes) ?? 0,
      strikeRate: sr,
      out: obj.out === true,
      dismissal: asStr(obj.dismissal),
    });
  }
  return out;
}

function normalizeBowlingList(raw: unknown): RealMatchBowlingEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RealMatchBowlingEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = asStr(obj.name);
    if (!name) continue;
    const econRaw = obj.econ;
    const econ =
      typeof econRaw === 'string' && econRaw.trim()
        ? econRaw.trim()
        : typeof econRaw === 'number' && Number.isFinite(econRaw)
          ? econRaw.toFixed(2)
          : '0.00';
    const oversRaw = obj.overs;
    const overs =
      typeof oversRaw === 'string' && oversRaw.trim()
        ? oversRaw.trim()
        : typeof oversRaw === 'number' && Number.isFinite(oversRaw)
          ? String(oversRaw)
          : '0';
    out.push({
      name,
      overs,
      maidens: asNum(obj.maidens) ?? 0,
      runs: asNum(obj.runs) ?? 0,
      wickets: asNum(obj.wickets) ?? 0,
      economy: econ,
    });
  }
  return out;
}

function normalizeLineupList(raw: unknown): RealMatchLineupPlayer[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.starting)) list = obj.starting;
    else if (Array.isArray(obj.players)) list = obj.players;
    else if (Array.isArray(obj.playing_xi)) list = obj.playing_xi;
    else if (Array.isArray(obj.xi)) list = obj.xi;
  }
  const out: RealMatchLineupPlayer[] = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const name = asStr(item);
      if (name) out.push({ name, role: null, isCaptain: false, isKeeper: false });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = asStr(obj.name) ?? asStr(obj.player) ?? asStr(obj.full_name);
    if (!name) continue;
    const role = asStr(obj.role) ?? asStr(obj.position);
    const isCaptain = obj.is_captain === true || obj.captain === true || obj.c === true;
    const isKeeper =
      obj.is_keeper === true ||
      obj.wicket_keeper === true ||
      obj.wicketkeeper === true ||
      obj.wk === true;
    out.push({ name, role, isCaptain, isKeeper });
  }
  return out;
}

export function normalizeOfficialLineups(
  rawLineups: unknown,
  homeTeamName: string | null,
  awayTeamName: string | null
): RealMatchLineups {
  if (!rawLineups || typeof rawLineups !== 'object' || Array.isArray(rawLineups)) {
    return {
      available: false,
      homeTeamName,
      awayTeamName,
      home: [],
      away: [],
      unavailableReason: 'Official Playing XI has not been published by the upstream feed yet.',
    };
  }
  const obj = rawLineups as Record<string, unknown>;
  const home = normalizeLineupList(obj.home ?? obj.home_team ?? obj.team_a);
  const away = normalizeLineupList(obj.away ?? obj.away_team ?? obj.team_b);
  const available = home.length > 0 || away.length > 0;
  return {
    available,
    homeTeamName,
    awayTeamName,
    home,
    away,
    unavailableReason: available
      ? null
      : 'Official Playing XI has not been published by the upstream feed yet.',
  };
}

export function oversToBalls(overs: number): number {
  const ov = Number.isFinite(overs) ? Math.max(0, overs) : 0;
  const whole = Math.floor(ov);
  const balls = Math.min(5, Math.round((ov - whole) * 10));
  return whole * 6 + balls;
}

export function ballsToCricketOvers(balls: number): number {
  if (!Number.isFinite(balls) || balls <= 0) return 0;
  const whole = Math.floor(balls / 6);
  const rem = Math.floor(balls % 6);
  return Number(`${whole}.${rem}`);
}

export function computeInningsTotals(inn: RealMatchScorecardInnings): {
  batterRuns: number;
  extras: number;
  totalRuns: number;
  wickets: number;
  overs: number;
  balls: number;
} {
  let batterRuns = 0;
  let wickets = 0;
  for (const b of inn.batting ?? []) {
    batterRuns += Number.isFinite(b.runs) && b.runs > 0 ? b.runs : 0;
    const isDismissed =
      b.out === true || (typeof b.dismissal === 'string' && b.dismissal.trim() !== '' && b.dismissal.trim().toLowerCase() !== 'not out');
    if (isDismissed) wickets += 1;
  }
  const extras = Number.isFinite(inn.extras) && inn.extras > 0 ? inn.extras : 0;
  const computedTotal = batterRuns + extras;
  const reportedTotal = Number.isFinite(inn.battingRuns) && inn.battingRuns > 0 ? inn.battingRuns : 0;
  const totalRuns = Math.max(reportedTotal, computedTotal);
  const balls = Number.isFinite(inn.battingBalls) && inn.battingBalls > 0 ? Math.floor(inn.battingBalls) : 0;
  return {
    batterRuns,
    extras,
    totalRuns,
    wickets: Math.min(10, wickets),
    overs: ballsToCricketOvers(balls),
    balls,
  };
}

function findMatchingSummaryIndex(
  summaryScores: RealMatchScore[],
  inn: RealMatchScorecardInnings,
  innIdx: number,
  usedIndices: Set<number>
): number {
  const team = inn.teamName?.trim().toLowerCase() ?? '';
  if (team) {
    // Prefer unused matching team entries in order (handles Test 2nd innings too)
    for (let i = 0; i < summaryScores.length; i += 1) {
      if (usedIndices.has(i)) continue;
      const label = summaryScores[i].inning.toLowerCase();
      if (label === team || label.includes(team) || team.includes(label)) {
        return i;
      }
    }
  }
  if (innIdx < summaryScores.length && !usedIndices.has(innIdx)) {
    return innIdx;
  }
  return -1;
}

/**
 * Reconciles summary RealMatchScore[] with detailed scorecard innings so the
 * displayed Scores never lag behind scorecard batting_runs + extras, overs, or wickets.
 */
export function reconcileScoresWithScorecard(
  summaryScores: RealMatchScore[] | undefined | null,
  scorecard: RealMatchScorecardInnings[] | undefined | null
): RealMatchScore[] {
  const base: RealMatchScore[] = Array.isArray(summaryScores)
    ? summaryScores.map((s) => ({ ...s }))
    : [];
  const cards = Array.isArray(scorecard) ? scorecard : [];
  if (cards.length === 0) return base;

  const usedIndices = new Set<number>();

  cards.forEach((inn, idx) => {
    const totals = computeInningsTotals(inn);
    if (totals.totalRuns === 0 && totals.balls === 0 && totals.wickets === 0) {
      return;
    }
    const matchIdx = findMatchingSummaryIndex(base, inn, idx, usedIndices);
    if (matchIdx !== -1) {
      usedIndices.add(matchIdx);
      const existing = base[matchIdx];
      const existingBalls = oversToBalls(existing.overs);
      const nextRuns = Math.max(Number.isFinite(existing.runs) ? existing.runs : 0, totals.totalRuns);
      const nextWickets = Math.min(
        10,
        Math.max(Number.isFinite(existing.wickets) ? existing.wickets : 0, totals.wickets)
      );
      const nextOvers =
        totals.balls > existingBalls
          ? totals.overs
          : totals.balls === existingBalls && totals.totalRuns > existing.runs
            ? totals.overs
            : existing.overs;
      base[matchIdx] = {
        ...existing,
        runs: nextRuns,
        wickets: nextWickets,
        overs: nextOvers,
      };
    } else {
      base.push({
        inning: inn.teamName?.trim() || `Innings ${inn.inning}`,
        runs: totals.totalRuns,
        wickets: totals.wickets,
        overs: totals.overs,
      });
      usedIndices.add(base.length - 1);
    }
  });

  return base;
}

function scoreProgressValue(scores: RealMatchScore[] | undefined | null): number {
  if (!Array.isArray(scores) || scores.length === 0) return -1;
  let totalRuns = 0;
  let totalWickets = 0;
  let totalBalls = 0;
  for (const s of scores) {
    totalRuns += Number.isFinite(s.runs) ? s.runs : 0;
    totalWickets += Number.isFinite(s.wickets) ? s.wickets : 0;
    totalBalls += oversToBalls(s.overs);
  }
  return scores.length * 1_000_000 + totalBalls * 1000 + totalRuns * 10 + totalWickets;
}

/**
 * Returns true if candidate score array represents equal or further match progress
 * than current scores (never regressing to older cached scores).
 */
export function pickFresherRealScores(
  primary: RealMatchScore[] | undefined | null,
  candidate: RealMatchScore[] | undefined | null
): RealMatchScore[] {
  const p = Array.isArray(primary) ? primary : [];
  const c = Array.isArray(candidate) ? candidate : [];
  if (c.length === 0) return p;
  if (p.length === 0) return c;
  return scoreProgressValue(c) >= scoreProgressValue(p) ? c : p;
}

export function areRealScoresEqual(a: RealMatchScore[], b: RealMatchScore[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (s, idx) =>
      s.inning === b[idx].inning &&
      s.runs === b[idx].runs &&
      s.wickets === b[idx].wickets &&
      s.overs === b[idx].overs
  );
}

/**
 * Computes total batting runs recorded in a scorecard response (used to detect
 * whether the fixture poll has moved ahead of a cached detail scorecard).
 */
export function getScorecardTotalRuns(scorecard: RealMatchScorecardInnings[] | undefined | null): number {
  if (!Array.isArray(scorecard) || scorecard.length === 0) return 0;
  return scorecard.reduce((acc, inn) => acc + computeInningsTotals(inn).totalRuns, 0);
}

/**
 * Applies a freshly fetched SportScore detail snapshot back onto a RealMatchRecord
 * so hub list cards and drawer Scores stay strictly synced with the Scorecard
 * using zero extra upstream API calls.
 */
export function applyDetailSnapshotToRecord(
  record: RealMatchRecord,
  detail: RealMatchDetailResponse
): { record: RealMatchRecord; changed: boolean } {
  const reconciledDetailScores = reconcileScoresWithScorecard(detail.scores, detail.scorecard);
  const nextScores = pickFresherRealScores(record.scores, reconciledDetailScores);
  const scoresChanged = !areRealScoresEqual(record.scores, nextScores);
  const nextPhase = detail.phase ?? record.phase;
  const phaseChanged = nextPhase !== record.phase;
  const nextStatusText =
    nextPhase === 'completed' && detail.resultText
      ? detail.resultText
      : detail.statusText ?? record.statusText;
  const statusChanged = nextStatusText !== record.statusText && Boolean(detail.statusText || detail.resultText);
  const changed = scoresChanged || phaseChanged || statusChanged;
  if (!changed) {
    return { record, changed: false };
  }
  return {
    changed: true,
    record: {
      ...record,
      phase: nextPhase,
      statusText: nextStatusText,
      matchStarted: nextPhase === 'live' || nextPhase === 'completed' ? true : record.matchStarted,
      matchEnded: nextPhase === 'completed' ? true : record.matchEnded,
      scores: nextScores,
      fetchedAt: detail.fetchedAt,
      updatedAt: detail.fetchedAt,
    },
  };
}

function normalizeScoresFromDetailMatch(
  match: NonNullable<RawSportScoreDetailResponse['match']>,
  fallbackMatchType?: RealMatchFormat
): RealMatchScore[] {
  const home = asStr(match.home) ?? 'Home';
  const away = asStr(match.away) ?? 'Away';
  const competition = asStr(match.competition);
  const matchType = fallbackMatchType ?? inferSportScoreMatchType(competition, `${home} vs ${away}`);

  const fromMatch = normalizeSportScoreScores(
    {
      home,
      away,
      home_innings: match.home_innings,
      away_innings: match.away_innings,
      home_score_text: match.home_score_text,
      away_score_text: match.away_score_text,
      home_score: match.home_score,
      away_score: match.away_score,
    },
    matchType
  );
  if (fromMatch.length > 0) return fromMatch;

  // Fallback to raw match.cricket summary when innings arrays are omitted
  const cricketScores: RealMatchScore[] = [];
  if (match.cricket?.home && typeof match.cricket.home === 'object') {
    const h = match.cricket.home;
    const runs = asNum(h.runs);
    const wickets = asNum(h.wickets);
    if (runs !== null || wickets !== null) {
      cricketScores.push({
        inning: matchType === 'test' ? `${home} Inning 1` : home,
        runs: runs ?? 0,
        wickets: wickets ?? 0,
        overs: parseSportScoreOvers(h.overs),
      });
    }
  }
  if (match.cricket?.away && typeof match.cricket.away === 'object') {
    const a = match.cricket.away;
    const runs = asNum(a.runs);
    const wickets = asNum(a.wickets);
    if (runs !== null || wickets !== null) {
      cricketScores.push({
        inning: matchType === 'test' ? `${away} Inning 1` : away,
        runs: runs ?? 0,
        wickets: wickets ?? 0,
        overs: parseSportScoreOvers(a.overs),
      });
    }
  }
  return cricketScores;
}

export function normalizeSportScoreDetail(
  raw: RawSportScoreDetailResponse,
  matchId: string,
  fetchedAt: string,
  fallbackMatchType?: RealMatchFormat
): RealMatchDetailResponse {
  const inningsRaw = raw?.match?.scorecard?.innings;
  const scorecard: RealMatchScorecardInnings[] = [];
  if (Array.isArray(inningsRaw)) {
    inningsRaw.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const obj = item as RawSportScoreDetailInnings;
      const batting = normalizeBattingList(obj.batting);
      const bowling = normalizeBowlingList(obj.bowling);
      scorecard.push({
        inning: asNum(obj.inning) ?? idx + 1,
        teamName: asStr(obj.team),
        battingRuns: asNum(obj.batting_runs) ?? 0,
        battingBalls: asNum(obj.batting_balls) ?? 0,
        extras: asNum(obj.extras) ?? 0,
        batting,
        bowling,
      });
    });
  }
  const homeTeamName = asStr(raw?.match?.home);
  const awayTeamName = asStr(raw?.match?.away);
  const toss = asStr(raw?.match?.toss_text) ?? asStr(raw?.match?.toss);
  const lineups = normalizeOfficialLineups(raw?.match?.lineups, homeTeamName, awayTeamName);
  const rawScores = raw?.match ? normalizeScoresFromDetailMatch(raw.match, fallbackMatchType) : [];
  const scores = reconcileScoresWithScorecard(rawScores, scorecard);
  const hasPhaseSignal =
    Boolean(asStr(raw?.match?.status)) ||
    Boolean(asStr(raw?.match?.result_text)) ||
    Boolean(asStr(raw?.match?.winner));
  const phase = raw?.match && hasPhaseSignal
    ? classifySportScorePhase({
        status: raw.match.status,
        result_text: raw.match.result_text,
        winner: raw.match.winner,
      })
    : null;

  return {
    matchId,
    source: 'sportscore',
    available: scorecard.length > 0,
    statusText: asStr(raw?.match?.status_text),
    resultText: asStr(raw?.match?.result_text),
    phase,
    scores,
    toss,
    lineups,
    scorecard,
    fetchedAt,
    cached: false,
    unavailableReason:
      scorecard.length > 0 ? null : 'Detailed batting and bowling scorecard is not available yet for this fixture.',
  };
}
