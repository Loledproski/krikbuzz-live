import crypto from 'node:crypto';
import {
  computeInningsScorecard,
  computeLeaderboard,
  computeMatchScorecard,
  createDemoMatchInfo,
  formatOvers,
  getBattingTeamIndex,
  getRunsBucket,
  scorePredictionBucket,
} from '../shared/cricketEngine';
import { buildRosterProfiles, createAdditionalMatches } from '../shared/cricketCatalog';
import {
  buildBotPredictionsForOver,
  isBotAllowedForMatch,
  pickBotReactionForBall,
  type BotChatState,
} from '../shared/demoBots';
import type {
  BallEvent,
  ChatMessage,
  ExtraType,
  InningsNumber,
  InningsSummaryAI,
  MatchInfo,
  WicketType,
} from '../shared/types';
import { matchBus } from './pubsub';
import { store } from './store';

export type SimulateForceEvent = 'four' | 'six' | 'wicket' | 'wide' | 'noball';

const LIVE_MATCH_IDS = ['demo'] as const;

interface MatchLoopState {
  timer: NodeJS.Timeout | null;
  inningsBreakTicks: number;
  completedTicks: number;
}

class MultiMatchSimulator {
  private states = new Map<string, MatchLoopState>();
  private demoBotState: BotChatState = { lastBotSeq: 0, turnIndex: 0 };

  private getState(matchId: string): MatchLoopState {
    let st = this.states.get(matchId);
    if (!st) {
      st = { timer: null, inningsBreakTicks: 0, completedTicks: 0 };
      this.states.set(matchId, st);
    }
    return st;
  }

  start(): void {
    for (const matchId of LIVE_MATCH_IDS) {
      const match = store.getMatch(matchId);
      if (!match) continue;
      match.simulatorRunning = true;

      // Seed a lively initial few overs on brand-new demo database
      if (matchId === 'demo' && store.getBalls('demo').length === 0) {
        for (let i = 0; i < 14; i += 1) {
          this.stepInternal('demo', undefined, true);
        }
      }

      if (isBotAllowedForMatch(matchId)) {
        this.ensureDemoBotPredictions(matchId, true);
      }

      const defaultInterval = matchId === 'demo' ? 2800 : 3600;
      this.scheduleNext(matchId, match.simulatorIntervalMs || defaultInterval);
    }
  }

  private ensureDemoBotPredictions(matchId: string, silent = false): void {
    if (!isBotAllowedForMatch(matchId)) return;
    const match = store.getMatch(matchId);
    if (!match) return;
    const balls = store.getBalls(matchId);
    const scorecard = computeMatchScorecard(match, balls);
    if (scorecard.status === 'completed') return;
    const existing = store.getPredictions(matchId);
    const activeInn = scorecard.innings.find((i) => i.innings === scorecard.currentInnings);
    const nextPreds = buildBotPredictionsForOver({
      matchId,
      innings: scorecard.nextPredictableInnings,
      over: scorecard.nextPredictableOver,
      existingPredictions: existing,
      currentRunRate: activeInn?.runRate ?? 8.0,
      nowIso: new Date().toISOString(),
    });
    if (nextPreds.length > 0) {
      for (const p of nextPreds) {
        store.addPrediction(matchId, p);
      }
      if (!silent) {
        matchBus.publish(matchId, {
          type: 'leaderboard',
          matchId,
          leaderboard: computeLeaderboard(store.getPredictions(matchId)),
        });
      }
    }
  }

  stop(matchId?: string): void {
    const targets = matchId ? [matchId] : [...this.states.keys()];
    for (const id of targets) {
      const st = this.getState(id);
      if (st.timer) {
        clearTimeout(st.timer);
        st.timer = null;
      }
      if (store.getMatch(id)) {
        store.updateMatch(id, { simulatorRunning: false });
      }
    }
  }

