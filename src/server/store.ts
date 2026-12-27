import { and, asc, desc, eq } from 'drizzle-orm';
import { db, formatPostgresError, isPostgresConfigured, isTransientPostgresError } from '../db/index.ts';
import {
  appMeta,
  balls as ballsTable,
  chatMessages as chatTable,
  innings as inningsTable,
  inningsSummaries as summariesTable,
  matches as matchesTable,
  players as playersTable,
  predictionScores as scoresTable,
  predictions as predictionsTable,
  series as seriesTable,
  users as usersTable,
} from '../db/schema.ts';
import {
  buildRosterProfiles,
  createAdditionalMatches,
  SERIES_SEED,
} from '../shared/cricketCatalog.ts';
import {
  computeInningsScorecard,
  computeLeaderboard,
  createDemoMatchInfo,
} from '../shared/cricketEngine.ts';
import { DEMO_BOT_PROFILES, isBotUserId } from '../shared/demoBots.ts';
import type {
  BallEvent,
  ChatMessage,
  InningsNumber,
  InningsSummaryAI,
  MatchInfo,
  PredictionRecord,
  PublicUser,
  SeriesInfo,
  UserRole,
} from '../shared/types.ts';

export interface StoredUser {
  id: string;
  uid: string | null;
  email: string;
  name: string;
  passwordHash: string | null;
  role: UserRole;
  createdAt: string;
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function enrichDemoMatch(demo: MatchInfo): MatchInfo {
  const fresh = createDemoMatchInfo(demo.startedAt, demo.loopCount);
  const teamBBase = {
    ...demo.teams[1],
    code: fresh.teams[1].code,
    name: fresh.teams[1].name,
    shortName: fresh.teams[1].shortName,
    color: fresh.teams[1].color,
    recentForm: fresh.teams[1].recentForm,
  };
  const hasStaleBlrProfiles =
    !demo.teams[1].playerProfiles ||
    demo.teams[1].playerProfiles.length === 0 ||
    demo.teams[1].playerProfiles.some((p) => p.teamCode !== fresh.teams[1].code);
  const enrichedTeams: MatchInfo['teams'] = [
    {
      ...demo.teams[0],
      recentForm: demo.teams[0].recentForm ?? fresh.teams[0].recentForm,
      playerProfiles:
        demo.teams[0].playerProfiles && demo.teams[0].playerProfiles.length > 0
          ? demo.teams[0].playerProfiles
          : buildRosterProfiles(demo.teams[0], 'demo-mum'),
    },
    {
      ...teamBBase,
      playerProfiles: hasStaleBlrProfiles
        ? buildRosterProfiles(teamBBase, 'demo-che')
        : demo.teams[1].playerProfiles,
    },
  ];
  return {
    ...fresh,
    ...demo,
    title: fresh.title,
    seriesId: demo.seriesId ?? fresh.seriesId,
    seriesName: demo.seriesName ?? fresh.seriesName,
    matchNumber: demo.matchNumber ?? fresh.matchNumber,
    maxInnings: demo.maxInnings ?? 2,
    isDemoLoop: true,
    simulatorRunning: demo.simulatorRunning ?? true,
    venueDetails: demo.venueDetails ?? fresh.venueDetails,
    headToHead: fresh.headToHead,
    teams: enrichedTeams,
  };
}

function rowToMatchInfo(r: typeof matchesTable.$inferSelect): MatchInfo {
  return {
    id: r.id,
    title: r.title,
    seriesId: r.seriesId ?? undefined,
    seriesName: r.seriesName ?? undefined,
    matchNumber: r.matchNumber ?? undefined,
    format: r.format,
    venue: r.venue,
    city: r.city,
    scheduledAt: r.scheduledAt ?? undefined,
    dayNumber: r.dayNumber ?? undefined,
    sessionLabel: r.sessionLabel ?? undefined,
    totalOvers: r.totalOvers,
    maxInnings: (r.maxInnings === 4 ? 4 : 2) as 2 | 4,
    status: r.status,
    teams: r.teamsJson,
    toss: r.toss,
    currentInnings: Math.min(4, Math.max(1, r.currentInnings)) as InningsNumber,
    target: r.target ?? null,
    resultText: r.resultText ?? null,
    startedAt: r.startedAt,
    updatedAt: r.updatedAt.toISOString(),
    simulatorRunning: r.simulatorRunning,
    simulatorIntervalMs: r.simulatorIntervalMs,
    loopCount: r.loopCount,
    lastSeq: r.lastSeq,
    venueDetails: r.venueDetailsJson ?? undefined,
    headToHead: r.headToHeadJson ?? undefined,
    isDemoLoop: r.isDemoLoop,
  };
}

function rowToBallEvent(r: typeof ballsTable.$inferSelect): BallEvent {
  return {
    id: r.id,
    matchId: r.matchId,
    seq: r.seq,
    innings: Math.min(4, Math.max(1, r.inningsNumber)) as InningsNumber,
    over: r.overNumber,
    ballInOver: r.ballInOver,
    overNotation: r.overNotation,
    isLegal: r.isLegal,
    batter: r.batter,
    nonStriker: r.nonStriker,
    bowler: r.bowler,
    runsBatter: r.runsBatter,
    runsExtras: r.runsExtras,
    extraType: r.extraType,
    totalRuns: r.totalRuns,
    isWicket: r.isWicket,
    wicketType: r.wicketType ?? null,
    dismissedBatter: r.dismissedBatter ?? null,
    fielder: r.fielder ?? null,
    eventLabel: r.eventLabel,
    scoreAfter: r.scoreAfterJson,
    factText: r.factText,
    commentary: r.commentary ?? null,
    commentaryStatus: r.commentaryStatus,
    timestamp: r.timestamp,
  };
}

function rowToPrediction(r: typeof predictionsTable.$inferSelect): PredictionRecord {
  return {
    id: r.id,
    matchId: r.matchId,
    userId: r.userId,
    userName: r.userName,
    innings: (r.inningsNumber === 2 ? 2 : 1) as 1 | 2,
    over: r.overNumber,
    bucket: r.bucket,
    status: r.status,
    actualRuns: r.actualRuns ?? null,
    actualBucket: r.actualBucket ?? null,
    pointsAwarded: r.pointsAwarded,
    createdAt: r.createdAt,
    scoredAt: r.scoredAt ?? null,
  };
}

function rowToChat(r: typeof chatTable.$inferSelect): ChatMessage {
  return {
    id: r.id,
    matchId: r.matchId,
    userId: r.userId,
    userName: r.userName,
    role: r.role,
    isBot: r.role === 'bot' || isBotUserId(r.userId),
    text: r.text,
    timestamp: r.timestamp,
  };
}

function rowToSummary(r: typeof summariesTable.$inferSelect): InningsSummaryAI {
  return {
    matchId: r.matchId,
    innings: Math.min(4, Math.max(1, r.inningsNumber)) as InningsNumber,
    teamName: r.teamName,
    scoreLine: r.scoreLine,
    summary: r.summary,
    highlights: r.highlightsJson,
    generatedAt: r.generatedAt,
  };
}

function rowToUser(r: typeof usersTable.$inferSelect): StoredUser {
  return {
    id: r.id,
    uid: r.uid ?? null,
    email: r.email,
    name: r.name,
    passwordHash: r.passwordHash ?? null,
    role: r.role,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * PostgreSQL-backed MatchStore with a synchronized in-memory read cache
 * for sub-millisecond 50+ client WebSocket fan-out.
 * All writes are durably persisted to Cloud SQL PostgreSQL via Drizzle ORM.
 */
class MatchStore {
  private users: StoredUser[] = [];
  private series: SeriesInfo[] = [];
  private matches: MatchInfo[] = [];
  private ballsByMatch: Record<string, BallEvent[]> = {};
  private predictionsByMatch: Record<string, PredictionRecord[]> = {};
  private chatByMatch: Record<string, ChatMessage[]> = {};
  private inningsSummariesByMatch: Record<string, InningsSummaryAI[]> = {};
  private adminClaimed = false;
  private pgReady = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor() {
    // Seed local memory structure synchronously so module load never blocks or probes DB.
    this.seedMemoryDefaults();
  }

  private seedMemoryDefaults(): void {
    this.series = SERIES_SEED.map((s) => ({
      ...s,
      standings: s.standings.map((r) => ({ ...r })),
    }));
    const demo = enrichDemoMatch(createDemoMatchInfo());
    const extra = createAdditionalMatches();
    this.matches = [demo, ...extra.matches];
    this.ballsByMatch = { [demo.id]: [], ...extra.ballsByMatch };
    for (const m of this.matches) {
      this.predictionsByMatch[m.id] = [];
      this.chatByMatch[m.id] = [];
      this.inningsSummariesByMatch[m.id] = [];
      const b = this.ballsByMatch[m.id] ?? [];
      m.lastSeq = b.length > 0 ? b[b.length - 1].seq : 0;
    }
    const nowIso = new Date().toISOString();
    for (const bot of DEMO_BOT_PROFILES) {
      if (!this.users.some((u) => u.id === bot.id)) {
        this.users.push({
          id: bot.id,
          uid: null,
          email: bot.email,
          name: bot.name,
          passwordHash: null,
          role: 'bot',
          createdAt: nowIso,
        });
      }
    }
  }

  isDatabaseConnected(): boolean {
    return this.pgReady;
  }

  private enqueueWrite(label: string, fn: () => Promise<void>): void {
    if (!this.pgReady) return;
    this.writeQueue = this.writeQueue
      .then(async () => {
        const delays = [400, 1000];
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= delays.length; attempt += 1) {
          try {
            await fn();
            return;
          } catch (err) {
            lastErr = err;
            if (!isTransientPostgresError(err) || attempt === delays.length) {
              throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          }
        }
        throw lastErr;
      })
      .catch((err) => {
        if (isTransientPostgresError(err)) {
          console.warn(`[db write:${label}] Transient connection drop:`, formatPostgresError(err));
          return;
        }
        console.error(`[db write:${label}]`, formatPostgresError(err));
      });
  }

  /**
   * Loads existing records from Cloud SQL PostgreSQL (and seeds catalog rows if empty).
   * Called once during server bootstrap (never at module import time).
   */
  async initialize(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.initializeInternal();
    return this.initPromise;
  }

  private async initializeInternal(): Promise<void> {
    if (!isPostgresConfigured()) {
      console.warn('[store] SQL_* env vars not set; running with in-memory store only.');
      return;
    }

    try {
      // Load existing users & meta
      const [dbUsers, dbMeta, dbSeries, dbMatches] = await Promise.all([
        db.select().from(usersTable),
        db.select().from(appMeta),
        db.select().from(seriesTable),
        db.select().from(matchesTable),
      ]);

      this.pgReady = true;
      this.users = dbUsers.map(rowToUser);
      for (const bot of DEMO_BOT_PROFILES) {
        if (!this.users.some((u) => u.id === bot.id)) {
          await db
            .insert(usersTable)
            .values({
              id: bot.id,
              uid: null,
              email: bot.email,
              name: bot.name,
              passwordHash: null,
              role: 'bot',
            })
            .onConflictDoNothing();
          this.users.push({
            id: bot.id,
            uid: null,
            email: bot.email,
            name: bot.name,
            passwordHash: null,
            role: 'bot',
            createdAt: new Date().toISOString(),
          });
        }
      }
      this.adminClaimed =
        dbMeta.some((m) => m.key === 'adminClaimed' && m.value === 'true') ||
        this.users.some((u) => u.role === 'admin');

      // Seed missing series rows
      const existingSeriesIds = new Set(dbSeries.map((s) => s.id));
      for (const s of SERIES_SEED) {
        if (!existingSeriesIds.has(s.id)) {
          await db
            .insert(seriesTable)
            .values({
              id: s.id,
              name: s.name,
              shortName: s.shortName,
              format: s.format,
              season: s.season,
              standingsJson: s.standings,
            })
            .onConflictDoNothing();
        }
      }
      const loadedSeries = await db.select().from(seriesTable);
      this.series = loadedSeries.map((s) => ({
        id: s.id,
        name: s.name,
        shortName: s.shortName,
        format: s.format,
        season: s.season,
        standings: s.standingsJson,
      }));

      // Prepare catalog matches to ensure all simulated matches + demo exist in DB
      const demoDefault = enrichDemoMatch(createDemoMatchInfo());
      const extra = createAdditionalMatches();
      const catalogMatches = [demoDefault, ...extra.matches];
      const existingMatchIds = new Set(dbMatches.map((m) => m.id));

      for (const m of catalogMatches) {
        const existingRow = dbMatches.find((r) => r.id === m.id);
        const needsOdiCompletionMigration =
          m.id === 'odi-live' &&
          existingRow &&
          (existingRow.status !== 'completed' ||
            existingRow.isDemoLoop ||
            existingRow.simulatorRunning ||
            !existingRow.resultText ||
            !/^India won by \d+ runs?$/.test(existingRow.resultText));

        if (!existingMatchIds.has(m.id) || needsOdiCompletionMigration) {
          if (needsOdiCompletionMigration) {
            await db.transaction(async (tx) => {
              await tx.delete(ballsTable).where(eq(ballsTable.matchId, m.id));
              await tx.delete(predictionsTable).where(eq(predictionsTable.matchId, m.id));
              await tx.delete(scoresTable).where(eq(scoresTable.matchId, m.id));
              await tx.delete(summariesTable).where(eq(summariesTable.matchId, m.id));
              await tx.delete(inningsTable).where(eq(inningsTable.matchId, m.id));
            });
          }
          await this.upsertMatchRow(m);
          await this.seedPlayersForMatch(m);
          const seedBalls = extra.ballsByMatch[m.id] ?? [];
          if (seedBalls.length > 0) {
            await this.bulkInsertBalls(m.id, seedBalls);
            await this.syncInningsRows(m, seedBalls);
          }
        }
      }

      // Reload full persisted state into cache
      const [allMatches, allBalls, allPreds, allChats, allSummaries] = await Promise.all([
        db.select().from(matchesTable),
        db.select().from(ballsTable).orderBy(asc(ballsTable.seq)),
        db.select().from(predictionsTable),
        db.select().from(chatTable).orderBy(asc(chatTable.createdAt)),
        db.select().from(summariesTable),
      ]);

      this.matches = allMatches.map((r) => {
        const info = rowToMatchInfo(r);
        return info.id === 'demo' ? enrichDemoMatch(info) : info;
      });
      // Keep demo at index 0
      const dIdx = this.matches.findIndex((m) => m.id === 'demo');
      if (dIdx > 0) {
        const [demoObj] = this.matches.splice(dIdx, 1);
        this.matches.unshift(demoObj);
      }

      this.ballsByMatch = {};
      this.predictionsByMatch = {};
      this.chatByMatch = {};
      this.inningsSummariesByMatch = {};

      for (const m of this.matches) {
        this.ballsByMatch[m.id] = [];
        this.predictionsByMatch[m.id] = [];
        this.chatByMatch[m.id] = [];
        this.inningsSummariesByMatch[m.id] = [];
      }

      for (const b of allBalls) {
        const evt = rowToBallEvent(b);
        if (evt.commentaryStatus === 'pending' && !evt.commentary) {
          evt.commentary = evt.factText;
          evt.commentaryStatus = 'ready';
        }
        (this.ballsByMatch[evt.matchId] ??= []).push(evt);
      }

      for (const p of allPreds) {
        const rec = rowToPrediction(p);
        (this.predictionsByMatch[rec.matchId] ??= []).push(rec);
      }

      for (const c of allChats) {
        const msg = rowToChat(c);
        (this.chatByMatch[msg.matchId] ??= []).push(msg);
      }

      for (const s of allSummaries) {
        const sum = rowToSummary(s);
        (this.inningsSummariesByMatch[sum.matchId] ??= []).push(sum);
      }

      for (const m of this.matches) {
        const mb = this.ballsByMatch[m.id] ?? [];
        m.lastSeq = mb.length > 0 ? mb[mb.length - 1].seq : 0;
        if (m.id === 'demo') {
          m.simulatorRunning = true;
          m.isDemoLoop = true;
        } else if (m.status === 'completed') {
          m.simulatorRunning = false;
          m.isDemoLoop = false;
        }
      }

      console.log(
        `[store] PostgreSQL ready: ${this.matches.length} matches, ${allBalls.length} balls, ${this.users.length} users`
      );
    } catch (error) {
      console.error('[store] PostgreSQL initialization failed; falling back safely to memory cache:', error);
      this.pgReady = false;
    }
  }

  private async upsertMatchRow(m: MatchInfo): Promise<void> {
    const category: 'demo' | 'simulated' | 'real' = m.id === 'demo' ? 'demo' : 'simulated';
    await db
      .insert(matchesTable)
      .values({
        id: m.id,
        title: m.title,
        category,
        seriesId: m.seriesId ?? null,
        seriesName: m.seriesName ?? null,
        matchNumber: m.matchNumber ?? null,
        format: m.format,
        venue: m.venue,
        city: m.city,
        scheduledAt: m.scheduledAt ?? null,
        dayNumber: m.dayNumber ?? null,
        sessionLabel: m.sessionLabel ?? null,
        totalOvers: m.totalOvers,
        maxInnings: m.maxInnings ?? (m.format === 'Test' ? 4 : 2),
        status: m.status,
        teamsJson: m.teams,
        toss: m.toss,
        currentInnings: m.currentInnings,
        target: m.target,
        resultText: m.resultText,
        simulatorRunning: m.simulatorRunning,
        simulatorIntervalMs: m.simulatorIntervalMs,
        loopCount: m.loopCount,
        lastSeq: m.lastSeq,
        venueDetailsJson: m.venueDetails ?? null,
        headToHeadJson: m.headToHead ?? null,
        isDemoLoop: Boolean(m.isDemoLoop),
        startedAt: m.startedAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: matchesTable.id,
        set: {
          status: m.status,
          currentInnings: m.currentInnings,
          target: m.target,
          resultText: m.resultText,
          simulatorRunning: m.simulatorRunning,
          simulatorIntervalMs: m.simulatorIntervalMs,
          loopCount: m.loopCount,
          lastSeq: m.lastSeq,
          isDemoLoop: Boolean(m.isDemoLoop),
          updatedAt: new Date(),
        },
      });
  }

  private async seedPlayersForMatch(m: MatchInfo): Promise<void> {
    const rows: Array<typeof playersTable.$inferInsert> = [];
    for (const team of m.teams) {
      const profiles = team.playerProfiles ?? [];
      for (const p of profiles) {
        rows.push({
          id: `${m.id}:${team.code}:${p.name}`.toLowerCase().replace(/\s+/g, '-'),
          matchId: m.id,
          teamCode: team.code,
          name: p.name,
          role: p.role,
          battingStyle: p.battingStyle,
          bowlingStyle: p.bowlingStyle,
          isCaptain: Boolean(p.isCaptain),
          isKeeper: Boolean(p.isKeeper),
          age: p.age,
          matchesPlayed: p.matches,
          careerRuns: p.careerRuns,
          careerAvg: p.careerAvg,
          careerSr: p.careerSR,
          careerWickets: p.careerWickets,
          careerEcon: p.careerEcon,
        });
      }
    }
    if (rows.length > 0) {
      await db.insert(playersTable).values(rows).onConflictDoNothing();
    }
  }

  private async bulkInsertBalls(matchId: string, list: BallEvent[]): Promise<void> {
    const chunkSize = 200;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize).map((b) => ({
        id: b.id,
        matchId,
        seq: b.seq,
        inningsNumber: b.innings,
        overNumber: b.over,
        ballInOver: b.ballInOver,
        overNotation: b.overNotation,
        isLegal: b.isLegal,
        batter: b.batter,
        nonStriker: b.nonStriker,
        bowler: b.bowler,
        runsBatter: b.runsBatter,
        runsExtras: b.runsExtras,
        extraType: b.extraType,
        totalRuns: b.totalRuns,
        isWicket: b.isWicket,
        wicketType: b.wicketType,
        dismissedBatter: b.dismissedBatter,
        fielder: b.fielder,
        eventLabel: b.eventLabel,
        scoreAfterJson: b.scoreAfter,
        factText: b.factText,
        commentary: b.commentary,
        commentaryStatus: b.commentaryStatus,
        timestamp: b.timestamp,
      }));
      await db.insert(ballsTable).values(chunk).onConflictDoNothing();
    }
  }

  private async syncInningsRows(match: MatchInfo, allBalls: BallEvent[]): Promise<void> {
    const innNums = new Set<InningsNumber>([1]);
    for (const b of allBalls) innNums.add(b.innings);
    for (const num of innNums) {
      const sc = computeInningsScorecard(match, allBalls, num);
      await db
        .insert(inningsTable)
        .values({
          id: `${match.id}:inn:${num}`,
          matchId: match.id,
          inningsNumber: num,
          battingTeamCode: sc.battingCode,
          battingTeamName: sc.battingTeam,
          bowlingTeamCode: sc.bowlingCode,
          bowlingTeamName: sc.bowlingTeam,
          runs: sc.runs,
          wickets: sc.wickets,
          legalBalls: sc.legalBalls,
          completed: sc.completed,
          extrasJson: sc.extras,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [inningsTable.matchId, inningsTable.inningsNumber],
          set: {
            runs: sc.runs,
            wickets: sc.wickets,
            legalBalls: sc.legalBalls,
            completed: sc.completed,
            extrasJson: sc.extras,
            updatedAt: new Date(),
          },
        });
    }
  }

  private async syncPredictionScores(matchId: string): Promise<void> {
    const preds = this.predictionsByMatch[matchId] ?? [];
    const board = computeLeaderboard(preds);
    for (const row of board) {
      await db
        .insert(scoresTable)
        .values({
          id: `${matchId}:${row.userId}`,
          matchId,
          userId: row.userId,
          userName: row.name,
          points: row.points,
          exactHits: row.exactHits,
          closeHits: row.closeHits,
          misses: row.misses,
          totalPredictions: row.totalPredictions,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [scoresTable.matchId, scoresTable.userId],
          set: {
            userName: row.name,
            points: row.points,
            exactHits: row.exactHits,
            closeHits: row.closeHits,
            misses: row.misses,
            totalPredictions: row.totalPredictions,
            updatedAt: new Date(),
          },
        });
    }
  }

  // --- Users & Auth ---
  findUserByEmail(email: string): StoredUser | undefined {
    const norm = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === norm);
  }

