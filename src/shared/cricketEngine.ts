import type {
  BallEvent,
  BatterStat,
  BowlerStat,
  FallOfWicket,
  InningsNumber,
  InningsScorecard,
  LeaderboardEntry,
  ManhattanBar,
  MatchAnalytics,
  MatchInfo,
  MatchScorecard,
  OverSummary,
  PartnershipItem,
  PhaseStat,
  PredictionBucket,
  PredictionRecord,
  TeamComparisonTotals,
  TeamRoster,
  WormPoint,
  WormSeries,
} from './types';

export const PREDICTION_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export const DEMO_TEAMS: [TeamRoster, TeamRoster] = [
  {
    code: 'MUM',
    name: 'Mumbai Strikers',
    shortName: 'Mumbai',
    color: '#0F6B46',
    recentForm: ['W', 'W', 'L', 'W', 'W'],
    players: [
      'Aarav Sharma',
      'Vikram Nair',
      'Rohan Kulkarni',
      'Siddharth Verma',
      'Kabir Deshmukh',
      'Devansh Patel',
      'Arjun Mehta',
      'Nikhil Rao',
      'Karan Joshi',
      'Pranav Iyer',
      'Varun Menon',
    ],
    bowlers: [
      'Pranav Iyer',
      'Varun Menon',
      'Karan Joshi',
      'Nikhil Rao',
      'Arjun Mehta',
    ],
  },
  {
    code: 'CHE',
    name: 'Chennai Kings',
    shortName: 'Chennai',
    color: '#D4A017',
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    players: [
      'Rishabh Gowda',
      'Aditya Reddy',
      'Shreyas Bhat',
      'Manish Hegde',
      'Tarun Shetty',
      'Vivek Krishnan',
      'Harshvardhan S',
      'Deepak Kumar',
      'Yashwanth M',
      'Sameer Khan',
      'Tejas Rao',
    ],
    bowlers: [
      'Sameer Khan',
      'Tejas Rao',
      'Yashwanth M',
      'Deepak Kumar',
      'Harshvardhan S',
    ],
  },
];

export function createDemoMatchInfo(now = new Date().toISOString(), loopCount = 1): MatchInfo {
  return {
    id: 'demo',
    title: 'Mumbai Strikers vs Chennai Kings',
    seriesId: 'premier-t20',
    seriesName: 'Premier T20 League',
    matchNumber: 'Match 18',
    format: 'T20',
    venue: 'Wankhede Broadcast Arena',
    city: 'Mumbai',
    scheduledAt: now,
    totalOvers: 20,
    maxInnings: 2,
    status: 'live',
    teams: DEMO_TEAMS,
    toss: 'Mumbai Strikers won the toss and elected to bat first',
    currentInnings: 1,
    target: null,
    resultText: null,
    startedAt: now,
    updatedAt: now,
    simulatorRunning: true,
    simulatorIntervalMs: 2800,
    loopCount,
    lastSeq: 0,
    isDemoLoop: true,
    venueDetails: {
      stadium: 'Wankhede Broadcast Arena',
      city: 'Mumbai',
      country: 'India',
      capacity: '33,108',
      pitchType: 'True bounce · Batting friendly with early seam swing',
      avgFirstInningsScore: 174,
      weather: '29°C · Clear evening · Light breeze',
      umpires: ['Nitin Menon', 'Paul Reiffel', 'Anil Chaudhary (TV)'],
    },
    headToHead: {
      totalMatches: 24,
      teamAWins: 14,
      teamBWins: 10,
      drawsOrNoResult: 0,
      recentMeetings: [
        { date: 'Apr 2026', format: 'T20', venue: 'Chennai', result: 'MUM won by 6 wickets', winnerCode: 'MUM' },
        { date: 'May 2025', format: 'T20', venue: 'Mumbai', result: 'CHE won by 11 runs', winnerCode: 'CHE' },
        { date: 'Apr 2025', format: 'T20', venue: 'Chennai', result: 'MUM won by 19 runs', winnerCode: 'MUM' },
        { date: 'Apr 2024', format: 'T20', venue: 'Mumbai', result: 'MUM won by 7 wickets', winnerCode: 'MUM' },
        { date: 'Mar 2024', format: 'T20', venue: 'Chennai', result: 'CHE won by 4 wickets', winnerCode: 'CHE' },
      ],
    },
  };
}

export interface DemoDeliveryOutcome {
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  extraType: 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
  isWicket: boolean;
  wicketType: 'caught' | 'bowled' | 'lbw' | 'caught_behind' | 'stumped' | 'run_out' | null;
  dismissedBatter: string | null;
  fielder: string | null;
}

