import { formatOvers } from './cricketEngine';
import type {
  BallEvent,
  ExtraType,
  InningsNumber,
  MatchFormat,
  MatchInfo,
  PlayerBio,
  SeriesInfo,
  TeamRoster,
  WicketType,
} from './types';

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: string): () => number {
  let s = hashSeed(seed) || 123456789;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const BATTING_STYLES = ['Right-hand bat', 'Left-hand bat'];
const PACE_STYLES = ['Right-arm fast', 'Right-arm medium-fast', 'Left-arm fast-medium'];
const SPIN_STYLES = ['Right-arm legbreak', 'Slow left-arm orthodox', 'Right-arm offbreak'];

export function buildRosterProfiles(team: TeamRoster, seedKey: string): PlayerBio[] {
  const rng = createRng(`${seedKey}-${team.code}`);
  return team.players.map((name, idx) => {
    const isBowler = team.bowlers.includes(name);
    const isKeeper = idx === 5;
    const isCaptain = idx === 0;
    const role: PlayerBio['role'] = isKeeper
      ? 'Wicketkeeper'
      : idx <= 3
        ? 'Batter'
        : isBowler && idx >= 8
          ? 'Bowler'
          : isBowler
            ? 'All-rounder'
            : 'Batter';
    const isSpin = isBowler && idx % 2 === 1;
    const matches = 28 + Math.floor(rng() * 145);
    const careerRuns = role === 'Bowler' ? 140 + Math.floor(rng() * 480) : 950 + Math.floor(rng() * 5200);
    const careerAvg = role === 'Bowler' ? Number((11 + rng() * 10).toFixed(1)) : Number((29 + rng() * 24).toFixed(1));
    const careerSR = role === 'Bowler' ? Number((78 + rng() * 35).toFixed(1)) : Number((112 + rng() * 44).toFixed(1));
    const careerWickets = isBowler ? 32 + Math.floor(rng() * 190) : Math.floor(rng() * 12);
    const careerEcon = isBowler ? Number((5.2 + rng() * 3.1).toFixed(2)) : Number((7.8 + rng() * 1.9).toFixed(2));

    return {
      name,
      teamCode: team.code,
      role,
      battingStyle: BATTING_STYLES[Math.floor(rng() * 2)],
      bowlingStyle: isBowler
        ? isSpin
          ? SPIN_STYLES[Math.floor(rng() * SPIN_STYLES.length)]
          : PACE_STYLES[Math.floor(rng() * PACE_STYLES.length)]
        : 'Does not bowl',
      isCaptain,
      isKeeper,
      age: 21 + Math.floor(rng() * 14),
      matches,
      careerRuns,
      careerAvg,
      careerSR,
      careerWickets,
      careerEcon,
    };
  });
}

function makeTeam(
  code: string,
  name: string,
  shortName: string,
  color: string,
  players: string[],
  bowlers: string[],
  recentForm: TeamRoster['recentForm'],
  seedKey: string
): TeamRoster {
  const base: TeamRoster = { code, name, shortName, color, players, bowlers, recentForm };
  return { ...base, playerProfiles: buildRosterProfiles(base, seedKey) };
}

export const SERIES_SEED: SeriesInfo[] = [
  {
    id: 'premier-t20',
    name: 'Premier T20 League',
    shortName: 'PT20',
    format: 'T20',
    season: '2026',
    standings: [
      { position: 1, teamCode: 'MUM', teamName: 'Mumbai Strikers', played: 9, won: 7, lost: 2, drawnOrNR: 0, points: 14, netRunRate: '+1.184', form: ['W', 'W', 'L', 'W', 'W'] },
      { position: 2, teamCode: 'CHE', teamName: 'Chennai Kings', played: 9, won: 6, lost: 3, drawnOrNR: 0, points: 12, netRunRate: '+0.842', form: ['W', 'W', 'W', 'L', 'W'] },
      { position: 3, teamCode: 'BLR', teamName: 'Bengaluru Challengers', played: 9, won: 5, lost: 4, drawnOrNR: 0, points: 10, netRunRate: '+0.415', form: ['W', 'L', 'W', 'W', 'L'] },
      { position: 4, teamCode: 'KOL', teamName: 'Kolkata Knights', played: 9, won: 5, lost: 4, drawnOrNR: 0, points: 10, netRunRate: '+0.190', form: ['L', 'W', 'W', 'L', 'W'] },
      { position: 5, teamCode: 'DEL', teamName: 'Delhi Capitals XI', played: 9, won: 3, lost: 6, drawnOrNR: 0, points: 6, netRunRate: '-0.512', form: ['L', 'L', 'W', 'L', 'L'] },
      { position: 6, teamCode: 'HYD', teamName: 'Hyderabad Sunrisers', played: 9, won: 1, lost: 8, drawnOrNR: 0, points: 2, netRunRate: '-1.240', form: ['L', 'L', 'L', 'W', 'L'] },
    ],
  },
  {
    id: 'champions-odi',
    name: 'Champions ODI Cup',
    shortName: 'CODI',
    format: 'ODI',
    season: '2026',
    standings: [
      { position: 1, teamCode: 'IND', teamName: 'India', played: 5, won: 4, lost: 1, drawnOrNR: 0, points: 8, netRunRate: '+1.312', form: ['W', 'W', 'W', 'L', 'W'] },
      { position: 2, teamCode: 'AUS', teamName: 'Australia', played: 5, won: 4, lost: 1, drawnOrNR: 0, points: 8, netRunRate: '+0.945', form: ['W', 'L', 'W', 'W', 'W'] },
      { position: 3, teamCode: 'NZ', teamName: 'New Zealand', played: 5, won: 3, lost: 2, drawnOrNR: 0, points: 6, netRunRate: '+0.280', form: ['L', 'W', 'W', 'W', 'L'] },
      { position: 4, teamCode: 'PAK', teamName: 'Pakistan', played: 5, won: 2, lost: 3, drawnOrNR: 0, points: 4, netRunRate: '-0.195', form: ['W', 'L', 'L', 'W', 'L'] },
      { position: 5, teamCode: 'SL', teamName: 'Sri Lanka', played: 5, won: 1, lost: 4, drawnOrNR: 0, points: 2, netRunRate: '-0.820', form: ['L', 'L', 'W', 'L', 'L'] },
      { position: 6, teamCode: 'WI', teamName: 'West Indies', played: 5, won: 1, lost: 4, drawnOrNR: 0, points: 2, netRunRate: '-1.105', form: ['L', 'W', 'L', 'L', 'L'] },
    ],
  },
  {
    id: 'world-test',
    name: 'World Test Championship',
    shortName: 'WTC',
    format: 'Test',
    season: '2025–27',
    standings: [
      { position: 1, teamCode: 'AUS', teamName: 'Australia', played: 10, won: 7, lost: 2, drawnOrNR: 1, points: 88, netRunRate: '73.3%', form: ['W', 'W', 'D', 'W', 'L'] },
      { position: 2, teamCode: 'IND', teamName: 'India', played: 10, won: 6, lost: 2, drawnOrNR: 2, points: 80, netRunRate: '66.7%', form: ['W', 'D', 'W', 'W', 'D'] },
      { position: 3, teamCode: 'ENG', teamName: 'England', played: 11, won: 6, lost: 4, drawnOrNR: 1, points: 76, netRunRate: '57.6%', form: ['W', 'L', 'W', 'W', 'L'] },
      { position: 4, teamCode: 'SA', teamName: 'South Africa', played: 9, won: 5, lost: 3, drawnOrNR: 1, points: 64, netRunRate: '59.3%', form: ['W', 'W', 'L', 'D', 'W'] },
      { position: 5, teamCode: 'NZ', teamName: 'New Zealand', played: 9, won: 4, lost: 4, drawnOrNR: 1, points: 52, netRunRate: '48.1%', form: ['L', 'W', 'D', 'L', 'W'] },
    ],
  },
  {
    id: 'global-t20',
    name: 'Global T20 Showcase',
    shortName: 'GT20',
    format: 'T20',
    season: '2026',
    standings: [
      { position: 1, teamCode: 'MEL', teamName: 'Melbourne Stars XI', played: 6, won: 5, lost: 1, drawnOrNR: 0, points: 10, netRunRate: '+1.022', form: ['W', 'W', 'W', 'L', 'W'] },
      { position: 2, teamCode: 'SYD', teamName: 'Sydney Sixers XI', played: 6, won: 4, lost: 2, drawnOrNR: 0, points: 8, netRunRate: '+0.618', form: ['W', 'L', 'W', 'W', 'W'] },
      { position: 3, teamCode: 'CAP', teamName: 'Cape Town Blitz', played: 6, won: 3, lost: 3, drawnOrNR: 0, points: 6, netRunRate: '+0.045', form: ['L', 'W', 'L', 'W', 'W'] },
      { position: 4, teamCode: 'DUB', teamName: 'Dubai Falcons', played: 6, won: 2, lost: 4, drawnOrNR: 0, points: 4, netRunRate: '-0.480', form: ['L', 'L', 'W', 'L', 'L'] },
    ],
  },
];

/**
 * Generates realistic deterministic ball-by-ball histories for seeded completed and in-progress fixtures.
 */
export function generateSeededInningsBalls(params: {
  match: MatchInfo;
  innings: InningsNumber;
  targetOvers: number;
  startSeq: number;
  targetScore?: number | null;
  maxRuns?: number | null;
  stopEarlyBalls?: number;
  rngKey: string;
}): { balls: BallEvent[]; runs: number; wickets: number; nextSeq: number } {
  const { match, innings, targetOvers, startSeq, targetScore = null, maxRuns = null, stopEarlyBalls, rngKey } = params;
  const rng = createRng(rngKey);
  const batIdx = innings % 2 === 1 ? 0 : 1;
  const battingTeam = match.teams[batIdx];
  const bowlingTeam = match.teams[batIdx === 0 ? 1 : 0];
  const format: MatchFormat = match.format;

  const balls: BallEvent[] = [];
  let seq = startSeq;
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let striker = battingTeam.players[0];
  let nonStriker = battingTeam.players[1];
  let nextBatterIdx = 2;

  const totalLegalLimit = stopEarlyBalls ?? targetOvers * 6;
  const wicketTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'caught_behind', 'stumped', 'run_out'];

  while (legalBalls < totalLegalLimit && wickets < 10) {
    if (targetScore !== null && runs >= targetScore) break;

    const overIdx = Math.floor(legalBalls / 6);
    const overNum = overIdx + 1;
    const ballInOverBefore = legalBalls % 6;
    const bowler = bowlingTeam.bowlers[overIdx % bowlingTeam.bowlers.length];

    let isLegal = true;
    let runsBatter = 0;
    let runsExtras = 0;
    let extraType: ExtraType = 'none';
    let isWicket = false;
    let wicketType: WicketType | null = null;
    let dismissedBatter: string | null = null;
    let fielder: string | null = null;

    const r = rng();
    if (format === 'Test') {
      if (r < 0.60) runsBatter = 0;
      else if (r < 0.77) runsBatter = 1;
      else if (r < 0.85) runsBatter = 2;
      else if (r < 0.865) runsBatter = 3;
      else if (r < 0.945) runsBatter = 4;
      else if (r < 0.955) runsBatter = 6;
      else if (r < 0.985) { isWicket = true; }
      else { isLegal = false; extraType = r < 0.993 ? 'noball' : 'wide'; runsExtras = 1; }
    } else if (format === 'ODI') {
      if (r < 0.42) runsBatter = 0;
      else if (r < 0.71) runsBatter = 1;
      else if (r < 0.80) runsBatter = 2;
      else if (r < 0.815) runsBatter = 3;
      else if (r < 0.915) runsBatter = 4;
      else if (r < 0.94) runsBatter = 6;
      else if (r < 0.968) { isWicket = true; }
      else if (r < 0.986) { isLegal = false; extraType = 'wide'; runsExtras = 1; }
      else { isLegal = false; extraType = 'noball'; runsExtras = 1; runsBatter = rng() < 0.4 ? 1 : 0; }
    } else {
      if (r < 0.27) runsBatter = 0;
      else if (r < 0.56) runsBatter = 1;
      else if (r < 0.66) runsBatter = 2;
      else if (r < 0.68) runsBatter = 3;
      else if (r < 0.81) runsBatter = 4;
      else if (r < 0.88) runsBatter = 6;
      else if (r < 0.935) { isWicket = true; }
      else if (r < 0.968) { isLegal = false; extraType = 'wide'; runsExtras = 1; }
      else { isLegal = false; extraType = 'noball'; runsExtras = 1; runsBatter = rng() < 0.4 ? 4 : 1; }
    }

    if (maxRuns !== null && runs + runsBatter + runsExtras > maxRuns) {
      isLegal = true;
      runsExtras = 0;
      extraType = 'none';
      if (runs >= maxRuns || rng() < 0.35) {
        runsBatter = 0;
        isWicket = true;
      } else {
        runsBatter = 0;
        isWicket = false;
        wicketType = null;
        dismissedBatter = null;
        fielder = null;
      }
    }

    if (isWicket) {
      wicketType = wicketTypes[Math.floor(rng() * wicketTypes.length)];
      dismissedBatter = striker;
      fielder = wicketType === 'caught' || wicketType === 'caught_behind' || wicketType === 'stumped' || wicketType === 'run_out'
        ? bowlingTeam.players[Math.floor(rng() * bowlingTeam.players.length)]
        : null;
    }

    const totalRuns = runsBatter + runsExtras;
    runs += totalRuns;
    if (isWicket) wickets += 1;
    if (isLegal) legalBalls += 1;

    const nextBallInOver = isLegal ? ballInOverBefore + 1 : Math.min(6, ballInOverBefore + 1);
    const overNotation = formatOvers(legalBalls);
    const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;

    let eventLabel = String(totalRuns);
    if (isWicket) eventLabel = 'W';
    else if (extraType === 'wide') eventLabel = 'WD';
    else if (extraType === 'noball') eventLabel = runsBatter > 0 ? `NB+${runsBatter}` : 'NB';

    const factText = isWicket
      ? `WICKET! ${dismissedBatter} ${wicketType === 'bowled' ? 'bowled' : wicketType === 'lbw' ? 'LBW' : wicketType === 'run_out' ? 'run out' : 'caught'} off ${bowler}.`
      : extraType === 'wide'
        ? `Wide ball from ${bowler}, 1 extra run.`
        : extraType === 'noball'
          ? `No ball from ${bowler}${runsBatter > 0 ? `, ${striker} scores ${runsBatter}` : ''}.`
          : runsBatter === 6
            ? `SIX! ${striker} launches ${bowler} over the boundary.`
            : runsBatter === 4
              ? `FOUR! ${striker} drives ${bowler} to the fence.`
              : runsBatter === 0
                ? `Dot ball, ${bowler} to ${striker}.`
                : `${striker} takes ${runsBatter} run${runsBatter === 1 ? '' : 's'} off ${bowler}.`;

    seq += 1;
    balls.push({
      id: `ball-${match.id}-s-${seq}`,
      matchId: match.id,
      seq,
      innings,
      over: overNum,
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
      scoreAfter: { runs, wickets, overs: overNotation, legalBalls, runRate },
      factText,
      commentary: factText,
      commentaryStatus: 'ready',
      timestamp: new Date(Date.now() - (500 - Math.min(490, seq)) * 60000).toISOString(),
    });

    const overEnded = isLegal && nextBallInOver === 6;
    const rotated = runsBatter % 2 === 1;
    if (isWicket) {
      const nextBatter = battingTeam.players[nextBatterIdx] ?? battingTeam.players[battingTeam.players.length - 1];
      nextBatterIdx += 1;
      if (overEnded) {
        striker = nonStriker;
        nonStriker = nextBatter;
      } else {
        striker = nextBatter;
      }
    } else if (rotated !== overEnded) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }
  }

  return { balls, runs, wickets, nextSeq: seq };
}

