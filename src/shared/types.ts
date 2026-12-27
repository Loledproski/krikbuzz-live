export type UserRole = 'fan' | 'admin' | 'bot';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type MatchFormat = 'T20' | 'ODI' | 'Test';
export type MatchStatus = 'live' | 'innings_break' | 'upcoming' | 'completed';
export type InningsNumber = 1 | 2 | 3 | 4;

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'caught_behind';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export type FormResult = 'W' | 'L' | 'D' | 'N';

export interface PlayerBio {
  name: string;
  teamCode: string;
  role: 'Batter' | 'Bowler' | 'All-rounder' | 'Wicketkeeper';
  battingStyle: string;
  bowlingStyle: string;
  isCaptain?: boolean;
  isKeeper?: boolean;
  age: number;
  matches: number;
  careerRuns: number;
  careerAvg: number;
  careerSR: number;
  careerWickets: number;
  careerEcon: number;
}

export interface TeamRoster {
  code: string;
  name: string;
  shortName: string;
  color: string;
  players: string[];
  bowlers: string[];
  recentForm?: FormResult[];
  playerProfiles?: PlayerBio[];
}

export interface VenueDetails {
  stadium: string;
  city: string;
  country: string;
  capacity: string;
  pitchType: string;
  avgFirstInningsScore: number;
  weather: string;
  umpires: [string, string, string];
}

export interface HeadToHeadMeeting {
  date: string;
  format: MatchFormat;
  venue: string;
  result: string;
  winnerCode: string | null;
}

export interface HeadToHeadSummary {
  totalMatches: number;
  teamAWins: number;
  teamBWins: number;
  drawsOrNoResult: number;
  recentMeetings: HeadToHeadMeeting[];
}

export interface SeriesStanding {
  position: number;
  teamCode: string;
  teamName: string;
  played: number;
  won: number;
  lost: number;
  drawnOrNR: number;
  points: number;
  netRunRate: string;
  form: FormResult[];
}

export interface SeriesInfo {
  id: string;
  name: string;
  shortName: string;
  format: MatchFormat;
  season: string;
  standings: SeriesStanding[];
}

export interface MatchInfo {
  id: string;
  title: string;
  seriesId?: string;
  seriesName?: string;
  matchNumber?: string;
  format: MatchFormat;
  venue: string;
  city: string;
  scheduledAt?: string;
  dayNumber?: number;
  sessionLabel?: string;
  totalOvers: number;
  maxInnings?: 2 | 4;
  status: MatchStatus;
  teams: [TeamRoster, TeamRoster];
  toss: string;
  currentInnings: InningsNumber;
  target: number | null;
  resultText: string | null;
  startedAt: string;
  updatedAt: string;
  simulatorRunning: boolean;
  simulatorIntervalMs: number;
  loopCount: number;
  lastSeq: number;
  venueDetails?: VenueDetails;
  headToHead?: HeadToHeadSummary;
  isDemoLoop?: boolean;
}

export interface BallEvent {
  id: string;
  matchId: string;
  seq: number;
  innings: InningsNumber;
  /** 1-indexed over number (over 1 contains legal balls 0.1..0.6) */
  over: number;
  /** 1-indexed legal ball index within the over (for extras, repeats current ball count) */
  ballInOver: number;
  /** Cricket notation, e.g. "0.1", "4.6", "12.3" */
  overNotation: string;
  isLegal: boolean;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedBatter: string | null;
  fielder: string | null;
  /** Short deterministic outcome label, e.g. "4", "6", "W", "1", "WD", "NB+4", "0" */
  eventLabel: string;
  /** Cumulative score right after this delivery */
  scoreAfter: {
    runs: number;
    wickets: number;
    overs: string;
    legalBalls: number;
    runRate: number;
  };
  /** Concise factual description generated deterministically from ball data */
  factText: string;
  /** One-line AI broadcast commentary, populated asynchronously after ball broadcast */
  commentary: string | null;
  commentaryStatus: 'pending' | 'ready' | 'error';
  timestamp: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  onStrike: boolean;
  isAtCrease: boolean;
  order: number;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
  dots: number;
  isCurrent: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  overs: string;
  batter: string;
  bowler: string;
  wicketType: WicketType;
}

export interface OverSummary {
  innings: InningsNumber;
  over: number;
  bowler: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  bucket: PredictionBucket;
  balls: Array<{
    seq: number;
    label: string;
    isWicket: boolean;
    runs: number;
    isLegal: boolean;
  }>;
}