export const FIRST_TEAM_WIN_MATCH_IDS = new Set<string>();

export function shouldGuaranteeFirstTeamWin(matchId: string): boolean {
  return FIRST_TEAM_WIN_MATCH_IDS.has(matchId);
}

/**
 * Legacy guard helper (disabled by default so live demo matches play out randomly).
 * Prevents a chasing team from tying or surpassing the target (keeps runs <= target - 2).
 */
export function applyDemoMumbaiWinGuard(params: {
  currentRuns: number;
  target: number;
  outcome: DemoDeliveryOutcome;
  striker: string;
  fielder: string | null;
  randomValue: number;
}): DemoDeliveryOutcome {
  const { currentRuns, target, outcome, striker, fielder, randomValue } = params;
  const maxAllowedTotal = Math.max(0, target - 2 - currentRuns);
  const deliveredRuns = outcome.runsBatter + outcome.runsExtras;

  // Slightly tighten scoring near the end while keeping the chase dramatic
  if (maxAllowedTotal <= 12 && !outcome.isWicket && outcome.runsBatter >= 4 && maxAllowedTotal > 0) {
    if (randomValue < 0.45) {
      return {
        isLegal: true,
        runsBatter: 0,
        runsExtras: 0,
        extraType: 'none',
        isWicket: true,
        wicketType: 'caught',
        dismissedBatter: striker,
        fielder,
      };
    }
    return {
      isLegal: true,
      runsBatter: 0,
      runsExtras: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      dismissedBatter: null,
      fielder: null,
    };
  }

  if (deliveredRuns <= maxAllowedTotal) {
    return outcome;
  }

  // Would tie or exceed target — convert into a dramatic dot ball or wicket
  if (!outcome.isWicket && randomValue < 0.35) {
    return {
      isLegal: true,
      runsBatter: 0,
      runsExtras: 0,
      extraType: 'none',
      isWicket: true,
      wicketType: randomValue < 0.18 ? 'caught' : 'bowled',
      dismissedBatter: striker,
      fielder: randomValue < 0.18 ? fielder : null,
    };
  }

  return {
    isLegal: true,
    runsBatter: 0,
    runsExtras: 0,
    extraType: 'none',
    isWicket: outcome.isWicket,
    wicketType: outcome.isWicket ? outcome.wicketType : null,
    dismissedBatter: outcome.isWicket ? (outcome.dismissedBatter ?? striker) : null,
    fielder: outcome.isWicket ? outcome.fielder : null,
  };
}

/**
 * Formats legal balls count into authentic cricket overs notation (e.g. 5 -> "0.5", 6 -> "1.0", 13 -> "2.1").
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return `${completedOvers}.${rem}`;
}

/**
 * Computes run rate from total runs and legal deliveries.
 */
export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/**
 * Computes strike rate from runs and balls faced.
 */
export function calculateStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 100) / balls).toFixed(1));
}

/**
 * Computes bowling economy rate from runs conceded and legal balls bowled.
 */
export function calculateEconomy(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/**
 * Maps total runs in an over to the required prediction bucket.
 */
export function getRunsBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Scores a prediction against actual runs in an over.
 * Exact bucket match: 10 pts
 * Adjacent bucket match: 3 pts
 * Otherwise: 0 pts
 */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number
): { points: number; actualBucket: PredictionBucket; outcome: 'exact' | 'close' | 'miss' } {
  const actualBucket = getRunsBucket(actualRuns);
  const pIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const aIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (pIdx === aIdx) {
    return { points: 10, actualBucket, outcome: 'exact' };
  }
  if (Math.abs(pIdx - aIdx) === 1) {
    return { points: 3, actualBucket, outcome: 'close' };
  }
  return { points: 0, actualBucket, outcome: 'miss' };
}

/**
 * Returns true if the requested (innings, over) has already started or passed.
 * Over is 1-indexed (over 1 starts when ball seq for innings 1, over 1 is recorded).
 */
export function isOverLocked(
  balls: BallEvent[],
  innings: InningsNumber,
  over: number,
  matchStatus?: MatchInfo['status']
): boolean {
  if (matchStatus === 'completed') return true;
  if (over < 1) return true;
  return balls.some(
    (b) => b.innings > innings || (b.innings === innings && b.over >= over)
  );
}

/**
 * Formats a concise human-readable dismissal string.
 */