function generateIndAusCenturyInnings1(params: {
  match: MatchInfo;
  startSeq: number;
  loopCount: number;
}): { balls: BallEvent[]; runs: number; wickets: number; nextSeq: number } {
  const { match, startSeq, loopCount } = params;
  const rng = createRng(`odi-live-ind-century-${loopCount}`);
  const battingTeam = match.teams[0]; // India
  const bowlingTeam = match.teams[1]; // Australia
  const balls: BallEvent[] = [];

  const rohitName = 'Rohit Sharma';
  const gillName = 'Shubman Gill';
  const viratName = 'Virat Kohli';

  // Varied realistic century targets per loop (always >= 100!)
  const rohitTarget = 104 + ((loopCount * 7) % 21); // 104..124
  const viratTarget = 102 + ((loopCount * 5) % 19); // 102..120
  const gillOutAfterBalls = 10 + (loopCount % 7); // 10..16 balls so Virat arrives early

  const runsByBatter: Record<string, number> = {};
  const ballsByBatter: Record<string, number> = {};
  const wicketTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'caught_behind'];

  let seq = startSeq;
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let striker = battingTeam.players[0]; // Rohit Sharma
  let nonStriker = battingTeam.players[1]; // Shubman Gill
  let nextBatterIdx = 2; // Virat Kohli enters at #3

  const totalLegalLimit = 50 * 6; // 300 legal balls

  while (legalBalls < totalLegalLimit && wickets < 10) {
    const overIdx = Math.floor(legalBalls / 6);
    const overNum = overIdx + 1;
    const ballInOverBefore = legalBalls % 6;
    const bowler = bowlingTeam.bowlers[overIdx % bowlingTeam.bowlers.length];

    let isLegal = true;
    let runsBatter = 0;
    let runsExtras = 0;
    let extraType: ExtraType = 'none';
    let isWicket = false;
    let wicketType: WicketType | null = null;
    let dismissedBatter: string | null = null;
    let fielder: string | null = null;

    const sRuns = runsByBatter[striker] ?? 0;
    const sBalls = ballsByBatter[striker] ?? 0;
    const rohitDone = (runsByBatter[rohitName] ?? 0) >= rohitTarget;
    const viratDone = (runsByBatter[viratName] ?? 0) >= viratTarget;
    const ballsLeft = totalLegalLimit - legalBalls;

    const isRohitNeedingCentury = striker === rohitName && !rohitDone;
    const isViratNeedingCentury = striker === viratName && !viratDone;
    const isProtected = isRohitNeedingCentury || isViratNeedingCentury;

    if (striker === gillName && sBalls >= gillOutAfterBalls && wickets === 0) {
      // Dismiss Gill early so Virat Kohli comes in at #3 with plenty of overs left
      isWicket = true;
    } else if (isProtected) {
      const r = rng();
      const remainingToTarget =
        (rohitDone ? 0 : Math.max(0, rohitTarget - (runsByBatter[rohitName] ?? 0))) +
        (viratDone ? 0 : Math.max(0, viratTarget - (runsByBatter[viratName] ?? 0)));
      const needUrgentRuns = ballsLeft > 0 && ballsLeft < 72 && remainingToTarget > ballsLeft * 0.85;
      if (needUrgentRuns) {
        if (r < 0.14) runsBatter = 1;
        else if (r < 0.30) runsBatter = 2;
        else if (r < 0.78) runsBatter = 4;
        else runsBatter = 6;
      } else {
        if (r < 0.38) runsBatter = 0;
        else if (r < 0.72) runsBatter = 1;
        else if (r < 0.83) runsBatter = 2;
        else if (r < 0.94) runsBatter = 4;
        else if (r < 0.965) runsBatter = 6;
        else {
          isLegal = false;
          extraType = 'wide';
          runsExtras = 1;
        }
      }
    } else {
      const r = rng();
      // Normal realistic ODI pace once centuries are reached
      if (r < 0.42) runsBatter = 0;
      else if (r < 0.74) runsBatter = 1;
      else if (r < 0.84) runsBatter = 2;
      else if (r < 0.925) runsBatter = 4;
      else if (r < 0.945) runsBatter = 6;
      else if (r < 0.985 && rohitDone && viratDone) {
        // Only risk wickets once BOTH Rohit & Virat have completed their centuries
        isWicket = true;
      } else if (r < 0.992) {
        isLegal = false;
        extraType = 'wide';
        runsExtras = 1;
      } else {
        runsBatter = 1;
      }
    }

    if (isWicket) {
      wicketType = wicketTypes[Math.floor(rng() * wicketTypes.length)];
      dismissedBatter = striker;
      fielder =
        wicketType === 'caught' || wicketType === 'caught_behind'
          ? bowlingTeam.players[Math.floor(rng() * bowlingTeam.players.length)]
          : null;
    }

    const totalRuns = runsBatter + runsExtras;
    runs += totalRuns;
    if (isWicket) wickets += 1;
    if (isLegal) {
      legalBalls += 1;
      ballsByBatter[striker] = (ballsByBatter[striker] ?? 0) + 1;
    }
    if (extraType !== 'wide') {
      runsByBatter[striker] = (runsByBatter[striker] ?? 0) + runsBatter;
    }

    const nextBallInOver = isLegal ? ballInOverBefore + 1 : Math.min(6, ballInOverBefore + 1);
    const overNotation = formatOvers(legalBalls);
    const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;

    let eventLabel = String(totalRuns);
    if (isWicket) eventLabel = 'W';
    else if (extraType === 'wide') eventLabel = 'WD';

    const batterRunsAfter = runsByBatter[striker] ?? 0;
    const hitCentury =
      !isWicket &&
      (striker === rohitName || striker === viratName) &&
      sRuns < 100 &&
      batterRunsAfter >= 100;

    const factText = isWicket
      ? `WICKET! ${dismissedBatter} ${wicketType === 'bowled' ? 'bowled' : wicketType === 'lbw' ? 'LBW' : 'caught'} off ${bowler}.`
      : hitCentury
        ? `CENTURY! ${striker} brings up a magnificent hundred (${batterRunsAfter}) against Australia!`
        : extraType === 'wide'
          ? `Wide ball from ${bowler}, 1 extra run.`
          : runsBatter === 6
            ? `SIX! ${striker} launches ${bowler} over the boundary.`
            : runsBatter === 4
              ? `FOUR! ${striker} drives ${bowler} to the fence.`
              : runsBatter === 0
                ? `Dot ball, ${bowler} to ${striker}.`
                : `${striker} takes ${runsBatter} run${runsBatter === 1 ? '' : 's'} off ${bowler}.`;

    seq += 1;
    balls.push({
      id: `ball-${match.id}-l${loopCount}-${seq}`,
      matchId: match.id,
      seq,
      innings: 1,
      over: overNum,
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
      scoreAfter: { runs, wickets, overs: overNotation, legalBalls, runRate },
      factText,
      commentary: factText,
      commentaryStatus: 'ready',
      timestamp: new Date(Date.now() - (500 - Math.min(490, seq)) * 60000).toISOString(),
    });

    const overEnded = isLegal && nextBallInOver === 6;
    const rotated = runsBatter % 2 === 1;
    if (isWicket) {
      const nextBatter = battingTeam.players[nextBatterIdx] ?? battingTeam.players[battingTeam.players.length - 1];
      nextBatterIdx += 1;
      if (overEnded) {
        striker = nonStriker;
        nonStriker = nextBatter;
      } else {
        striker = nextBatter;
      }
    } else if (rotated !== overEnded) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }
  }

  return { balls, runs, wickets, nextSeq: seq };
}

