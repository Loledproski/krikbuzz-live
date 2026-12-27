import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  ExtraType,
  HeadToHeadSummary,
  MatchFormat,
  MatchStatus,
  PredictionBucket,
  SeriesStanding,
  TeamRoster,
  UserRole,
  VenueDetails,
  WicketType,
} from '../shared/types.ts';
import type {
  RealMatchCapabilities,
  RealMatchCitation,
  RealMatchFormat,
  RealMatchPhase,
  RealMatchQuotaInfo,
  RealMatchScore,
  RealMatchSource,
  RealMatchTeamInfo,
} from '../shared/realMatchTypes.ts';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').unique(), // Firebase Auth UID (null for email/password API contract accounts)
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  role: text('role').$type<UserRole>().notNull().default('fan'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const series = pgTable('series', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  format: text('format').$type<MatchFormat>().notNull(),
  season: text('season').notNull(),
  standingsJson: jsonb('standings_json').$type<SeriesStanding[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const matches = pgTable(
  'matches',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    category: text('category').$type<'demo' | 'simulated' | 'real'>().notNull().default('simulated'),
    seriesId: text('series_id').references(() => series.id, { onDelete: 'set null' }),
    seriesName: text('series_name'),
    matchNumber: text('match_number'),
    format: text('format').$type<MatchFormat>().notNull(),
    venue: text('venue').notNull(),
    city: text('city').notNull(),
    scheduledAt: text('scheduled_at'),
    dayNumber: integer('day_number'),
    sessionLabel: text('session_label'),
    totalOvers: integer('total_overs').notNull(),
    maxInnings: integer('max_innings').notNull().default(2),
    status: text('status').$type<MatchStatus>().notNull(),
    teamsJson: jsonb('teams_json').$type<[TeamRoster, TeamRoster]>().notNull(),
    toss: text('toss').notNull(),
    currentInnings: integer('current_innings').notNull().default(1),
    target: integer('target'),
    resultText: text('result_text'),
    simulatorRunning: boolean('simulator_running').notNull().default(false),
    simulatorIntervalMs: integer('simulator_interval_ms').notNull().default(2800),
    loopCount: integer('loop_count').notNull().default(1),
    lastSeq: integer('last_seq').notNull().default(0),
    venueDetailsJson: jsonb('venue_details_json').$type<VenueDetails | null>(),
    headToHeadJson: jsonb('head_to_head_json').$type<HeadToHeadSummary | null>(),
    isDemoLoop: boolean('is_demo_loop').notNull().default(false),
    startedAt: text('started_at').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('matches_status_idx').on(table.status),
    index('matches_category_idx').on(table.category),
  ]
);

export const innings = pgTable(
  'innings',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    battingTeamCode: text('batting_team_code').notNull(),
    battingTeamName: text('batting_team_name').notNull(),
    bowlingTeamCode: text('bowling_team_code').notNull(),
    bowlingTeamName: text('bowling_team_name').notNull(),
    runs: integer('runs').notNull().default(0),
    wickets: integer('wickets').notNull().default(0),
    legalBalls: integer('legal_balls').notNull().default(0),
    completed: boolean('completed').notNull().default(false),
    extrasJson: jsonb('extras_json')
      .$type<{ total: number; wides: number; noBalls: number; byes: number; legByes: number }>()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('innings_match_num_uidx').on(table.matchId, table.inningsNumber)]
);

export const players = pgTable(
  'players',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    teamCode: text('team_code').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    battingStyle: text('batting_style').notNull(),
    bowlingStyle: text('bowling_style').notNull(),
    isCaptain: boolean('is_captain').notNull().default(false),
    isKeeper: boolean('is_keeper').notNull().default(false),
    age: integer('age').notNull(),
    matchesPlayed: integer('matches_played').notNull().default(0),
    careerRuns: integer('career_runs').notNull().default(0),
    careerAvg: real('career_avg').notNull().default(0),
    careerSr: real('career_sr').notNull().default(0),
    careerWickets: integer('career_wickets').notNull().default(0),
    careerEcon: real('career_econ').notNull().default(0),
  },
  (table) => [
    uniqueIndex('players_match_team_name_uidx').on(table.matchId, table.teamCode, table.name),
  ]
);

export const balls = pgTable(
  'balls',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(),
    ballInOver: integer('ball_in_over').notNull(),
    overNotation: text('over_notation').notNull(),
    isLegal: boolean('is_legal').notNull(),
    batter: text('batter').notNull(),
    nonStriker: text('non_striker').notNull(),
    bowler: text('bowler').notNull(),
    runsBatter: integer('runs_batter').notNull().default(0),
    runsExtras: integer('runs_extras').notNull().default(0),
    extraType: text('extra_type').$type<ExtraType>().notNull().default('none'),
    totalRuns: integer('total_runs').notNull().default(0),
    isWicket: boolean('is_wicket').notNull().default(false),
    wicketType: text('wicket_type').$type<WicketType | null>(),
    dismissedBatter: text('dismissed_batter'),
    fielder: text('fielder'),
    eventLabel: text('event_label').notNull(),
    scoreAfterJson: jsonb('score_after_json')
      .$type<{ runs: number; wickets: number; overs: string; legalBalls: number; runRate: number }>()
      .notNull(),
    factText: text('fact_text').notNull(),
    commentary: text('commentary'),
    commentaryStatus: text('commentary_status')
      .$type<'pending' | 'ready' | 'error'>()
      .notNull()
      .default('pending'),
    timestamp: text('timestamp').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('balls_match_seq_uidx').on(table.matchId, table.seq),
    index('balls_match_innings_over_idx').on(table.matchId, table.inningsNumber, table.overNumber),
  ]
);