export function formatDismissal(ball: BallEvent): string {
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'caught':
      return `c ${ball.fielder ?? 'sub'} b ${ball.bowler}`;
    case 'caught_behind':
      return `c †${ball.fielder ?? 'keeper'} b ${ball.bowler}`;
    case 'stumped':
      return `st †${ball.fielder ?? 'keeper'} b ${ball.bowler}`;
    case 'run_out':
      return `run out (${ball.fielder ?? 'field'})`;
    default:
      return `out b ${ball.bowler}`;
  }
}

/**
 * Returns the batting team index (0 or 1) for a given innings number.
 * For 2-innings limited-overs: inn1=0, inn2=1.
 * For 4-innings Tests: inn1=0, inn2=1, inn3=0, inn4=1.
 */
export function getBattingTeamIndex(inningsNum: InningsNumber): 0 | 1 {
  return inningsNum % 2 === 1 ? 0 : 1;
}

/**
 * Computes full innings scorecard deterministically from ordered BallEvent[].
 */
export function computeInningsScorecard(
  match: MatchInfo,
  allBalls: BallEvent[],
  inningsNum: InningsNumber
): InningsScorecard {
  const batIdx = getBattingTeamIndex(inningsNum);
  const battingTeam = match.teams[batIdx];
  const bowlingTeam = match.teams[batIdx === 0 ? 1 : 0];
  const balls = allBalls.filter((b) => b.innings === inningsNum).sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, OverSummary>();

  let batterOrder = 0;
  const ensureBatter = (name: string): BatterStat => {
    let existing = batterMap.get(name);
    if (!existing) {
      batterOrder += 1;
      existing = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        onStrike: false,
        isAtCrease: true,
        order: batterOrder,
      };
      batterMap.set(name, existing);
    }
    return existing;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let existing = bowlerMap.get(name);
    if (!existing) {
      existing = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
        isCurrent: false,
      };
      bowlerMap.set(name, existing);
    }
    return existing;
  };

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  const bowlerOverRuns = new Map<string, number>();

  for (const ball of balls) {
    runs += ball.totalRuns;
    partnershipRuns += ball.totalRuns;
    if (ball.isLegal) {
      legalBalls += 1;
      partnershipBalls += 1;
    }

    if (ball.extraType === 'wide') {
      extras.wides += ball.runsExtras;
      extras.total += ball.runsExtras;
    } else if (ball.extraType === 'noball') {
      extras.noBalls += ball.runsExtras;
      extras.total += ball.runsExtras;
    } else if (ball.extraType === 'bye') {
      extras.byes += ball.runsExtras;
      extras.total += ball.runsExtras;
    } else if (ball.extraType === 'legbye') {
      extras.legByes += ball.runsExtras;
      extras.total += ball.runsExtras;
    }

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBatter;
    if (ball.runsBatter === 4) batter.fours += 1;
    if (ball.runsBatter === 6) batter.sixes += 1;
    batter.strikeRate = calculateStrikeRate(batter.runs, batter.balls);

    const bowler = ensureBowler(ball.bowler);
    const bowlerRunsConceded =
      ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.totalRuns;
    bowler.runs += bowlerRunsConceded;
    const overKey = `${ball.bowler}:${ball.over}`;
    bowlerOverRuns.set(overKey, (bowlerOverRuns.get(overKey) ?? 0) + bowlerRunsConceded);
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noBalls += 1;
    if (ball.isLegal) {
      bowler.legalBalls += 1;
      if (bowlerRunsConceded === 0 && !ball.isWicket) {
        bowler.dots += 1;
      }
    }
    if (ball.isWicket && ball.wicketType !== 'run_out') {
      bowler.wickets += 1;
    }
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calculateEconomy(bowler.runs, bowler.legalBalls);

    let overSummary = overMap.get(ball.over);
    if (!overSummary) {
      overSummary = {
        innings: inningsNum,
        over: ball.over,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        bucket: '0-5',
        balls: [],
      };
      overMap.set(ball.over, overSummary);
    }
    overSummary.runs += ball.totalRuns;
    if (ball.isWicket) overSummary.wickets += 1;
    if (ball.isLegal) overSummary.legalBalls += 1;
    overSummary.completed = overSummary.legalBalls >= 6;
    overSummary.bucket = getRunsBucket(overSummary.runs);
    overSummary.balls.push({
      seq: ball.seq,
      label: ball.eventLabel,
      isWicket: ball.isWicket,
      runs: ball.totalRuns,
      isLegal: ball.isLegal,
    });

    if (ball.isWicket) {
      wickets += 1;
      const dismissedName = ball.dismissedBatter ?? ball.batter;
      const dismissedStat = ensureBatter(dismissedName);
      dismissedStat.isOut = true;
      dismissedStat.isAtCrease = false;
      dismissedStat.dismissal = formatDismissal(ball);

      fallOfWickets.push({
        wicketNumber: wickets,
        runs,
        overs: formatOvers(legalBalls),
        batter: dismissedName,
        bowler: ball.bowler,
        wicketType: ball.wicketType ?? 'bowled',
      });
      partnershipRuns = 0;
      partnershipBalls = 0;
    }
  }

  for (const ov of overMap.values()) {
    if (ov.completed) {
      const key = `${ov.bowler}:${ov.over}`;
      if ((bowlerOverRuns.get(key) ?? 0) === 0) {
        const b = bowlerMap.get(ov.bowler);
        if (b) b.maidens += 1;
      }
    }
  }

  const maxLegalBalls = match.totalOvers * 6;
  const maxInnings = match.maxInnings ?? (match.format === 'Test' ? 4 : 2);
  const targetReached =
    inningsNum === maxInnings && match.target !== null && runs >= match.target;
  const completed =
    match.status === 'completed' ||
    inningsNum < match.currentInnings ||
    wickets >= 10 ||
    legalBalls >= maxLegalBalls ||
    targetReached;

  const lastBall = balls[balls.length - 1] ?? null;
  if (lastBall && !completed) {
    const stillIn = [...batterMap.values()].filter((b) => !b.isOut);
    if (stillIn.length >= 1) {
      const rotated =
        (lastBall.runsBatter + (lastBall.extraType === 'bye' || lastBall.extraType === 'legbye' ? lastBall.runsExtras : 0)) % 2 === 1;
      const overEnded = lastBall.isLegal && lastBall.ballInOver === 6;
      const swapped = rotated !== overEnded;
      const nextStriker = swapped ? lastBall.nonStriker : lastBall.batter;
      for (const b of batterMap.values()) {
        b.onStrike = !b.isOut && b.name === nextStriker;
      }
    }
    const lastBowler = bowlerMap.get(lastBall.bowler);
    if (lastBowler) lastBowler.isCurrent = true;
  } else {
    for (const b of batterMap.values()) {
      b.onStrike = false;
    }
  }

  return {
    innings: inningsNum,
    battingTeam: battingTeam.name,
    battingCode: battingTeam.code,
    bowlingTeam: bowlingTeam.name,
    bowlingCode: bowlingTeam.code,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters: [...batterMap.values()].sort((a, b) => a.order - b.order),
    bowlers: [...bowlerMap.values()],
    fallOfWickets,
    oversList: [...overMap.values()].sort((a, b) => a.over - b.over),
    completed,
    currentPartnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
    },
  };
}

