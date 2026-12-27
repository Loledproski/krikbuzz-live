import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchInfo,
  PredictionBucket,
  PredictionRecord,
  UserRole,
} from './types';

export interface DemoBotProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  style: 'analytical' | 'bowling' | 'batting' | 'tactical';
}

export const DEMO_BOT_MATCH_ID = 'demo';
export const HIDE_DEMO_BOTS_STORAGE_KEY = 'krikbuzz:hide-demo-bots';
export const BOT_CHAT_MIN_BALL_GAP = 2; // Quiet cadence: never post back-to-back on consecutive deliveries

export const DEMO_BOT_PROFILES: readonly DemoBotProfile[] = [
  {
    id: 'bot:ravi-stats',
    email: 'bot-ravi@demo.local',
    name: 'Ravi (Stats)',
    role: 'bot',
    style: 'analytical',
  },
  {
    id: 'bot:priya-yorker',
    email: 'bot-priya@demo.local',
    name: 'Priya (Yorker)',
    role: 'bot',
    style: 'bowling',
  },
  {
    id: 'bot:dev-boundary',
    email: 'bot-dev@demo.local',
    name: 'Dev (Boundary)',
    role: 'bot',
    style: 'batting',
  },
  {
    id: 'bot:tara-spin',
    email: 'bot-tara@demo.local',
    name: 'Tara (Spin)',
    role: 'bot',
    style: 'tactical',
  },
] as const;

export function isBotAllowedForMatch(matchId: string): boolean {
  return matchId === DEMO_BOT_MATCH_ID;
}

export function isBotUserId(userId: string): boolean {
  return userId.startsWith('bot:');
}

export function isBotMessage(msg: Pick<ChatMessage, 'userId' | 'role' | 'isBot'>): boolean {
  return msg.isBot === true || msg.role === 'bot' || isBotUserId(msg.userId);
}

export function isBotLeaderboardEntry(entry: Pick<LeaderboardEntry, 'userId' | 'isBot'>): boolean {
  return entry.isBot === true || isBotUserId(entry.userId);
}

export interface BotChatState {
  lastBotSeq: number;
  turnIndex: number;
}

function formatLine(bot: DemoBotProfile, ball: BallEvent, match: MatchInfo): string | null {
  const batterLast = ball.batter.split(' ').pop() ?? ball.batter;
  const bowlerLast = ball.bowler.split(' ').pop() ?? ball.bowler;
  const total = `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`;

  if (ball.isWicket) {
    const victim = (ball.dismissedBatter ?? ball.batter).split(' ').pop() ?? ball.batter;
    switch (bot.style) {
      case 'bowling':
        return `Huge breakthrough by ${bowlerLast}! ${victim} goes and it's ${total}.`;
      case 'analytical':
        return `Wicket at ${ball.scoreAfter.overs} — ${victim} dismissed, pressure shifts to the new pair.`;
      case 'batting':
        return `Tough break for ${victim}. Batting side needs a steady rebuild from ${total}.`;
      case 'tactical':
        return `Clever bowling change pays off. ${bowlerLast} breaks the partnership right on cue.`;
    }
  }

  if (ball.runsBatter === 6) {
    switch (bot.style) {
      case 'batting':
        return `Launched over the rope by ${batterLast}! Clean swing off ${bowlerLast}.`;
      case 'analytical':
        return `Six! Run rate jumps to ${ball.scoreAfter.runRate.toFixed(2)} at ${total}.`;
      case 'bowling':
        return `${bowlerLast} missed the mark there — punished straight into the stands.`;
      case 'tactical':
        return `That six releases the pressure. Bowler has to adjust lengths immediately.`;
    }
  }

  if (ball.runsBatter === 4) {
    switch (bot.style) {
      case 'batting':
        return `Crisp boundary from ${batterLast} — found the gap nicely off ${bowlerLast}.`;
      case 'analytical':
        return `Four runs moves the score to ${total} (${ball.scoreAfter.overs} ov).`;
      case 'bowling':
        return `Too much width from ${bowlerLast} there, easy pickings for ${batterLast}.`;
      case 'tactical':
        return `Smart placement from ${batterLast}, testing the field settings on ${match.format}.`;
    }
  }

  return null;
}

