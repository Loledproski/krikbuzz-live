export type RealMatchSource = 'sportscore' | 'cricapi' | 'web_search';
export type RealMatchFormat = 't20' | 'odi' | 'test' | 't10' | 'unknown';
export type RealMatchPhase = 'live' | 'upcoming' | 'completed';

export interface RealMatchTeamInfo {
  name: string;
  shortName: string | null;
  img: string | null;
}

export interface RealMatchScore {
  inning: string;
  runs: number;
  wickets: number;
  overs: number;
}

export interface RealMatchCapabilities {
  fantasyEnabled: boolean | null;
  bbbEnabled: boolean | null;
  hasSquad: boolean | null;
}

export interface RealMatchCitation {
  title: string;
  url: string;
}

export interface RealMatchQuotaInfo {
  hitsToday: number | null;
  hitsUsed: number | null;
  hitsLimit: number | null;
  credits: number | null;
  queryTime: number | null;
}

export interface RealMatchRecord {
  id: string;
  source: RealMatchSource;
  externalId: string;
  name: string;
  seriesName: string | null;
  matchType: RealMatchFormat;
  phase: RealMatchPhase;
  statusText: string;
  venue: string | null;
  matchDate: string | null;
  dateTimeGmt: string | null;
  matchStarted: boolean;
  matchEnded: boolean;
  teams: RealMatchTeamInfo[];
  scores: RealMatchScore[];
  capabilities: RealMatchCapabilities | null;
  summaryCommentary: string | null;
  citations: RealMatchCitation[];
  fetchedAt: string;
  updatedAt: string;
}

export type RealMatchAutoSyncStatus =
  | 'active'
  | 'idle'
  | 'paused_quota'
  | 'paused_no_viewers'
  | 'unconfigured';

export interface RealMatchSyncStatus {
  source: RealMatchSource | null;
  sportScoreAvailable?: boolean;
  cricApiConfigured: boolean;
  geminiConfigured: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  quotaInfo: RealMatchQuotaInfo | null;
  matchCount: number;
  refreshReason:
    | 'fresh'
    | 'cache_hit'
    | 'cached_cooldown'
    | 'fallback_used'
    | 'stale_cache_error'
    | 'upstream_quota_exceeded'
    | 'unconfigured';
  stale: boolean;
  cooldownUntil: string | null;
  autoSyncStatus?: RealMatchAutoSyncStatus;
  syncIntervalMs?: number | null;
  viewerCount?: number;
  revision?: number;
}

export interface RealMatchesApiResponse {
  matches: RealMatchRecord[];
  counts: {
    all: number;
    live: number;
    upcoming: number;
    completed: number;
  };
  sync: RealMatchSyncStatus;
  message: string;
}

export interface RealMatchesSocketPayload extends RealMatchesApiResponse {
  revision: number;
  trigger: 'snapshot' | 'scheduled' | 'manual' | 'status';
  emittedAt: string;
}

export interface RealMatchCommentaryResponse {
  matchId: string;
  style?: 'professional' | 'enthusiastic';
  content: string;
  citations: RealMatchCitation[];
  sourceModel: string | null;
  generatedAt: string;
  cached: boolean;
  unavailableReason: string | null;
}

export interface RealMatchParityIssue {
  matchId: string;
  field: string;
  expected: string;
  actual: string;
}

export interface RealMatchParityReport {
  checkedAt: string;
  totalPersisted: number;
  totalValid: number;
  issues: RealMatchParityIssue[];
  ok: boolean;
}

export interface RealMatchBattingEntry {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: string;
  out: boolean;
  dismissal: string | null;
}

export interface RealMatchBowlingEntry {
  name: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: string;
}

export interface RealMatchScorecardInnings {
  inning: number;
  teamName: string | null;
  battingRuns: number;
  battingBalls: number;
  extras: number;
  batting: RealMatchBattingEntry[];
  bowling: RealMatchBowlingEntry[];
}

export interface RealMatchLineupPlayer {
  name: string;
  role: string | null;
  isCaptain: boolean;
  isKeeper: boolean;
}

export interface RealMatchLineups {
  available: boolean;
  homeTeamName: string | null;
  awayTeamName: string | null;
  home: RealMatchLineupPlayer[];
  away: RealMatchLineupPlayer[];
  unavailableReason: string | null;
}

export interface RealMatchDetailResponse {
  matchId: string;
  source: RealMatchSource;
  available: boolean;
  statusText: string | null;
  resultText: string | null;
  phase?: RealMatchPhase | null;
  scores?: RealMatchScore[];
  toss?: string | null;
  lineups?: RealMatchLineups | null;
  scorecard: RealMatchScorecardInnings[];
  fetchedAt: string;
  cached: boolean;
  unavailableReason: string | null;
}

export type RealMatchGroundedLineupStatus =
  | 'verified'
  | 'unconfirmed'
  | 'quota_limited'
  | 'unavailable'
  | 'error';

export interface RealMatchGroundedLineupResponse {
  matchId: string;
  status: RealMatchGroundedLineupStatus;
  toss: string | null;
  homeTeamName: string | null;
  awayTeamName: string | null;
  home: RealMatchLineupPlayer[];
  away: RealMatchLineupPlayer[];
  sources: RealMatchCitation[];
  fetchedAt: string;
  cached: boolean;
  note: string | null;
}