/**
 * Computes the complete MatchScorecard including current state, RRR, and next predictable over.
 */
export function computeMatchScorecard(match: MatchInfo, allBalls: BallEvent[]): MatchScorecard {
  const ordered = [...allBalls].sort((a, b) => a.seq - b.seq);
  const inningsNumbers = new Set<InningsNumber>();
  if (ordered.length > 0 || match.status !== 'upcoming') {
    inningsNumbers.add(1);
  }
  for (const b of ordered) {
    inningsNumbers.add(b.innings);
  }
  if (match.currentInnings > 1 && match.status !== 'upcoming') {
    inningsNumbers.add(match.currentInnings);
  }
  if (inningsNumbers.size === 0) {
    inningsNumbers.add(1);
  }

  const sortedInnNums = ([...inningsNumbers].sort((a, b) => a - b)) as InningsNumber[];
  const inningsList = sortedInnNums.map((num) => computeInningsScorecard(match, ordered, num));

  const inn1 = inningsList[0];
  const inn2 = inningsList.find((i) => i.innings === 2) ?? null;
  const maxInnings = match.maxInnings ?? (match.format === 'Test' ? 4 : 2);

  let target = match.target;
  if (match.format !== 'Test' && inn1.completed && target === null) {
    target = inn1.runs + 1;
  }

  const maxLegalBalls = match.totalOvers * 6;
  let requiredRuns: number | null = null;
  let requiredRunRate: number | null = null;
  let ballsRemaining: number | null = null;
  let resultText = match.resultText;
  let status = match.status;

  if (match.format !== 'Test' && inn2 && target !== null) {
    requiredRuns = Math.max(0, target - inn2.runs);
    ballsRemaining = Math.max(0, maxLegalBalls - inn2.legalBalls);
    requiredRunRate =
      ballsRemaining > 0 && requiredRuns > 0
        ? Number(((requiredRuns * 6) / ballsRemaining).toFixed(2))
        : 0;
    if (match.status !== 'completed') {
      if (inn2.runs >= target) {
        status = 'completed';
        resultText = `${match.teams[1].shortName} won by ${10 - inn2.wickets} wickets`;
      } else if (inn2.completed) {
        status = 'completed';
        if (inn2.runs === target - 1) {
          resultText = 'Match tied';
        } else {
          resultText = `${match.teams[0].shortName} won by ${target - 1 - inn2.runs} runs`;
        }
      }
    }
  } else if (match.format !== 'Test' && inn1.completed && !inn2 && match.status === 'live') {
    status = 'innings_break';
  }

  const activeInn =
    inningsList.find((i) => i.innings === match.currentInnings) ??
    inningsList[inningsList.length - 1];
  const activeBalls = ordered.filter((b) => b.innings === activeInn.innings);
  const lastBall = activeBalls[activeBalls.length - 1] ?? null;

  const currentOverCompleted = Math.floor(activeInn.legalBalls / 6);
  const currentOver =
    activeInn.legalBalls % 6 === 0 && activeInn.legalBalls > 0
      ? currentOverCompleted
      : currentOverCompleted + 1;

  // Prediction contract focuses on innings 1 & 2
  let nextPredictableInnings: 1 | 2 = activeInn.innings === 1 ? 1 : 2;
  let nextPredictableOver = currentOver + 1;
  if (!activeBalls.length) {
    nextPredictableOver = 1;
  } else if (activeInn.completed && activeInn.innings === 1) {
    nextPredictableInnings = 2;
    nextPredictableOver = 1;
  } else if (activeInn.innings <= maxInnings) {
    const highestStarted = activeBalls.reduce((max, b) => Math.max(max, b.over), 0);
    nextPredictableOver = Math.min(match.totalOvers, highestStarted + 1);
  }

  const strikerBatter = activeInn.batters.find((b) => b.onStrike && !b.isOut);
  const nonStrikerBatter = activeInn.batters.find((b) => !b.onStrike && !b.isOut && b.isAtCrease);
  const batIdx = getBattingTeamIndex(activeInn.innings);
  const bowlIdx = batIdx === 0 ? 1 : 0;

  return {
    matchId: match.id,
    currentInnings: activeInn.innings,
    innings: inningsList,
    target,
    requiredRuns,
    requiredRunRate,
    ballsRemaining,
    recentBalls: ordered.slice(-12).reverse(),
    currentStriker: strikerBatter?.name ?? lastBall?.batter ?? match.teams[batIdx].players[0],
    currentNonStriker: nonStrikerBatter?.name ?? lastBall?.nonStriker ?? match.teams[batIdx].players[1],
    currentBowler: lastBall?.bowler ?? match.teams[bowlIdx].bowlers[0],
    currentOver: Math.min(match.totalOvers, Math.max(1, currentOver)),
    nextPredictableOver,
    nextPredictableInnings,
    resultText,
    status,
    lastSeq: ordered.length > 0 ? ordered[ordered.length - 1].seq : 0,
  };
}

