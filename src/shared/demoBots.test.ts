import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_CHAT_MIN_BALL_GAP,
  buildBotPredictionsForOver,
  DEMO_BOT_MATCH_ID,
  DEMO_BOT_PROFILES,
  filterChatMessagesForBots,
  filterLeaderboardForBots,
  isBotAllowedForMatch,
  pickBotReactionForBall,
} from './demoBots';
import type { BallEvent, ChatMessage, LeaderboardEntry, MatchInfo } from './types';

const sampleMatch: MatchInfo = {
  id: 'demo',
  title: 'Demo Arena',
  seriesName: 'Sandbox',
  format: 'T20',
  venue: 'Test Ground',
  city: 'Mumbai',
  totalOvers: 20,
  status: 'live',
  teams: [
    { code: 'TA', name: 'Team A', shortName: 'TA', color: '#059669', players: ['Virat Kohli'], bowlers: ['Jasprit Bumrah'] },
    { code: 'TB', name: 'Team B', shortName: 'TB', color: '#0284c7', players: ['Steve Smith'], bowlers: ['Mitchell Starc'] },
  ],
  toss: 'Team A won the toss and elected to bat',
  currentInnings: 1,
  target: null,
  resultText: null,
  startedAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:00:00.000Z',
  simulatorRunning: true,
  simulatorIntervalMs: 3000,
  loopCount: 0,
  lastSeq: 1,
  isDemoLoop: true,
};

function makeBall(overrides: Partial<BallEvent>): BallEvent {
  return {
    id: `b-${overrides.seq ?? 1}`,
    matchId: 'demo',
    seq: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    overNotation: '0.1',
    isLegal: true,
    batter: 'Virat Kohli',
    nonStriker: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runsBatter: 0,
    runsExtras: 0,
    extraType: 'none',
    totalRuns: 0,
    isWicket: false,
    wicketType: null,
    dismissedBatter: null,
    fielder: null,
    eventLabel: '0',
    scoreAfter: {
      runs: 10,
      wickets: 0,
      overs: '1.1',
      legalBalls: 7,
      runRate: 8.57,
    },
    factText: 'Dot ball',
    commentary: null,
    commentaryStatus: 'ready',
    timestamp: '2026-12-27T10:00:00.000Z',
    ...overrides,
  };
}

test('isBotAllowedForMatch restricts bots strictly to demo match only', () => {
  assert.equal(DEMO_BOT_MATCH_ID, 'demo');
  assert.equal(DEMO_BOT_PROFILES.length, 4);
  assert.equal(isBotAllowedForMatch('demo'), true);
  assert.equal(isBotAllowedForMatch('odi-live'), false);
  assert.equal(isBotAllowedForMatch('test-live'), false);
  assert.equal(isBotAllowedForMatch('sportscore:south-africa-vs-england:2026-12-26'), false);
  assert.equal(isBotAllowedForMatch('cricapi:123'), false);
});

test('pickBotReactionForBall reacts only to 4/6/W in demo with minimum ball gap cooldown', () => {
  const initialState = { lastBotSeq: 0, turnIndex: 0 };

  // Never reacts in non-demo matches even on a wicket
  assert.equal(pickBotReactionForBall('odi-live', makeBall({ seq: 5, isWicket: true }), sampleMatch, initialState), null);
  assert.equal(pickBotReactionForBall('test-live', makeBall({ seq: 5, runsBatter: 6 }), sampleMatch, initialState), null);

  // Ignores dot balls and singles
  assert.equal(pickBotReactionForBall('demo', makeBall({ seq: 1, runsBatter: 0 }), sampleMatch, initialState), null);
  assert.equal(pickBotReactionForBall('demo', makeBall({ seq: 2, runsBatter: 1 }), sampleMatch, initialState), null);

  // Reacts to a boundary (4)
  const first = pickBotReactionForBall('demo', makeBall({ seq: 3, runsBatter: 4 }), sampleMatch, initialState);
  assert.ok(first);
  assert.equal(first.bot.id, DEMO_BOT_PROFILES[0].id);
  assert.equal(first.nextState.lastBotSeq, 3);
  assert.equal(first.nextState.turnIndex, 1);

  // Enforces minimum ball gap cooldown (BOT_CHAT_MIN_BALL_GAP = 2)
  assert.equal(BOT_CHAT_MIN_BALL_GAP, 2);
  assert.equal(
    pickBotReactionForBall('demo', makeBall({ seq: 4, runsBatter: 6 }), sampleMatch, first.nextState),
    null
  );

  // Allows reaction once cooldown elapsed and rotates to next bot
  const second = pickBotReactionForBall('demo', makeBall({ seq: 5, runsBatter: 6 }), sampleMatch, first.nextState);
  assert.ok(second);
  assert.equal(second.bot.id, DEMO_BOT_PROFILES[1].id);

  // Reacts to a wicket
  const third = pickBotReactionForBall(
    'demo',
    makeBall({ seq: 8, isWicket: true, dismissedBatter: 'Virat Kohli' }),
    sampleMatch,
    second.nextState
  );
  assert.ok(third);
  assert.equal(third.bot.id, DEMO_BOT_PROFILES[2].id);
  assert.match(third.text, /Kohli/);
});