export interface InningsScorecard {
  innings: InningsNumber;
  battingTeam: string;
  battingCode: string;
  bowlingTeam: string;
  bowlingCode: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStat[];
  bowlers: BowlerStat[];
  fallOfWickets: FallOfWicket[];
  oversList: OverSummary[];
  completed: boolean;
  currentPartnership: {
    runs: number;
    balls: number;
  };
}

export interface MatchScorecard {
  matchId: string;
  currentInnings: InningsNumber;
  innings: InningsScorecard[];
  target: number | null;
  requiredRuns: number | null;
  requiredRunRate: number | null;
  ballsRemaining: number | null;
  recentBalls: BallEvent[];
  currentStriker: string | null;
  currentNonStriker: string | null;
  currentBowler: string | null;
  currentOver: number;
  nextPredictableOver: number;
  nextPredictableInnings: 1 | 2;
  resultText: string | null;
  status: MatchStatus;
  lastSeq: number;
}

export interface ManhattanBar {
  innings: InningsNumber;
  over: number;
  runs: number;
  wickets: number;
  extras: number;
  bowler: string;
}

export interface WormPoint {
  over: number;
  runs: number;
  wickets: number;
  runRate: number;
}

export interface WormSeries {
  innings: InningsNumber;
  teamCode: string;
  teamName: string;
  color: string;
  points: WormPoint[];
}

export interface PhaseStat {
  phaseName: string;
  oversRange: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  runRate: number;
  dotPct: number;
  boundaryPct: number;
}

export interface PartnershipItem {
  wicketNumber: number;
  innings: InningsNumber;
  batterA: string;
  batterARuns: number;
  batterABalls: number;
  batterB: string;
  batterBRuns: number;
  batterBBalls: number;
  totalRuns: number;
  totalBalls: number;
  extras: number;
  active: boolean;
}

export interface TeamComparisonTotals {
  teamCode: string;
  teamName: string;
  runs: number;
  wicketsLost: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  dotBalls: number;
  extras: number;
  highestPartnership: number;
}

export interface MatchAnalytics {
  matchId: string;
  format: MatchFormat;
  manhattanByInnings: Array<{
    innings: InningsNumber;
    teamCode: string;
    teamName: string;
    bars: ManhattanBar[];
  }>;
  wormSeries: WormSeries[];
  phasesByInnings: Array<{
    innings: InningsNumber;
    teamCode: string;
    phases: PhaseStat[];
  }>;
  partnershipsByInnings: Array<{
    innings: InningsNumber;
    teamCode: string;
    partnerships: PartnershipItem[];
  }>;
  comparison: [TeamComparisonTotals, TeamComparisonTotals];
}

export interface InningsSummaryAI {
  matchId: string;
  innings: InningsNumber;
  teamName: string;
  scoreLine: string;
  summary: string;
  highlights: string[];
  generatedAt: string;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number;
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  isBot?: boolean;
  points: number;
  exactHits: number;
  closeHits: number;
  misses: number;
  totalPredictions: number;
  rank: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  role: UserRole;
  isBot?: boolean;
  text: string;
  timestamp: string;
}

export interface AskResponse {
  answer: string;
  grounded: boolean;
  refused: boolean;
  factsUsed: string[];
  question: string;
  answeredAt: string;
}

export interface HubTickPayload {
  matchId: string;
  status: MatchStatus;
  lastSeq: number;
  resultText: string | null;
  scorecard: MatchScorecard;
  lastBallLabel: string | null;
}

export type WSServerMessage =
  | {
      type: 'connected';
      matchId: string;
      latestSeq: number;
      replayedCount: number;
      connectedFans: number;
    }
  | {
      type: 'ball';
      matchId: string;
      seq: number;
      ball: BallEvent;
      scorecard?: MatchScorecard;
    }
  | {
      type: 'hub_tick';
      matchId: 'hub';
      tick: HubTickPayload;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
      status: 'ready' | 'error';
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
      scoredOver?: {
        innings: 1 | 2;
        over: number;
        actualRuns: number;
        actualBucket: PredictionBucket;
      };
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummaryAI;
    }
  | {
      type: 'match_reset';
      matchId: string;
      match: MatchInfo;
      scorecard: MatchScorecard;
    }
  | {
      type: 'match_status';
      matchId: string;
      match: MatchInfo;
    }
  | {
      type: 'presence';
      matchId: string;
      connectedFans: number;
    };