export function createAdditionalMatches(options?: { odiLoopCount?: number }): {
  matches: MatchInfo[];
  ballsByMatch: Record<string, BallEvent[]>;
} {
  const odiLoopCount = options?.odiLoopCount ?? 1;
  const now = Date.now();
  const isoOffset = (hours: number) => new Date(now + hours * 3600_000).toISOString();

  // --- COMPLETED ODI: India vs Australia (India wins; Rohit & Virat score centuries) ---
  const indTeam = makeTeam(
    'IND', 'India', 'India', '#0F6B46',
    ['Rohit Sharma', 'Shubman Gill', 'Virat Kohli', 'Shreyas Iyer', 'KL Rahul', 'Rishabh Pant', 'Hardik Pandya', 'Ravindra Jadeja', 'Kuldeep Yadav', 'Jasprit Bumrah', 'Mohammed Shami'],
    ['Jasprit Bumrah', 'Mohammed Shami', 'Hardik Pandya', 'Kuldeep Yadav', 'Ravindra Jadeja'],
    ['W', 'W', 'W', 'L', 'W'], 'ind-odi'
  );
  const ausTeam = makeTeam(
    'AUS', 'Australia', 'Australia', '#C68A1E',
    ['Travis Head', 'Mitchell Marsh', 'Steve Smith', 'Marnus Labuschagne', 'Josh Inglis', 'Glenn Maxwell', 'Marcus Stoinis', 'Pat Cummins', 'Mitchell Starc', 'Adam Zampa', 'Josh Hazlewood'],
    ['Mitchell Starc', 'Josh Hazlewood', 'Pat Cummins', 'Adam Zampa', 'Glenn Maxwell'],
    ['W', 'L', 'W', 'W', 'W'], 'aus-odi'
  );
  const odiLive: MatchInfo = {
    id: 'odi-live',
    title: 'India vs Australia',
    seriesId: 'champions-odi',
    seriesName: 'Champions ODI Cup',
    matchNumber: '12th Match',
    format: 'ODI',
    venue: 'Melbourne Cricket Ground',
    city: 'Melbourne',
    scheduledAt: isoOffset(-4),
    totalOvers: 50,
    maxInnings: 2,
    status: 'completed',
    teams: [indTeam, ausTeam],
    toss: 'India won the toss and elected to bat first',
    currentInnings: 2,
    target: null,
    resultText: null,
    startedAt: isoOffset(-9),
    updatedAt: isoOffset(-1),
    simulatorRunning: false,
    simulatorIntervalMs: 3600,
    loopCount: odiLoopCount,
    lastSeq: 0,
    isDemoLoop: false,
    venueDetails: {
      stadium: 'Melbourne Cricket Ground',
      city: 'Melbourne',
      country: 'Australia',
      capacity: '100,024',
      pitchType: 'Even pace & bounce · Good value for shots square of the wicket',
      avgFirstInningsScore: 282,
      weather: '21°C · Partly cloudy · Humidity 48%',
      umpires: ['Richard Kettleborough', 'Rod Tucker', 'Kumar Dharmasena (TV)'],
    },
    headToHead: {
      totalMatches: 151, teamAWins: 57, teamBWins: 84, drawsOrNoResult: 10,
      recentMeetings: [
        { date: 'Mar 2026', format: 'ODI', venue: 'Dubai', result: 'IND won by 4 wickets', winnerCode: 'IND' },
        { date: 'Nov 2025', format: 'ODI', venue: 'Ahmedabad', result: 'AUS won by 6 wickets', winnerCode: 'AUS' },
        { date: 'Oct 2025', format: 'ODI', venue: 'Chennai', result: 'IND won by 6 wickets', winnerCode: 'IND' },
        { date: 'Sep 2025', format: 'ODI', venue: 'Rajkot', result: 'AUS won by 66 runs', winnerCode: 'AUS' },
        { date: 'Sep 2025', format: 'ODI', venue: 'Indore', result: 'IND won by 99 runs', winnerCode: 'IND' },
      ],
    },
  };
  const odiInn1 = generateIndAusCenturyInnings1({ match: odiLive, startSeq: 0, loopCount: odiLoopCount });
  const odiTarget = odiInn1.runs + 1;
  const odiInn2 = generateSeededInningsBalls({
    match: odiLive,
    innings: 2,
    targetOvers: 50,
    startSeq: odiInn1.nextSeq,
    targetScore: odiTarget,
    maxRuns: Math.max(0, odiInn1.runs - 1),
    rngKey: `odi-live-2-${odiLoopCount}`,
  });
  const odiMargin = Math.max(1, odiInn1.runs - odiInn2.runs);
  odiLive.target = odiTarget;
  odiLive.lastSeq = odiInn2.nextSeq;
  odiLive.resultText = `India won by ${odiMargin} ${odiMargin === 1 ? 'run' : 'runs'}`;

  // --- COMPLETED MATCHES (2 with full ball-by-ball histories & scorecards) ---
  const nzTeam = makeTeam('NZ', 'New Zealand', 'New Zealand', '#0E1713',
    ['Devon Conway', 'Will Young', 'Kane Williamson', 'Rachin Ravindra', 'Daryl Mitchell', 'Tom Latham', 'Glenn Phillips', 'Mitchell Santner', 'Matt Henry', 'Trent Boult', 'Lockie Ferguson'],
    ['Trent Boult', 'Matt Henry', 'Lockie Ferguson', 'Mitchell Santner', 'Rachin Ravindra'],
    ['L', 'W', 'W', 'W', 'L'], 'nz-odi');

  const doneTest: MatchInfo = {
    id: 'wtc-done-1',
    title: 'New Zealand vs Australia',
    seriesId: 'world-test', seriesName: 'World Test Championship', matchNumber: '1st Test',
    format: 'Test', venue: 'Basin Reserve', city: 'Wellington',
    scheduledAt: isoOffset(-120), totalOvers: 90, maxInnings: 4, status: 'completed',
    teams: [nzTeam, ausTeam], toss: 'Australia won the toss and opted to field',
    currentInnings: 4, target: null, resultText: 'Australia won by 6 wickets',
    startedAt: isoOffset(-120), updatedAt: isoOffset(-30),
    simulatorRunning: false, simulatorIntervalMs: 3000, loopCount: 1, lastSeq: 0,
    venueDetails: { stadium: 'Basin Reserve', city: 'Wellington', country: 'New Zealand', capacity: '11,600', pitchType: 'Seam movement · Firm surface on days 3–4', avgFirstInningsScore: 305, weather: '16°C · Windy & partly sunny', umpires: ['Kumar Dharmasena', 'Rod Tucker', 'Chris Gaffaney (TV)'] },
    headToHead: { totalMatches: 62, teamAWins: 8, teamBWins: 36, drawsOrNoResult: 18, recentMeetings: [
      { date: 'Mar 2024', format: 'Test', venue: 'Christchurch', result: 'AUS won by 3 wickets', winnerCode: 'AUS' },
      { date: 'Feb 2024', format: 'Test', venue: 'Wellington', result: 'AUS won by 172 runs', winnerCode: 'AUS' },
    ]},
  };
  const t1 = generateSeededInningsBalls({ match: doneTest, innings: 1, targetOvers: 45, startSeq: 0, rngKey: 'done-test-1' });
  const t2 = generateSeededInningsBalls({ match: doneTest, innings: 2, targetOvers: 48, startSeq: t1.nextSeq, rngKey: 'done-test-2' });
  const t3 = generateSeededInningsBalls({ match: doneTest, innings: 3, targetOvers: 40, startSeq: t2.nextSeq, rngKey: 'done-test-3' });
  const testTarget = Math.max(120, t1.runs + t3.runs - t2.runs + 1);
  const t4 = generateSeededInningsBalls({ match: doneTest, innings: 4, targetOvers: 45, startSeq: t3.nextSeq, targetScore: testTarget, rngKey: 'done-test-4' });
  doneTest.target = testTarget;
  doneTest.lastSeq = t4.nextSeq;
  doneTest.resultText = t4.runs >= testTarget
    ? `Australia won by ${10 - t4.wickets} wickets`
    : `New Zealand won by ${Math.max(1, testTarget - 1 - t4.runs)} runs`;

  const capTeam = makeTeam('CAP', 'Cape Town Blitz', 'Cape Town', '#0F6B46',
    ['Ryan Rickelton', 'Rassie van der Dussen', 'Dewald Brevis', 'Liam Livingstone', 'George Linde', 'Sam Curran', 'Delano Potgieter', 'Rashid Khan', 'Kagiso Rabada', 'Nuwan Thushara', 'Beuran Hendricks'],
    ['Kagiso Rabada', 'Rashid Khan', 'Sam Curran', 'Nuwan Thushara', 'George Linde'],
    ['L', 'W', 'L', 'W', 'W'], 'cap-gt20');
  const dubTeam = makeTeam('DUB', 'Dubai Falcons', 'Dubai', '#C68A1E',
    ['Rahmanullah Gurbaz', 'Alex Hales', 'Sam Billings', 'Sikandar Raza', 'Rovman Powell', 'Azmatullah Omarzai', 'Wanindu Hasaranga', 'Chris Jordan', 'Fazalhaq Farooqi', 'Jake Ball', 'Aayan Khan'],
    ['Fazalhaq Farooqi', 'Chris Jordan', 'Wanindu Hasaranga', 'Sikandar Raza', 'Azmatullah Omarzai'],
    ['L', 'L', 'W', 'L', 'L'], 'dub-gt20');
  const doneGT20: MatchInfo = {
    id: 'gt20-done-1',
    title: 'Cape Town Blitz vs Dubai Falcons',
    seriesId: 'global-t20', seriesName: 'Global T20 Showcase', matchNumber: 'Match 10',
    format: 'T20', venue: 'Newlands Stadium', city: 'Cape Town',
    scheduledAt: isoOffset(-44), totalOvers: 20, maxInnings: 2, status: 'completed',
    teams: [capTeam, dubTeam], toss: 'Cape Town Blitz won the toss and elected to bat first',
    currentInnings: 2, target: null, resultText: null,
    startedAt: isoOffset(-44), updatedAt: isoOffset(-40),
    simulatorRunning: false, simulatorIntervalMs: 3000, loopCount: 1, lastSeq: 0,
    venueDetails: { stadium: 'Newlands Stadium', city: 'Cape Town', country: 'South Africa', capacity: '25,000', pitchType: 'True pace with Table Mountain breeze', avgFirstInningsScore: 171, weather: '22°C · Clear evening', umpires: ['Allahudien Paleker', 'Bongani Jele', 'Lubabalo Gcuma (TV)'] },
    headToHead: { totalMatches: 6, teamAWins: 4, teamBWins: 2, drawsOrNoResult: 0, recentMeetings: [
      { date: 'Jan 2026', format: 'T20', venue: 'Dubai', result: 'CAP won by 22 runs', winnerCode: 'CAP' },
      { date: 'Jan 2025', format: 'T20', venue: 'Cape Town', result: 'DUB won by 5 wickets', winnerCode: 'DUB' },
    ]},
  };
  const g1 = generateSeededInningsBalls({ match: doneGT20, innings: 1, targetOvers: 20, startSeq: 0, rngKey: 'done-gt20-1' });
  const g2 = generateSeededInningsBalls({ match: doneGT20, innings: 2, targetOvers: 20, startSeq: g1.nextSeq, targetScore: g1.runs + 1, rngKey: 'done-gt20-2' });
  doneGT20.target = g1.runs + 1;
  doneGT20.lastSeq = g2.nextSeq;
  doneGT20.resultText = g2.runs >= g1.runs + 1
    ? `Dubai won by ${10 - g2.wickets} wickets`
    : g2.runs === g1.runs ? 'Match tied' : `Cape Town won by ${g1.runs - g2.runs} runs`;

  return {
    matches: [odiLive, doneTest, doneGT20],
    ballsByMatch: {
      'odi-live': [...odiInn1.balls, ...odiInn2.balls],
      'wtc-done-1': [...t1.balls, ...t2.balls, ...t3.balls, ...t4.balls],
      'gt20-done-1': [...g1.balls, ...g2.balls],
    },
  };
}