test('buildBotPredictionsForOver creates 4 unique predictions only for demo match', () => {
  const nowIso = '2026-12-27T10:00:00.000Z';
  assert.deepEqual(
    buildBotPredictionsForOver({
      matchId: 'odi-live',
      innings: 1,
      over: 3,
      existingPredictions: [],
      currentRunRate: 7.5,
      nowIso,
    }),
    []
  );

  const created = buildBotPredictionsForOver({
    matchId: 'demo',
    innings: 1,
    over: 3,
    existingPredictions: [],
    currentRunRate: 8.2,
    nowIso,
  });
  assert.equal(created.length, 4);
  assert.equal(new Set(created.map((p) => p.userId)).size, 4);
  assert.ok(created.every((p) => p.status === 'pending' && ['0-5', '6-10', '11+'].includes(p.bucket)));

  // Idempotent: skips already placed picks
  const repeat = buildBotPredictionsForOver({
    matchId: 'demo',
    innings: 1,
    over: 3,
    existingPredictions: created,
    currentRunRate: 8.2,
    nowIso,
  });
  assert.equal(repeat.length, 0);
});

test('filterChatMessagesForBots and filterLeaderboardForBots hide bots and renumber ranks cleanly', () => {
  const messages: ChatMessage[] = [
    {
      id: 'm1',
      matchId: 'demo',
      userId: 'user:alice',
      userName: 'Alice',
      role: 'fan',
      text: 'Great start!',
      timestamp: '2026-12-27T10:00:00Z',
    },
    {
      id: 'm2',
      matchId: 'demo',
      userId: 'bot:ravi-stats',
      userName: 'Ravi (Stats)',
      role: 'bot',
      isBot: true,
      text: 'Four runs!',
      timestamp: '2026-12-27T10:00:05Z',
    },
  ];
  assert.equal(filterChatMessagesForBots(messages, false).length, 2);
  const filteredMsgs = filterChatMessagesForBots(messages, true);
  assert.equal(filteredMsgs.length, 1);
  assert.equal(filteredMsgs[0].id, 'm1');

  const board: LeaderboardEntry[] = [
    { rank: 1, userId: 'bot:ravi-stats', name: 'Ravi (Stats)', isBot: true, points: 30, exactHits: 3, closeHits: 0, misses: 1, totalPredictions: 4 },
    { rank: 2, userId: 'user:alice', name: 'Alice', points: 20, exactHits: 2, closeHits: 0, misses: 1, totalPredictions: 3 },
    { rank: 2, userId: 'user:bob', name: 'Bob', points: 20, exactHits: 2, closeHits: 0, misses: 2, totalPredictions: 4 },
    { rank: 4, userId: 'bot:tara-spin', name: 'Tara (Spin)', isBot: true, points: 10, exactHits: 1, closeHits: 0, misses: 2, totalPredictions: 3 },
    { rank: 5, userId: 'user:cara', name: 'Cara', points: 10, exactHits: 1, closeHits: 0, misses: 1, totalPredictions: 2 },
  ];

  assert.equal(filterLeaderboardForBots(board, false).length, 5);
  const filteredBoard = filterLeaderboardForBots(board, true);
  assert.deepEqual(
    filteredBoard.map((e) => ({ id: e.userId, rank: e.rank })),
    [
      { id: 'user:alice', rank: 1 },
      { id: 'user:bob', rank: 1 },
      { id: 'user:cara', rank: 3 },
    ]
  );
});