/**
 * Computes Manhattan chart bars, Run Rate Worm curves, Phase breakdowns, Partnerships, and Team Comparison totals.
 */
export function computeMatchAnalytics(
  match: MatchInfo,
  allBalls: BallEvent[]
): MatchAnalytics {
  const ordered = [...allBalls].sort((a, b) => a.seq - b.seq);
  const scorecard = computeMatchScorecard(match, ordered);

  const phaseDefs: Array<{ name: string; start: number; end: number }> =
    match.format === 'T20'
      ? [
          { name: 'Powerplay', start: 1, end: 6 },
          { name: 'Middle', start: 7, end: 15 },
          { name: 'Death', start: 16, end: 20 },
        ]
      : match.format === 'ODI'
        ? [
            { name: 'Powerplay 1', start: 1, end: 10 },
            { name: 'Middle Overs', start: 11, end: 40 },
            { name: 'Death Overs', start: 41, end: 50 },
          ]
        : [
            { name: 'Opening Spell', start: 1, end: 25 },
            { name: 'Middle Session', start: 26, end: 60 },
            { name: 'Late Session', start: 61, end: 120 },
          ];

  const manhattanByInnings: MatchAnalytics['manhattanByInnings'] = [];
  const wormSeries: WormSeries[] = [];
  const phasesByInnings: MatchAnalytics['phasesByInnings'] = [];
  const partnershipsByInnings: MatchAnalytics['partnershipsByInnings'] = [];

  const comparisonMap: [TeamComparisonTotals, TeamComparisonTotals] = [
    {
      teamCode: match.teams[0].code,
      teamName: match.teams[0].name,
      runs: 0,
      wicketsLost: 0,
      overs: '0.0',
      runRate: 0,
      fours: 0,
      sixes: 0,
      dotBalls: 0,
      extras: 0,
      highestPartnership: 0,
    },
    {
      teamCode: match.teams[1].code,
      teamName: match.teams[1].name,
      runs: 0,
      wicketsLost: 0,
      overs: '0.0',
      runRate: 0,
      fours: 0,
      sixes: 0,
      dotBalls: 0,
      extras: 0,
      highestPartnership: 0,
    },
  ];
  const compLegalBalls: [number, number] = [0, 0];

  for (const inn of scorecard.innings) {
    const innBalls = ordered.filter((b) => b.innings === inn.innings);
    if (innBalls.length === 0) continue;

    const batIdx = getBattingTeamIndex(inn.innings);
    const teamColor =
      inn.innings <= 2
        ? match.teams[batIdx].color
        : batIdx === 0
          ? '#1A8E5F'
          : '#E04848';

    // Manhattan bars
    const bars: ManhattanBar[] = inn.oversList.map((ov) => {
      const ovExtras = innBalls
        .filter((b) => b.over === ov.over)
        .reduce((sum, b) => sum + b.runsExtras, 0);
      return {
        innings: inn.innings,
        over: ov.over,
        runs: ov.runs,
        wickets: ov.wickets,
        extras: ovExtras,
        bowler: ov.bowler,
      };
    });
    manhattanByInnings.push({
      innings: inn.innings,
      teamCode: inn.battingCode,
      teamName: inn.battingTeam,
      bars,
    });

    // Worm cumulative curve
    const wormPoints: WormPoint[] = [{ over: 0, runs: 0, wickets: 0, runRate: 0 }];
    let cumRuns = 0;
    let cumWickets = 0;
    let cumLegalBalls = 0;
    for (const ov of inn.oversList) {
      cumRuns += ov.runs;
      cumWickets += ov.wickets;
      cumLegalBalls += ov.legalBalls;
      wormPoints.push({
        over: ov.over,
        runs: cumRuns,
        wickets: cumWickets,
        runRate: calculateRunRate(cumRuns, cumLegalBalls),
      });
    }
    wormSeries.push({
      innings: inn.innings,
      teamCode: inn.battingCode,
      teamName: inn.battingTeam,
      color: teamColor,
      points: wormPoints,
    });

    // Phase breakdown
    const phases: PhaseStat[] = phaseDefs.map((def) => {
      const pBalls = innBalls.filter((b) => b.over >= def.start && b.over <= def.end);
      const pRuns = pBalls.reduce((sum, b) => sum + b.totalRuns, 0);
      const pWickets = pBalls.filter((b) => b.isWicket).length;
      const pLegal = pBalls.filter((b) => b.isLegal).length;
      const pDots = pBalls.filter((b) => b.isLegal && b.totalRuns === 0 && !b.isWicket).length;
      const pBoundaryRuns = pBalls
        .filter((b) => b.runsBatter === 4 || b.runsBatter === 6)
        .reduce((sum, b) => sum + b.runsBatter, 0);
      return {
        phaseName: def.name,
        oversRange: def.end >= 100 ? `${def.start}+` : `${def.start}–${def.end}`,
        runs: pRuns,
        wickets: pWickets,
        legalBalls: pLegal,
        runRate: calculateRunRate(pRuns, pLegal),
        dotPct: pLegal > 0 ? Number(((pDots * 100) / pLegal).toFixed(1)) : 0,
        boundaryPct: pRuns > 0 ? Number(((pBoundaryRuns * 100) / pRuns).toFixed(1)) : 0,
      };
    });
    phasesByInnings.push({
      innings: inn.innings,
      teamCode: inn.battingCode,
      phases,
    });

    // Partnerships
    const partnerships: PartnershipItem[] = [];
    let currentStand: PartnershipItem | null = null;
    let standWicket = 1;

    for (const ball of innBalls) {
      if (!currentStand) {
        currentStand = {
          wicketNumber: standWicket,
          innings: inn.innings,
          batterA: ball.batter,
          batterARuns: 0,
          batterABalls: 0,
          batterB: ball.nonStriker,
          batterBRuns: 0,
          batterBBalls: 0,
          totalRuns: 0,
          totalBalls: 0,
          extras: 0,
          active: true,
        };
      }
      currentStand.totalRuns += ball.totalRuns;
      currentStand.extras += ball.runsExtras;
      if (ball.isLegal) currentStand.totalBalls += 1;

      if (ball.batter === currentStand.batterA) {
        currentStand.batterARuns += ball.runsBatter;
        if (ball.extraType !== 'wide') currentStand.batterABalls += 1;
      } else if (ball.batter === currentStand.batterB) {
        currentStand.batterBRuns += ball.runsBatter;
        if (ball.extraType !== 'wide') currentStand.batterBBalls += 1;
      } else {
        // Assign to batterB if an unexpected switch happened
        currentStand.batterB = ball.batter;
        currentStand.batterBRuns += ball.runsBatter;
        if (ball.extraType !== 'wide') currentStand.batterBBalls += 1;
      }

      if (ball.isWicket) {
        currentStand.active = false;
        partnerships.push(currentStand);
        if (currentStand.totalRuns > comparisonMap[batIdx].highestPartnership) {
          comparisonMap[batIdx].highestPartnership = currentStand.totalRuns;
        }
        currentStand = null;
        standWicket += 1;
      }
    }
    if (currentStand) {
      currentStand.active = !inn.completed;
      partnerships.push(currentStand);
      if (currentStand.totalRuns > comparisonMap[batIdx].highestPartnership) {
        comparisonMap[batIdx].highestPartnership = currentStand.totalRuns;
      }
    }
    partnershipsByInnings.push({
      innings: inn.innings,
      teamCode: inn.battingCode,
      partnerships,
    });

    // Team comparison accumulation
    const comp = comparisonMap[batIdx];
    comp.runs += inn.runs;
    comp.wicketsLost += inn.wickets;
    comp.extras += inn.extras.total;
    compLegalBalls[batIdx] += inn.legalBalls;
    comp.overs = formatOvers(compLegalBalls[batIdx]);
    comp.runRate = calculateRunRate(comp.runs, compLegalBalls[batIdx]);
    comp.fours += innBalls.filter((b) => b.runsBatter === 4).length;
    comp.sixes += innBalls.filter((b) => b.runsBatter === 6).length;
    comp.dotBalls += innBalls.filter((b) => b.isLegal && b.totalRuns === 0 && !b.isWicket).length;
  }

  return {
    matchId: match.id,
    format: match.format,
    manhattanByInnings,
    wormSeries,
    phasesByInnings,
    partnershipsByInnings,
    comparison: comparisonMap,
  };
}