export const predictions = pgTable(
  'predictions',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userName: text('user_name').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(),
    bucket: text('bucket').$type<PredictionBucket>().notNull(),
    status: text('status').$type<'pending' | 'scored'>().notNull().default('pending'),
    actualRuns: integer('actual_runs'),
    actualBucket: text('actual_bucket').$type<PredictionBucket | null>(),
    pointsAwarded: integer('points_awarded').notNull().default(0),
    createdAt: text('created_at').notNull(),
    scoredAt: text('scored_at'),
  },
  (table) => [
    uniqueIndex('predictions_user_match_inn_over_uidx').on(
      table.matchId,
      table.userId,
      table.inningsNumber,
      table.overNumber
    ),
    index('predictions_match_status_idx').on(table.matchId, table.status),
  ]
);

export const predictionScores = pgTable(
  'prediction_scores',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userName: text('user_name').notNull(),
    points: integer('points').notNull().default(0),
    exactHits: integer('exact_hits').notNull().default(0),
    closeHits: integer('close_hits').notNull().default(0),
    misses: integer('misses').notNull().default(0),
    totalPredictions: integer('total_predictions').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('prediction_scores_match_user_uidx').on(table.matchId, table.userId),
    index('prediction_scores_match_points_idx').on(table.matchId, table.points),
  ]
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userName: text('user_name').notNull(),
    role: text('role').$type<UserRole>().notNull().default('fan'),
    text: text('text').notNull(),
    timestamp: text('timestamp').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('chat_messages_match_created_idx').on(table.matchId, table.createdAt)]
);

export const inningsSummaries = pgTable(
  'innings_summaries',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    teamName: text('team_name').notNull(),
    scoreLine: text('score_line').notNull(),
    summary: text('summary').notNull(),
    highlightsJson: jsonb('highlights_json').$type<string[]>().notNull(),
    generatedAt: text('generated_at').notNull(),
  },
  (table) => [
    uniqueIndex('innings_summaries_match_inn_uidx').on(table.matchId, table.inningsNumber),
  ]
);

export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Real-world cricket matches (strictly separated from simulated demo tables)
export const realMatches = pgTable(
  'real_matches',
  {
    id: text('id').primaryKey(),
    source: text('source').$type<RealMatchSource>().notNull(),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    seriesName: text('series_name'),
    matchType: text('match_type').$type<RealMatchFormat>().notNull().default('unknown'),
    phase: text('phase').$type<RealMatchPhase>().notNull().default('upcoming'),
    statusText: text('status_text').notNull(),
    venue: text('venue'),
    matchDate: text('match_date'),
    dateTimeGmt: text('date_time_gmt'),
    matchStarted: boolean('match_started').notNull().default(false),
    matchEnded: boolean('match_ended').notNull().default(false),
    teamsJson: jsonb('teams_json').$type<RealMatchTeamInfo[]>().notNull(),
    scoresJson: jsonb('scores_json').$type<RealMatchScore[]>().notNull(),
    capabilitiesJson: jsonb('capabilities_json').$type<RealMatchCapabilities | null>(),
    summaryCommentary: text('summary_commentary'),
    citationsJson: jsonb('citations_json').$type<RealMatchCitation[]>().notNull(),
    rawPayloadJson: jsonb('raw_payload_json').$type<unknown>().notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('real_matches_phase_idx').on(table.phase),
    index('real_matches_source_idx').on(table.source),
  ]
);

export const realMatchSyncState = pgTable('real_match_sync_state', {
  source: text('source').$type<RealMatchSource>().primaryKey(),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastError: text('last_error'),
  quotaInfoJson: jsonb('quota_info_json').$type<RealMatchQuotaInfo | null>(),
  matchCount: integer('match_count').notNull().default(0),
  cooldownUntil: timestamp('cooldown_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const realMatchCommentary = pgTable('real_match_commentary', {
  realMatchId: text('real_match_id')
    .primaryKey()
    .references(() => realMatches.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  citationsJson: jsonb('citations_json').$type<RealMatchCitation[]>().notNull(),
  sourceModel: text('source_model').notNull(),
  generatedAt: timestamp('generated_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  predictions: many(predictions),
  predictionScores: many(predictionScores),
  chatMessages: many(chatMessages),
}));

export const matchesRelations = relations(matches, ({ one, many }) => ({
  series: one(series, {
    fields: [matches.seriesId],
    references: [series.id],
  }),
  innings: many(innings),
  players: many(players),
  balls: many(balls),
  predictions: many(predictions),
  predictionScores: many(predictionScores),
  chatMessages: many(chatMessages),
  inningsSummaries: many(inningsSummaries),
}));
