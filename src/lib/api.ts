import type {
  AskResponse,
  BallEvent,
  ChatMessage,
  InningsSummaryAI,
  LeaderboardEntry,
  MatchAnalytics,
  MatchFormat,
  MatchInfo,
  MatchScorecard,
  MatchStatus,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  SeriesInfo,
} from '../shared/types';
import type {
  RealMatchDetailResponse,
  RealMatchGroundedLineupResponse,
  RealMatchesApiResponse,
} from '../shared/realMatchTypes';

// Keep auth Bearer token strictly in memory (never persisted to localStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  retryAfterSec?: number;
  moderated?: boolean;

  constructor(message: string, status: number, extra?: { retryAfterSec?: number; moderated?: boolean }) {
    super(message);
    this.status = status;
    this.retryAfterSec = extra?.retryAfterSec;
    this.moderated = extra?.moderated;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(path, { ...init, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      {
        retryAfterSec: typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined,
        moderated: data.moderated === true,
      }
    );
  }
  return data as T;
}

export type {
  RealMatchDetailResponse,
  RealMatchGroundedLineupResponse,
  RealMatchesApiResponse,
  RealMatchRecord,
} from '../shared/realMatchTypes';

export interface AdminOverviewResponse {
  demo: MatchInfo | null;
  demoScorecard: MatchScorecard | null;
  matches: Array<{
    id: string;
    title: string;
    format: MatchFormat;
    status: MatchStatus;
    simulatorRunning: boolean;
    simulatorIntervalMs: number;
    lastSeq: number;
    connectedFans: number;
    loopCount: number;
  }>;
  connectedTotal: number;
  storage: {
    postgresConnected: boolean;
    totalUsers: number;
    totalMatches: number;
    totalBalls: number;
    totalPredictions: number;
    totalChatMessages: number;
  };
  busMode: string;
  realMatchesConfigured: boolean;
}

export type MatchListItem = MatchInfo & { scorecard: MatchScorecard; connectedFans: number };

export const api = {
  getAdminStatus: () => request<{ configured: boolean }>('/api/auth/admin-status'),

  getMe: () => request<{ user: PublicUser }>('/api/auth/me'),

  getRealMatches: (filters?: { phase?: string; format?: string; q?: string }) => {
    const params = new URLSearchParams();
    if (filters?.phase && filters.phase !== 'all') params.set('phase', filters.phase);
    if (filters?.format && filters.format !== 'all') params.set('format', filters.format);
    if (filters?.q?.trim()) params.set('q', filters.q.trim());
    const qs = params.toString();
    return request<RealMatchesApiResponse>(`/api/real-matches${qs ? `?${qs}` : ''}`);
  },

  refreshRealMatches: () =>
    request<RealMatchesApiResponse>('/api/real-matches/refresh', {
      method: 'POST',
    }),

  getRealMatchDetail: (matchId: string) =>
    request<RealMatchDetailResponse>(`/api/real-matches/${encodeURIComponent(matchId)}/detail`),

  getRealMatchGroundedLineup: (matchId: string) =>
    request<{ cached: boolean; lineup: RealMatchGroundedLineupResponse | null }>(
      `/api/real-matches/${encodeURIComponent(matchId)}/lineup-search`
    ),

  fetchRealMatchGroundedLineup: (matchId: string, refresh = false) =>
    request<RealMatchGroundedLineupResponse>(
      `/api/real-matches/${encodeURIComponent(matchId)}/lineup-search`,
      {
        method: 'POST',
        body: JSON.stringify({ refresh }),
      }
    ),

  getAdminOverview: () => request<AdminOverviewResponse>('/api/admin/overview'),

  signup: (payload: { email: string; password: string; name: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  claimAdmin: (payload: { email: string; password: string; name: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSeries: () => request<{ series: SeriesInfo[] }>('/api/series'),

  getMatches: (filters?: { status?: MatchStatus | 'all'; format?: MatchFormat | 'all'; seriesId?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.format && filters.format !== 'all') params.set('format', filters.format);
    if (filters?.seriesId && filters.seriesId !== 'all') params.set('seriesId', filters.seriesId);
    const qs = params.toString();
    return request<{ matches: MatchListItem[] }>(`/api/matches${qs ? `?${qs}` : ''}`);
  },

  getMatch: (matchId: string) =>
    request<{
      match: MatchInfo;
      scorecard: MatchScorecard;
      inningsSummaries: InningsSummaryAI[];
      connectedFans: number;
    }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getMatchAnalytics: (matchId: string) =>
    request<{ analytics: MatchAnalytics }>(`/api/matches/${encodeURIComponent(matchId)}/analytics`),

  getBallsSince: (matchId: string, since: number) =>
    request<{ balls: BallEvent[]; latestSeq: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(since)}`
    ),

  getPredictions: (matchId: string) =>
    request<{
      predictions: PredictionRecord[];
      nextPredictableInnings: 1 | 2;
      nextPredictableOver: number;
      totalPredictionsCount: number;
    }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`),

  submitPrediction: (matchId: string, payload: { innings: 1 | 2; over: number; bucket: PredictionBucket }) =>
    request<{ prediction: PredictionRecord; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  askMatch: (matchId: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    matchId: string,
    payload: {
      action: 'step' | 'start' | 'stop' | 'reset' | 'four' | 'six' | 'wicket' | 'wide' | 'noball';
      intervalMs?: number;
    }
  ) =>
    request<{ ok: boolean; action: string; match: MatchInfo; scorecard?: MatchScorecard; ball?: BallEvent | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
};