/**
 * Computes leaderboard rankings from scored predictions.
 */
export function computeLeaderboard(predictions: PredictionRecord[]): LeaderboardEntry[] {
  const byUser = new Map<string, LeaderboardEntry>();
  for (const pred of predictions) {
    let entry = byUser.get(pred.userId);
    if (!entry) {
      entry = {
        userId: pred.userId,
        name: pred.userName,
        isBot: pred.userId.startsWith('bot:'),
        points: 0,
        exactHits: 0,
        closeHits: 0,
        misses: 0,
        totalPredictions: 0,
        rank: 1,
      };
      byUser.set(pred.userId, entry);
    }
    entry.totalPredictions += 1;
    if (pred.status === 'scored') {
      entry.points += pred.pointsAwarded;
      if (pred.pointsAwarded === 10) entry.exactHits += 1;
      else if (pred.pointsAwarded === 3) entry.closeHits += 1;
      else entry.misses += 1;
    }
  }

  const sorted = [...byUser.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
    if (b.closeHits !== a.closeHits) return b.closeHits - a.closeHits;
    return a.name.localeCompare(b.name);
  });

  let currentRank = 1;
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i].points < sorted[i - 1].points) {
      currentRank = i + 1;
    }
    sorted[i].rank = currentRank;
  }
  return sorted;
}