/**
 * Quiet Demo Arena bot reaction selector:
 * - Strictly disabled for all matches other than 'demo'.
 * - Reacts ONLY to fours, sixes, and wickets (never dot balls or singles).
 * - Enforces a minimum ball gap cooldown between bot messages so chat stays calm.
 */
export function pickBotReactionForBall(
  matchId: string,
  ball: BallEvent,
  match: MatchInfo,
  state: BotChatState
): { bot: DemoBotProfile; text: string; nextState: BotChatState } | null {
  if (!isBotAllowedForMatch(matchId)) return null;
  const isMajorEvent = ball.isWicket || ball.runsBatter === 6 || ball.runsBatter === 4;
  if (!isMajorEvent) return null;
  if (state.lastBotSeq > 0 && ball.seq - state.lastBotSeq < BOT_CHAT_MIN_BALL_GAP) {
    return null;
  }

  const bot = DEMO_BOT_PROFILES[state.turnIndex % DEMO_BOT_PROFILES.length];
  const text = formatLine(bot, ball, match);
  if (!text) return null;

  return {
    bot,
    text,
    nextState: {
      lastBotSeq: ball.seq,
      turnIndex: (state.turnIndex + 1) % DEMO_BOT_PROFILES.length,
    },
  };
}

/**
 * Generates deterministic, non-cheating over predictions for the Demo Arena bots
 * before an over starts. Always returns [] for non-'demo' matches.
 */
export function buildBotPredictionsForOver(params: {
  matchId: string;
  innings: 1 | 2;
  over: number;
  existingPredictions: PredictionRecord[];
  currentRunRate: number;
  nowIso: string;
}): PredictionRecord[] {
  const { matchId, innings, over, existingPredictions, currentRunRate, nowIso } = params;
  if (!isBotAllowedForMatch(matchId)) return [];
  if (over <= 0) return [];

  const created: PredictionRecord[] = [];
  const rr = Number.isFinite(currentRunRate) && currentRunRate > 0 ? currentRunRate : 8.0;

  DEMO_BOT_PROFILES.forEach((bot, idx) => {
    const alreadyPicked = existingPredictions.some(
      (p) => p.userId === bot.id && p.innings === innings && p.over === over
    );
    if (alreadyPicked) return;

    // Deterministic spread across the 3 buckets biased by bot personality & run rate
    const hash = (over * 7 + innings * 13 + idx * 19) % 10;
    let bucket: PredictionBucket;
    if (bot.style === 'batting') {
      bucket = hash < 2 ? '0-5' : hash < 6 ? '6-10' : '11+';
    } else if (bot.style === 'bowling') {
      bucket = hash < 4 ? '0-5' : hash < 8 ? '6-10' : '11+';
    } else if (bot.style === 'analytical') {
      bucket = rr < 6.5 ? (hash < 6 ? '0-5' : '6-10') : rr > 9.5 ? (hash < 5 ? '11+' : '6-10') : '6-10';
    } else {
      bucket = hash < 3 ? '0-5' : hash < 7 ? '6-10' : '11+';
    }

    created.push({
      id: `pred-${matchId}-${bot.id}-i${innings}-o${over}`,
      matchId,
      userId: bot.id,
      userName: bot.name,
      innings,
      over,
      bucket,
      status: 'pending',
      actualRuns: null,
      actualBucket: null,
      pointsAwarded: 0,
      createdAt: nowIso,
      scoredAt: null,
    });
  });

  return created;
}

export function filterChatMessagesForBots(messages: ChatMessage[], hideBots: boolean): ChatMessage[] {
  if (!hideBots) return messages;
  return messages.filter((msg) => !isBotMessage(msg));
}

export function filterLeaderboardForBots(
  entries: LeaderboardEntry[],
  hideBots: boolean
): LeaderboardEntry[] {
  if (!hideBots) return entries;
  const visible = entries
    .filter((entry) => !isBotLeaderboardEntry(entry))
    .map((entry) => ({ ...entry }));
  let currentRank = 1;
  for (let i = 0; i < visible.length; i += 1) {
    if (i > 0 && visible[i].points < visible[i - 1].points) {
      currentRank = i + 1;
    }
    visible[i].rank = currentRank;
  }
  return visible;
}