  findUserById(id: string): StoredUser | undefined {
    return this.users.find((u) => u.id === id);
  }

  findUserByUid(uid: string): StoredUser | undefined {
    return this.users.find((u) => u.uid === uid);
  }

  createUser(user: StoredUser): StoredUser {
    this.users.push(user);
    if (this.pgReady) {
      this.enqueueWrite('createUser', async () => {
        await db
          .insert(usersTable)
          .values({
            id: user.id,
            uid: user.uid,
            email: user.email,
            name: user.name,
            passwordHash: user.passwordHash,
            role: user.role,
          })
          .onConflictDoNothing();
      });
    }
    return user;
  }

  async upsertFirebaseUser(params: { uid: string; email: string; name: string }): Promise<StoredUser> {
    const emailNorm = params.email.trim().toLowerCase();
    const existingByUid = this.findUserByUid(params.uid);
    const existingByEmail = this.findUserByEmail(emailNorm);

    if (this.pgReady) {
      try {
        if (existingByEmail && !existingByEmail.uid) {
          const updated = await db
            .update(usersTable)
            .set({ uid: params.uid, name: params.name || existingByEmail.name, updatedAt: new Date() })
            .where(eq(usersTable.id, existingByEmail.id))
            .returning();
          const u = rowToUser(updated[0]);
          const idx = this.users.findIndex((x) => x.id === u.id);
          if (idx >= 0) this.users[idx] = u;
          return u;
        }
        const rows = await db
          .insert(usersTable)
          .values({
            id: existingByUid?.id ?? `fb-${params.uid}`,
            uid: params.uid,
            email: emailNorm,
            name: params.name || emailNorm.split('@')[0],
            passwordHash: null,
            role: existingByUid?.role ?? 'fan',
          })
          .onConflictDoUpdate({
            target: usersTable.uid,
            set: {
              email: emailNorm,
              name: params.name || emailNorm.split('@')[0],
              updatedAt: new Date(),
            },
          })
          .returning();
        const u = rowToUser(rows[0]);
        const idx = this.users.findIndex((x) => x.id === u.id);
        if (idx >= 0) this.users[idx] = u;
        else this.users.push(u);
        return u;
      } catch (error) {
        console.error('[store] Firebase user upsert failed:', error);
        throw new Error('Failed to sync user account.', { cause: error });
      }
    }

    if (existingByUid) return existingByUid;
    if (existingByEmail) {
      existingByEmail.uid = params.uid;
      return existingByEmail;
    }
    const created: StoredUser = {
      id: `fb-${params.uid}`,
      uid: params.uid,
      email: emailNorm,
      name: params.name || emailNorm.split('@')[0],
      passwordHash: null,
      role: 'fan',
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return created;
  }

  isAdminClaimed(): boolean {
    return this.adminClaimed || this.users.some((u) => u.role === 'admin');
  }

  markAdminClaimed(): void {
    this.adminClaimed = true;
    this.enqueueWrite('markAdminClaimed', async () => {
      await db
        .insert(appMeta)
        .values({ key: 'adminClaimed', value: 'true', updatedAt: new Date() })
        .onConflictDoUpdate({
          target: appMeta.key,
          set: { value: 'true', updatedAt: new Date() },
        });
    });
  }

  updateUser(id: string, patch: Partial<StoredUser>): StoredUser | undefined {
    const user = this.findUserById(id);
    if (!user) return undefined;
    Object.assign(user, patch);
    this.enqueueWrite('updateUser', async () => {
      await db
        .update(usersTable)
        .set({
          name: user.name,
          role: user.role,
          passwordHash: user.passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(usersTable.id, id));
    });
    return user;
  }

  // --- Series ---
  listSeries(): SeriesInfo[] {
    return this.series.map((s) => ({
      ...s,
      standings: s.standings.map((r) => ({ ...r })),
    }));
  }

  getSeries(seriesId: string): SeriesInfo | undefined {
    const s = this.series.find((x) => x.id === seriesId);
    if (!s) return undefined;
    return { ...s, standings: s.standings.map((r) => ({ ...r })) };
  }

  // --- Matches ---
  listMatches(): MatchInfo[] {
    return this.matches.map((m) => ({ ...m }));
  }

  getMatch(matchId: string): MatchInfo | undefined {
    return this.matches.find((m) => m.id === matchId);
  }

  updateMatch(matchId: string, patch: Partial<MatchInfo>): MatchInfo | undefined {
    const match = this.getMatch(matchId);
    if (!match) return undefined;
    Object.assign(match, patch, { updatedAt: new Date().toISOString() });
    this.enqueueWrite('updateMatch', async () => {
      await db
        .update(matchesTable)
        .set({
          status: match.status,
          currentInnings: match.currentInnings,
          target: match.target,
          resultText: match.resultText,
          simulatorRunning: match.simulatorRunning,
          simulatorIntervalMs: match.simulatorIntervalMs,
          loopCount: match.loopCount,
          lastSeq: match.lastSeq,
          isDemoLoop: Boolean(match.isDemoLoop),
          updatedAt: new Date(),
        })
        .where(eq(matchesTable.id, matchId));
    });
    return match;
  }

  // --- Balls ---
  getBalls(matchId: string): BallEvent[] {
    return this.ballsByMatch[matchId] ?? [];
  }

  getBallsSince(matchId: string, sinceSeq: number): BallEvent[] {
    const balls = this.ballsByMatch[matchId] ?? [];
    if (!Number.isFinite(sinceSeq) || sinceSeq <= 0) {
      return [...balls];
    }
    const result: BallEvent[] = [];
    for (let i = 0; i < balls.length; i += 1) {
      if (balls[i].seq > sinceSeq) {
        result.push(balls[i]);
      }
    }
    return result;
  }

  appendBall(matchId: string, ball: BallEvent): void {
    if (!this.ballsByMatch[matchId]) {
      this.ballsByMatch[matchId] = [];
    }
    this.ballsByMatch[matchId].push(ball);
    const match = this.getMatch(matchId);
    if (match) {
      match.lastSeq = ball.seq;
      match.updatedAt = ball.timestamp;
    }
    const snapshotMatch = match ? { ...match } : null;
    const allBalls = this.ballsByMatch[matchId];
    this.enqueueWrite('appendBall', async () => {
      await db.transaction(async (tx) => {
        await tx
          .insert(ballsTable)
          .values({
            id: ball.id,
            matchId,
            seq: ball.seq,
            inningsNumber: ball.innings,
            overNumber: ball.over,
            ballInOver: ball.ballInOver,
            overNotation: ball.overNotation,
            isLegal: ball.isLegal,
            batter: ball.batter,
            nonStriker: ball.nonStriker,
            bowler: ball.bowler,
            runsBatter: ball.runsBatter,
            runsExtras: ball.runsExtras,
            extraType: ball.extraType,
            totalRuns: ball.totalRuns,
            isWicket: ball.isWicket,
            wicketType: ball.wicketType,
            dismissedBatter: ball.dismissedBatter,
            fielder: ball.fielder,
            eventLabel: ball.eventLabel,
            scoreAfterJson: ball.scoreAfter,
            factText: ball.factText,
            commentary: ball.commentary,
            commentaryStatus: ball.commentaryStatus,
            timestamp: ball.timestamp,
          })
          .onConflictDoNothing();

        await tx
          .update(matchesTable)
          .set({ lastSeq: ball.seq, updatedAt: new Date() })
          .where(eq(matchesTable.id, matchId));
      });
      if (snapshotMatch && (ball.ballInOver === 6 || ball.isWicket || ball.seq % 3 === 0)) {
        await this.syncInningsRows(snapshotMatch, allBalls);
      }
    });
  }

  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    status: 'ready' | 'error'
  ): BallEvent | undefined {
    const balls = this.ballsByMatch[matchId];
    if (!balls) return undefined;
    const ball = balls.find((b) => b.seq === seq);
    if (!ball) return undefined;
    ball.commentary = commentary;
    ball.commentaryStatus = status;
    this.enqueueWrite('updateBallCommentary', async () => {
      await db
        .update(ballsTable)
        .set({ commentary, commentaryStatus: status })
        .where(and(eq(ballsTable.matchId, matchId), eq(ballsTable.seq, seq)));
    });
    return ball;
  }

  resetMatchData(matchId: string, nextMatch: MatchInfo, initialBalls: BallEvent[] = []): void {
    const idx = this.matches.findIndex((m) => m.id === matchId);
    if (idx >= 0) {
      this.matches[idx] = nextMatch;
    } else {
      this.matches.push(nextMatch);
    }
    this.ballsByMatch[matchId] = [...initialBalls];
    nextMatch.lastSeq = initialBalls.length > 0 ? initialBalls[initialBalls.length - 1].seq : 0;
    this.predictionsByMatch[matchId] = [];
    this.inningsSummariesByMatch[matchId] = [];
    const existingChat = this.chatByMatch[matchId] ?? [];
    this.chatByMatch[matchId] = existingChat.slice(-50);

    this.enqueueWrite('resetMatchData', async () => {
      await db.transaction(async (tx) => {
        await tx.delete(ballsTable).where(eq(ballsTable.matchId, matchId));
        await tx.delete(predictionsTable).where(eq(predictionsTable.matchId, matchId));
        await tx.delete(scoresTable).where(eq(scoresTable.matchId, matchId));
        await tx.delete(summariesTable).where(eq(summariesTable.matchId, matchId));
        await tx.delete(inningsTable).where(eq(inningsTable.matchId, matchId));
        await tx
          .update(matchesTable)
          .set({
            title: nextMatch.title,
            teamsJson: nextMatch.teams,
            headToHeadJson: nextMatch.headToHead ?? null,
            status: nextMatch.status,
            currentInnings: nextMatch.currentInnings,
            target: nextMatch.target,
            resultText: nextMatch.resultText,
            simulatorRunning: nextMatch.simulatorRunning,
            simulatorIntervalMs: nextMatch.simulatorIntervalMs,
            loopCount: nextMatch.loopCount,
            lastSeq: nextMatch.lastSeq,
            isDemoLoop: Boolean(nextMatch.isDemoLoop),
            startedAt: nextMatch.startedAt,
            updatedAt: new Date(),
          })
          .where(eq(matchesTable.id, matchId));
      });
      if (initialBalls.length > 0) {
        await this.bulkInsertBalls(matchId, initialBalls);
        await this.syncInningsRows(nextMatch, initialBalls);
      }
    });
  }

  // --- Predictions ---
  getPredictions(matchId: string): PredictionRecord[] {
    return this.predictionsByMatch[matchId] ?? [];
  }

  addPrediction(matchId: string, pred: PredictionRecord): void {
    if (!this.predictionsByMatch[matchId]) {
      this.predictionsByMatch[matchId] = [];
    }
    this.predictionsByMatch[matchId].push(pred);
    this.enqueueWrite('addPrediction', async () => {
      await db
        .insert(predictionsTable)
        .values({
          id: pred.id,
          matchId,
          userId: pred.userId,
          userName: pred.userName,
          inningsNumber: pred.innings,
          overNumber: pred.over,
          bucket: pred.bucket,
          status: pred.status,
          actualRuns: pred.actualRuns,
          actualBucket: pred.actualBucket,
          pointsAwarded: pred.pointsAwarded,
          createdAt: pred.createdAt,
          scoredAt: pred.scoredAt,
        })
        .onConflictDoNothing();
      await this.syncPredictionScores(matchId);
    });
  }

  persistPredictions(matchId?: string): void {
    const ids = matchId ? [matchId] : Object.keys(this.predictionsByMatch);
    this.enqueueWrite('persistPredictions', async () => {
      for (const id of ids) {
        const list = this.predictionsByMatch[id] ?? [];
        for (const p of list) {
          if (p.status === 'scored') {
            await db
              .update(predictionsTable)
              .set({
                status: p.status,
                actualRuns: p.actualRuns,
                actualBucket: p.actualBucket,
                pointsAwarded: p.pointsAwarded,
                scoredAt: p.scoredAt,
              })
              .where(eq(predictionsTable.id, p.id));
          }
        }
        await this.syncPredictionScores(id);
      }
    });
  }

  // --- Chat ---
  getChatMessages(matchId: string, limit = 80): ChatMessage[] {
    const msgs = this.chatByMatch[matchId] ?? [];
    return msgs.slice(-limit);
  }

  appendChatMessage(matchId: string, msg: ChatMessage): void {
    if (!this.chatByMatch[matchId]) {
      this.chatByMatch[matchId] = [];
    }
    this.chatByMatch[matchId].push(msg);
    if (this.chatByMatch[matchId].length > 500) {
      this.chatByMatch[matchId] = this.chatByMatch[matchId].slice(-500);
    }
    this.enqueueWrite('appendChatMessage', async () => {
      await db
        .insert(chatTable)
        .values({
          id: msg.id,
          matchId,
          userId: msg.userId,
          userName: msg.userName,
          role: msg.role,
          text: msg.text,
          timestamp: msg.timestamp,
        })
        .onConflictDoNothing();
    });
  }

  // --- Innings Summaries (G2) ---
  getInningsSummaries(matchId: string): InningsSummaryAI[] {
    return this.inningsSummariesByMatch[matchId] ?? [];
  }

  saveInningsSummary(matchId: string, summary: InningsSummaryAI): void {
    if (!this.inningsSummariesByMatch[matchId]) {
      this.inningsSummariesByMatch[matchId] = [];
    }
    const existingIdx = this.inningsSummariesByMatch[matchId].findIndex(
      (s) => s.innings === summary.innings
    );
    if (existingIdx >= 0) {
      this.inningsSummariesByMatch[matchId][existingIdx] = summary;
    } else {
      this.inningsSummariesByMatch[matchId].push(summary);
    }
    this.enqueueWrite('saveInningsSummary', async () => {
      await db
        .insert(summariesTable)
        .values({
          id: `${matchId}:sum:${summary.innings}`,
          matchId,
          inningsNumber: summary.innings,
          teamName: summary.teamName,
          scoreLine: summary.scoreLine,
          summary: summary.summary,
          highlightsJson: summary.highlights,
          generatedAt: summary.generatedAt,
        })
        .onConflictDoUpdate({
          target: [summariesTable.matchId, summariesTable.inningsNumber],
          set: {
            teamName: summary.teamName,
            scoreLine: summary.scoreLine,
            summary: summary.summary,
            highlightsJson: summary.highlights,
            generatedAt: summary.generatedAt,
          },
        });
    });
  }

  // --- Admin Diagnostics ---
  getStats(): {
    postgresConnected: boolean;
    totalUsers: number;
    totalMatches: number;
    totalBalls: number;
    totalPredictions: number;
    totalChatMessages: number;
  } {
    const totalBalls = Object.values(this.ballsByMatch).reduce((acc, l) => acc + l.length, 0);
    const totalPredictions = Object.values(this.predictionsByMatch).reduce(
      (acc, l) => acc + l.length,
      0
    );
    const totalChatMessages = Object.values(this.chatByMatch).reduce(
      (acc, l) => acc + l.length,
      0
    );
    return {
      postgresConnected: this.pgReady,
      totalUsers: this.users.length,
      totalMatches: this.matches.length,
      totalBalls,
      totalPredictions,
      totalChatMessages,
    };
  }
}

// Keep unused Drizzle imports lint-clean
void desc;

export const store = new MatchStore();