/**
 * Builds a concise, verified fact sheet from stored match state for grounding AI Q&A.
 */
export function buildGroundedFactSheet(
  match: MatchInfo,
  scorecard: MatchScorecard,
  balls: BallEvent[]
): { contextText: string; allowedNumbers: Set<string>; topScorer: BatterStat | null; topWicketTaker: BowlerStat | null } {
  const lines: string[] = [];
  lines.push(`Match: ${match.title} (${match.format})`);
  if (match.seriesName) lines.push(`Series: ${match.seriesName}`);
  lines.push(`Venue: ${match.venue}, ${match.city}`);
  lines.push(`Toss: ${match.toss}`);
  lines.push(`Status: ${scorecard.status}`);
  lines.push(`Total balls recorded: ${balls.length}`);
  if (scorecard.target !== null) lines.push(`Target: ${scorecard.target}`);
  if (scorecard.requiredRuns !== null && scorecard.ballsRemaining !== null) {
    lines.push(
      `Equation: Need ${scorecard.requiredRuns} runs in ${scorecard.ballsRemaining} balls (RRR ${scorecard.requiredRunRate})`
    );
  }
  if (scorecard.resultText) lines.push(`Result: ${scorecard.resultText}`);

  let topScorer: BatterStat | null = null;
  let topWicketTaker: BowlerStat | null = null;

  for (const inn of scorecard.innings) {
    lines.push(
      `\nInnings ${inn.innings} — ${inn.battingTeam} (${inn.battingCode}): ${inn.runs}/${inn.wickets} in ${inn.overs} overs (CRR ${inn.runRate}, Extras ${inn.extras.total}: wd ${inn.extras.wides}, nb ${inn.extras.noBalls}, b ${inn.extras.byes}, lb ${inn.extras.legByes})`
    );
    lines.push(`Current Partnership: ${inn.currentPartnership.runs} runs off ${inn.currentPartnership.balls} balls`);
    lines.push('Batting:');
    for (const b of inn.batters) {
      if (!topScorer || b.runs > topScorer.runs || (b.runs === topScorer.runs && b.balls < topScorer.balls)) {
        topScorer = b;
      }
      const status = b.isOut ? (b.dismissal ?? 'out') : 'not out';
      lines.push(
        `  - ${b.name}: ${b.runs} (${b.balls} balls, ${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate}) [${status}]`
      );
    }
    lines.push('Bowling:');
    for (const bw of inn.bowlers) {
      if (!topWicketTaker || bw.wickets > topWicketTaker.wickets || (bw.wickets === topWicketTaker.wickets && bw.runs < topWicketTaker.runs)) {
        topWicketTaker = bw;
      }
      lines.push(
        `  - ${bw.name}: ${bw.overs} overs, ${bw.maidens} maidens, ${bw.runs} runs, ${bw.wickets} wickets (Econ ${bw.economy}, dots ${bw.dots}, wd ${bw.wides}, nb ${bw.noBalls})`
      );
    }
    if (inn.fallOfWickets.length > 0) {
      lines.push(
        `Fall of Wickets: ${inn.fallOfWickets
          .map((f) => `${f.wicketNumber}-${f.runs} (${f.batter}, ${f.overs})`)
          .join(', ')}`
      );
    }
    if (inn.oversList.length > 0) {
      lines.push(
        `Overs Summary: ${inn.oversList
          .slice(-6)
          .map((ov) => `Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wk (${ov.bowler})`)
          .join('; ')}`
      );
    }
  }

  const last6 = balls.slice(-6);
  if (last6.length > 0) {
    lines.push(
      `\nLast ${last6.length} balls: ${last6
        .map((b) => `Inn${b.innings} ${b.overNotation}: ${b.factText}`)
        .join(' | ')}`
    );
  }

  if (topScorer) {
    lines.push(
      `\nTop scorer overall: ${topScorer.name} with ${topScorer.runs} runs off ${topScorer.balls} balls.`
    );
  }
  if (topWicketTaker) {
    lines.push(
      `Leading wicket-taker overall: ${topWicketTaker.name} with ${topWicketTaker.wickets} wickets for ${topWicketTaker.runs} runs.`
    );
  }

  const contextText = lines.join('\n');
  const allowedNumbers = extractNumericTokens(contextText);
  for (const n of ['0', '1', '2', '3', '4', '5', '6', '10', '20']) {
    allowedNumbers.add(n);
  }

  return { contextText, allowedNumbers, topScorer, topWicketTaker };
}

/**
 * Extracts normalized numeric tokens (integers and decimals) from free text.
 */
export function extractNumericTokens(text: string): Set<string> {
  const matches = text.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const set = new Set<string>();
  for (const m of matches) {
    set.add(m);
    if (m.includes('.')) {
      set.add(String(Number(m)));
    }
  }
  return set;
}

/**
 * Verifies that every numeric claim in an AI-generated answer exists in the allowed match facts.
 */
export function verifyNumericGrounding(
  answerText: string,
  allowedNumbers: Set<string>
): { grounded: boolean; ungroundedNumbers: string[] } {
  const tokens = extractNumericTokens(answerText);
  const ungrounded: string[] = [];
  for (const token of tokens) {
    const normalized = token.includes('.') ? String(Number(token)) : token;
    if (!allowedNumbers.has(token) && !allowedNumbers.has(normalized)) {
      ungrounded.push(token);
    }
  }
  return {
    grounded: ungrounded.length === 0,
    ungroundedNumbers: ungrounded,
  };
}