  resume(intervalMs?: number, matchId = 'demo'): MatchInfo | undefined {
    const match = store.getMatch(matchId);
    if (!match) return undefined;
    const nextInterval = intervalMs
      ? Math.max(800, Math.min(10000, Math.floor(intervalMs)))
      : match.simulatorIntervalMs;
    store.updateMatch(matchId, { simulatorRunning: true, simulatorIntervalMs: nextInterval });
    this.scheduleNext(matchId, nextInterval);
    return store.getMatch(matchId);
  }

  private scheduleNext(matchId: string, delayMs: number): void {
    const st = this.getState(matchId);
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      const match = store.getMatch(matchId);
      if (!match || !match.simulatorRunning) return;
      this.stepInternal(matchId);
      this.scheduleNext(matchId, match.simulatorIntervalMs || delayMs);
    }, delayMs);
  }

  private publishHubTick(matchId: string, lastBallLabel: string | null): void {
    const match = store.getMatch(matchId);
    if (!match) return;
    const balls = store.getBalls(matchId);
    const scorecard = computeMatchScorecard(match, balls);
    matchBus.publish('hub', {
      type: 'hub_tick',
      matchId: 'hub',
      tick: {
        matchId,
        status: scorecard.status,
        lastSeq: scorecard.lastSeq,
        resultText: scorecard.resultText,
        scorecard,
        lastBallLabel,
      },
    });
  }

  resetDemoMatch(): { match: MatchInfo; ball: BallEvent | null } {
    return this.resetLiveMatch('demo');
  }

  resetLiveMatch(matchId: string): { match: MatchInfo; ball: BallEvent | null } {
    const prev = store.getMatch(matchId);
    const nextLoop = (prev?.loopCount ?? 0) + 1;
    const st = this.getState(matchId);
    st.inningsBreakTicks = 0;
    st.completedTicks = 0;

    let fresh: MatchInfo;
    let initialBalls: BallEvent[] = [];

    if (matchId === 'demo') {
      fresh = createDemoMatchInfo(new Date().toISOString(), nextLoop);
      fresh.teams = [
        {
          ...fresh.teams[0],
          playerProfiles: buildRosterProfiles(fresh.teams[0], 'demo-mum'),
        },
        {
          ...fresh.teams[1],
          playerProfiles: buildRosterProfiles(fresh.teams[1], 'demo-che'),
        },
      ];
      fresh.simulatorRunning = prev?.simulatorRunning ?? true;
      fresh.simulatorIntervalMs = prev?.simulatorIntervalMs ?? 2800;
    } else {
      const extra = createAdditionalMatches(matchId === 'odi-live' ? { odiLoopCount: nextLoop } : undefined);
      const seedMatch = extra.matches.find((m) => m.id === matchId);
      if (!seedMatch) {
        return this.resetLiveMatch('demo');
      }
      fresh = {
        ...seedMatch,
        loopCount: nextLoop,
        isDemoLoop: seedMatch.isDemoLoop,
        simulatorRunning: seedMatch.isDemoLoop ? (prev?.simulatorRunning ?? true) : false,
        simulatorIntervalMs: prev?.simulatorIntervalMs ?? seedMatch.simulatorIntervalMs,
      };
      initialBalls = extra.ballsByMatch[matchId] ?? [];
    }

    store.resetMatchData(matchId, fresh, initialBalls);
    if (isBotAllowedForMatch(matchId)) {
      this.demoBotState = { lastBotSeq: 0, turnIndex: 0 };
      this.ensureDemoBotPredictions(matchId, true);
    }
    const scorecard = computeMatchScorecard(fresh, initialBalls);
    matchBus.publish(matchId, {
      type: 'match_reset',
      matchId,
      match: fresh,
      scorecard,
    });
    if (isBotAllowedForMatch(matchId)) {
      matchBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard: computeLeaderboard(store.getPredictions(matchId)),
      });
    }
    this.publishHubTick(matchId, initialBalls[initialBalls.length - 1]?.eventLabel ?? null);
    return { match: fresh, ball: null };
  }

  stepBall(matchId = 'demo', forceEvent?: SimulateForceEvent): BallEvent | null {
    return this.stepInternal(matchId, forceEvent, false);
  }

  private stepInternal(
    matchId: string,
    forceEvent?: SimulateForceEvent,
    silentSeed = false
  ): BallEvent | null {
    const match = store.getMatch(matchId);
    if (!match) return null;
    if (match.status === 'upcoming') return null;

    const st = this.getState(matchId);
    const allBalls = store.getBalls(matchId);
    const scorecardBefore = computeMatchScorecard(match, allBalls);
    const maxInnings: 2 | 4 = match.maxInnings ?? (match.format === 'Test' ? 4 : 2);

    // Handle match end loop (pause briefly so fans can read the result, then start fresh match for demo loop only)
    if (scorecardBefore.status === 'completed') {
      if (!match.isDemoLoop && matchId !== 'demo') {
        return null;
      }
      if (forceEvent) {
        this.resetLiveMatch(matchId);
        return this.stepInternal(matchId, forceEvent, silentSeed);
      }
      st.completedTicks += 1;
      if (st.completedTicks >= 4) {
        this.resetLiveMatch(matchId);
      }
      return null;
    }

    // Handle innings break pause before advancing to next innings
    const currentInnBefore = scorecardBefore.innings.find((i) => i.innings === match.currentInnings);
    const shouldAdvanceInnings =
      scorecardBefore.status === 'innings_break' ||
      (currentInnBefore?.completed && match.currentInnings < maxInnings);

    if (shouldAdvanceInnings) {
      st.inningsBreakTicks += 1;
      if (st.inningsBreakTicks >= 2 || forceEvent) {
        st.inningsBreakTicks = 0;
        const nextInnings = Math.min(maxInnings, match.currentInnings + 1) as InningsNumber;
        let nextTarget: number | null = match.target;
        if (match.format !== 'Test' && nextInnings === 2) {
          const inn1 = scorecardBefore.innings.find((i) => i.innings === 1);
          nextTarget = (inn1?.runs ?? 0) + 1;
        } else if (match.format === 'Test' && nextInnings === 4) {
          const inn1 = scorecardBefore.innings.find((i) => i.innings === 1)?.runs ?? 0;
          const inn2 = scorecardBefore.innings.find((i) => i.innings === 2)?.runs ?? 0;
          const inn3 = scorecardBefore.innings.find((i) => i.innings === 3)?.runs ?? 0;
          nextTarget = Math.max(1, inn1 + inn3 - inn2 + 1);
        }
        store.updateMatch(matchId, {
          currentInnings: nextInnings,
          target: nextTarget,
          status: 'live',
        });
      } else {
        if (match.status !== 'innings_break') {
          store.updateMatch(matchId, { status: 'innings_break' });
          this.publishHubTick(matchId, null);
        }
        return null;
      }
    }

    const activeMatch = store.getMatch(matchId)!;
    const currentInnings: InningsNumber = activeMatch.currentInnings;
    const batIdx = getBattingTeamIndex(currentInnings);
    const battingTeam = activeMatch.teams[batIdx];
    const bowlingTeam = activeMatch.teams[batIdx === 0 ? 1 : 0];
    const innBalls = allBalls.filter((b) => b.innings === currentInnings);
    const innScore = computeInningsScorecard(activeMatch, allBalls, currentInnings);

    // Determine batters currently at crease
    const usedBatters = new Set(innScore.batters.map((b) => b.name));
    const lastInnBall = innBalls[innBalls.length - 1] ?? null;

    let striker = battingTeam.players[0];
    let nonStriker = battingTeam.players[1];

    if (lastInnBall) {
      const byeOrLegByeRuns =
        lastInnBall.extraType === 'bye' || lastInnBall.extraType === 'legbye'
          ? lastInnBall.runsExtras
          : 0;
      const rotated = (lastInnBall.runsBatter + byeOrLegByeRuns) % 2 === 1;
      const prevOverEnded = lastInnBall.isLegal && lastInnBall.ballInOver === 6;
      const swapped = rotated !== prevOverEnded;

      if (lastInnBall.isWicket) {
        const outName = lastInnBall.dismissedBatter ?? lastInnBall.batter;
        const survivor = outName === lastInnBall.batter ? lastInnBall.nonStriker : lastInnBall.batter;
        const nextBatter =
          battingTeam.players.find((p) => !usedBatters.has(p)) ??
          battingTeam.players[battingTeam.players.length - 1];
        if (prevOverEnded) {
          striker = survivor;
          nonStriker = nextBatter;
        } else {
          striker = nextBatter;
          nonStriker = survivor;
        }
      } else {
        striker = swapped ? lastInnBall.nonStriker : lastInnBall.batter;
        nonStriker = swapped ? lastInnBall.batter : lastInnBall.nonStriker;
      }
    }

    const completedOvers = Math.floor(innScore.legalBalls / 6);
    const ballsInCurrentOver = innScore.legalBalls % 6;
    const overNumber = completedOvers + 1;
    const bowlerIndex = completedOvers % bowlingTeam.bowlers.length;
    const bowler = bowlingTeam.bowlers[bowlerIndex];

    // Pick format-aware delivery outcome
    let isLegal = true;
    let runsBatter = 0;
    let runsExtras = 0;
    let extraType: ExtraType = 'none';
    let isWicket = false;
    let wicketType: WicketType | null = null;
    let dismissedBatter: string | null = null;
    let fielder: string | null = null;

    const wicketTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'caught_behind', 'stumped', 'run_out'];
    const pickFielder = () => bowlingTeam.players[Math.floor(Math.random() * bowlingTeam.players.length)];

    if (forceEvent === 'four') {
      runsBatter = 4;
    } else if (forceEvent === 'six') {
      runsBatter = 6;
    } else if (forceEvent === 'wicket') {
      isWicket = true;
      wicketType = wicketTypes[Math.floor(Math.random() * 4)];
      dismissedBatter = striker;
      fielder = wicketType === 'caught' || wicketType === 'caught_behind' ? pickFielder() : null;
    } else if (forceEvent === 'wide') {
      isLegal = false;
      extraType = 'wide';
      runsExtras = 1;
    } else if (forceEvent === 'noball') {
      isLegal = false;
      extraType = 'noball';
      runsExtras = 1;
      runsBatter = Math.random() < 0.35 ? 4 : 1;
    } else {
      const r = Math.random();
      if (activeMatch.format === 'Test') {
        if (r < 0.56) runsBatter = 0;
        else if (r < 0.78) runsBatter = 1;
        else if (r < 0.85) runsBatter = 2;
        else if (r < 0.865) runsBatter = 3;
        else if (r < 0.945) runsBatter = 4;
        else if (r < 0.955) runsBatter = 6;
        else if (r < 0.985) {
          isWicket = true;
          wicketType = wicketTypes[Math.floor(Math.random() * 5)];
          dismissedBatter = striker;
          fielder =
            wicketType === 'caught' || wicketType === 'caught_behind' || wicketType === 'stumped'
              ? pickFielder()
              : null;
        } else {
          extraType = Math.random() < 0.5 ? 'bye' : 'legbye';
          runsExtras = 1;
        }
      } else if (activeMatch.format === 'ODI') {
        if (r < 0.38) runsBatter = 0;
        else if (r < 0.71) runsBatter = 1;
        else if (r < 0.80) runsBatter = 2;
        else if (r < 0.82) runsBatter = 3;
        else if (r < 0.90) runsBatter = 4;
        else if (r < 0.93) runsBatter = 6;
        else if (r < 0.965) {
          isWicket = true;
          wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
          dismissedBatter = wicketType === 'run_out' && Math.random() < 0.3 ? nonStriker : striker;
          fielder =
            wicketType === 'caught' || wicketType === 'caught_behind' || wicketType === 'stumped' || wicketType === 'run_out'
              ? pickFielder()
              : null;
        } else if (r < 0.985) {
          isLegal = false;
          extraType = 'wide';
          runsExtras = 1;
        } else {
          extraType = Math.random() < 0.5 ? 'bye' : 'legbye';
          runsExtras = 1;
        }
      } else {
        // T20 distribution
        if (r < 0.24) runsBatter = 0;
        else if (r < 0.56) runsBatter = 1;
        else if (r < 0.68) runsBatter = 2;
        else if (r < 0.70) runsBatter = 3;
        else if (r < 0.81) runsBatter = 4;
        else if (r < 0.87) runsBatter = 6;
        else if (r < 0.925) {
          isWicket = true;
          wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
          dismissedBatter = wicketType === 'run_out' && Math.random() < 0.3 ? nonStriker : striker;
          fielder =
            wicketType === 'caught' || wicketType === 'caught_behind' || wicketType === 'stumped' || wicketType === 'run_out'
              ? pickFielder()
              : null;
        } else if (r < 0.96) {
          isLegal = false;
          extraType = 'wide';
          runsExtras = 1;
        } else if (r < 0.98) {
          isLegal = false;
          extraType = 'noball';
          runsExtras = 1;
          runsBatter = Math.random() < 0.5 ? 0 : Math.random() < 0.6 ? 1 : 4;
        } else {
          extraType = Math.random() < 0.5 ? 'bye' : 'legbye';
          runsExtras = 1;
        }
      }
    }

    // Outcomes play out naturally so either team can win randomly.

    const totalRuns = runsBatter + runsExtras;
    const nextLegalBalls = innScore.legalBalls + (isLegal ? 1 : 0);
    const nextBallInOver = isLegal ? ballsInCurrentOver + 1 : Math.min(6, ballsInCurrentOver + 1);
    const overNotation = formatOvers(nextLegalBalls);
    const nextRuns = innScore.runs + totalRuns;
    const nextWickets = innScore.wickets + (isWicket ? 1 : 0);
    const nextRunRate = nextLegalBalls > 0 ? Number(((nextRuns * 6) / nextLegalBalls).toFixed(2)) : 0;

    let eventLabel = String(totalRuns);
    if (isWicket) eventLabel = 'W';
    else if (extraType === 'wide') eventLabel = runsExtras > 1 ? `${runsExtras}WD` : 'WD';
    else if (extraType === 'noball') eventLabel = runsBatter > 0 ? `NB+${runsBatter}` : 'NB';
    else if (extraType === 'bye') eventLabel = `${runsExtras}B`;
    else if (extraType === 'legbye') eventLabel = `${runsExtras}LB`;

    const factText = this.buildFactText({
      bowler,
      batter: striker,
      runsBatter,
      runsExtras,
      extraType,
      isWicket,
      wicketType,
      dismissedBatter,
      fielder,
      overNotation,
    });

    const isDemo = matchId === 'demo';
    const seq = (activeMatch.lastSeq ?? 0) + 1;
    const ball: BallEvent = {
      id: `ball-${matchId}-${activeMatch.loopCount}-${seq}-${crypto.randomBytes(3).toString('hex')}`,
      matchId,
      seq,
      innings: currentInnings,
      over: overNumber,
      ballInOver: nextBallInOver,
      overNotation,
      isLegal,
      batter: striker,
      nonStriker,
      bowler,
      runsBatter,
      runsExtras,
      extraType,
      totalRuns,
      isWicket,
      wicketType,
      dismissedBatter,
      fielder,
      eventLabel,
      scoreAfter: {
        runs: nextRuns,
        wickets: nextWickets,
        overs: overNotation,
        legalBalls: nextLegalBalls,
        runRate: nextRunRate,
      },
      factText,
      commentary: factText,
      commentaryStatus: 'ready',
      timestamp: new Date().toISOString(),
    };

    store.appendBall(matchId, ball);
    const updatedBalls = store.getBalls(matchId);
    const updatedScorecard = computeMatchScorecard(activeMatch, updatedBalls);

    // Check Test match 4th-innings completion
    let computedStatus = updatedScorecard.status;
    let computedResult = updatedScorecard.resultText;
    if (activeMatch.format === 'Test' && currentInnings === 4 && activeMatch.target !== null) {
      const inn4 = updatedScorecard.innings.find((i) => i.innings === 4);
      if (inn4) {
        if (inn4.runs >= activeMatch.target) {
          computedStatus = 'completed';
          computedResult = `${activeMatch.teams[1].shortName} won by ${10 - inn4.wickets} wickets`;
        } else if (inn4.completed) {
          computedStatus = 'completed';
          computedResult = `${activeMatch.teams[0].shortName} won by ${Math.max(1, activeMatch.target - 1 - inn4.runs)} runs`;
        }
      }
    }

    if (
      computedStatus !== activeMatch.status ||
      updatedScorecard.target !== activeMatch.target ||
      computedResult !== activeMatch.resultText
    ) {
      store.updateMatch(matchId, {
        status: computedStatus,
        target: updatedScorecard.target,
        resultText: computedResult,
      });
      updatedScorecard.status = computedStatus;
      updatedScorecard.resultText = computedResult;
    }

    // Broadcast live ball IMMEDIATELY (< 5ms after generation)
    if (!silentSeed) {
      matchBus.publish(matchId, {
        type: 'ball',
        matchId,
        seq: ball.seq,
        ball,
        scorecard: updatedScorecard,
      });
      this.publishHubTick(matchId, ball.eventLabel);
    }

    // Score predictions for limited-overs / innings 1 & 2
    const overCompleted = isLegal && nextBallInOver === 6;
    const activeInnAfter = updatedScorecard.innings.find((i) => i.innings === currentInnings);
    const inningsEnded = activeInnAfter?.completed ?? false;
    if ((overCompleted || inningsEnded) && (currentInnings === 1 || currentInnings === 2)) {
      this.scoreCompletedOver(matchId, currentInnings, overNumber, silentSeed);
      if (isBotAllowedForMatch(matchId)) {
        this.ensureDemoBotPredictions(matchId, silentSeed);
      }
    }

    // Quiet Demo Arena bot chat reactions ONLY on matchId === 'demo' (4s, 6s, wickets)
    if (!silentSeed && isBotAllowedForMatch(matchId)) {
      const reaction = pickBotReactionForBall(matchId, ball, activeMatch, this.demoBotState);
      if (reaction) {
        this.demoBotState = reaction.nextState;
        const botMsg: ChatMessage = {
          id: `chat-bot-${matchId}-${ball.seq}-${crypto.randomBytes(2).toString('hex')}`,
          matchId,
          userId: reaction.bot.id,
          userName: reaction.bot.name,
          role: 'bot',
          isBot: true,
          text: reaction.text,
          timestamp: new Date().toISOString(),
        };
        store.appendChatMessage(matchId, botMsg);
        matchBus.publish(matchId, {
          type: 'chat',
          matchId,
          message: botMsg,
        });
      }
    }

    // Emit instant deterministic innings summary on demo match (preserves Gemini quota for user-triggered lookups)
    if (!silentSeed && isDemo && inningsEnded && activeInnAfter) {
      const scoreLine = `${activeInnAfter.runs}/${activeInnAfter.wickets} (${activeInnAfter.overs} ov, CRR ${activeInnAfter.runRate})`;
      const topBatter = [...activeInnAfter.batters].sort((a, b) => b.runs - a.runs)[0];
      const topBowler = [...activeInnAfter.bowlers].sort((a, b) =>
        b.wickets !== a.wickets ? b.wickets - a.wickets : a.runs - b.runs
      )[0];
      const summary: InningsSummaryAI = {
        matchId: activeMatch.id,
        innings: activeInnAfter.innings,
        teamName: activeInnAfter.battingTeam,
        scoreLine,
        summary: `${activeInnAfter.battingTeam} finished on ${scoreLine}.`,
        highlights: [
          topBatter
            ? `${topBatter.name} top-scored with ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
            : `${activeInnAfter.battingTeam} posted ${scoreLine}.`,
          topBowler
            ? `${topBowler.name} returned figures of ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs.`
            : `Extras contributed ${activeInnAfter.extras.total} runs.`,
          `The innings included ${activeInnAfter.wickets} wickets and ${activeInnAfter.extras.total} extras across ${activeInnAfter.overs} overs.`,
        ],
        generatedAt: new Date().toISOString(),
      };
      store.saveInningsSummary(matchId, summary);
      matchBus.publish(matchId, {
        type: 'innings_summary',
        matchId,
        summary,
      });
    }

    // Broadcast ready commentary event (already saved atomically in the initial balls INSERT)
    if (!silentSeed && isDemo) {
      matchBus.publish(matchId, {
        type: 'commentary',
        matchId,
        seq: ball.seq,
        commentary: ball.factText,
        status: 'ready',
      });
    }

    return ball;
  }

  private scoreCompletedOver(
    matchId: string,
    innings: 1 | 2,
    over: number,
    silentSeed: boolean
  ): void {
    const balls = store.getBalls(matchId);
    const overRuns = balls
      .filter((b) => b.innings === innings && b.over === over)
      .reduce((sum, b) => sum + b.totalRuns, 0);

    const predictions = store.getPredictions(matchId);
    let anyScored = false;
    const now = new Date().toISOString();

    for (const pred of predictions) {
      if (pred.status === 'pending' && pred.innings === innings && pred.over === over) {
        const res = scorePredictionBucket(pred.bucket, overRuns);
        pred.status = 'scored';
        pred.actualRuns = overRuns;
        pred.actualBucket = res.actualBucket;
        pred.pointsAwarded = res.points;
        pred.scoredAt = now;
        anyScored = true;
      }
    }

    if (anyScored) {
      store.persistPredictions();
      if (!silentSeed) {
        matchBus.publish(matchId, {
          type: 'leaderboard',
          matchId,
          leaderboard: computeLeaderboard(predictions),
          scoredOver: {
            innings,
            over,
            actualRuns: overRuns,
            actualBucket: getRunsBucket(overRuns),
          },
        });
      }
    }
  }

  private buildFactText(p: {
    bowler: string;
    batter: string;
    runsBatter: number;
    runsExtras: number;
    extraType: ExtraType;
    isWicket: boolean;
    wicketType: WicketType | null;
    dismissedBatter: string | null;
    fielder: string | null;
    overNotation: string;
  }): string {
    if (p.isWicket) {
      const victim = p.dismissedBatter ?? p.batter;
      if (p.wicketType === 'bowled') return `WICKET! ${p.bowler} bowls ${victim}.`;
      if (p.wicketType === 'lbw') return `WICKET! ${p.bowler} traps ${victim} LBW.`;
      if (p.wicketType === 'run_out') return `WICKET! ${victim} is run out by ${p.fielder ?? 'the field'}.`;
      if (p.wicketType === 'stumped') return `WICKET! ${victim} stumped by ${p.fielder ?? 'keeper'} off ${p.bowler}.`;
      return `WICKET! ${victim} caught by ${p.fielder ?? 'the field'} off ${p.bowler}.`;
    }
    if (p.extraType === 'wide') return `Wide ball from ${p.bowler}, ${p.runsExtras} extra run.`;
    if (p.extraType === 'noball') {
      return p.runsBatter > 0
        ? `No ball from ${p.bowler}, ${p.batter} takes ${p.runsBatter} off the free hit delivery.`
        : `No ball from ${p.bowler}, 1 extra run.`;
    }
    if (p.extraType === 'bye') return `${p.runsExtras} bye taken off ${p.bowler}.`;
    if (p.extraType === 'legbye') return `${p.runsExtras} leg bye off ${p.bowler}.`;
    if (p.runsBatter === 6) return `SIX! ${p.batter} clears the rope off ${p.bowler}.`;
    if (p.runsBatter === 4) return `FOUR! ${p.batter} finds the boundary off ${p.bowler}.`;
    if (p.runsBatter === 0) return `Dot ball, ${p.bowler} to ${p.batter}.`;
    return `${p.batter} scores ${p.runsBatter} run${p.runsBatter === 1 ? '' : 's'} off ${p.bowler}.`;
  }
}

export const simulator = new MultiMatchSimulator();
