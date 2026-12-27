import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBallCommentaryByStyle,
  normalizeCommentaryStyle,
} from './commentaryStyles';
import type { BallEvent } from './types';

function makeBall(overrides: Partial<BallEvent>): BallEvent {
  return {
    id: 'b1',
    matchId: 'demo',
    seq: 10,
    innings: 1,
    over: 2,
    ballInOver: 3,
    overNotation: '1.3',
    isLegal: true,
    batter: 'Virat Kohli',
    nonStriker: 'Rohit Sharma',
    bowler: 'Jasprit Bumrah',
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
      runs: 42,
      wickets: 1,
      overs: '1.3',
      legalBalls: 9,
      runRate: 28,
    },
    factText: 'Dot ball',
    commentary: null,
    commentaryStatus: 'ready',
    timestamp: '2026-12-27T10:00:00.000Z',
    ...overrides,
  };
}

test('normalizeCommentaryStyle defaults safely to professional', () => {
  assert.equal(normalizeCommentaryStyle('enthusiastic'), 'enthusiastic');
  assert.equal(normalizeCommentaryStyle(' ENTHUSIASTIC '), 'enthusiastic');
  assert.equal(normalizeCommentaryStyle('professional'), 'professional');
  assert.equal(normalizeCommentaryStyle('unknown'), 'professional');
  assert.equal(normalizeCommentaryStyle(null), 'professional');
  assert.equal(normalizeCommentaryStyle(undefined), 'professional');
});

test('formatBallCommentaryByStyle produces distinct grounded lines across all delivery outcomes', () => {
  const cases: Array<Partial<BallEvent>> = [
    { runsBatter: 0, totalRuns: 0 },
    { runsBatter: 1, totalRuns: 1 },
    { runsBatter: 4, totalRuns: 4 },
    { runsBatter: 6, totalRuns: 6 },
    { isWicket: true, wicketType: 'caught', dismissedBatter: 'Virat Kohli', fielder: 'Steve Smith' },
    { isWicket: true, wicketType: 'bowled', dismissedBatter: 'Virat Kohli' },
    { isLegal: false, extraType: 'wide', runsExtras: 1, totalRuns: 1 },
    { isLegal: false, extraType: 'noball', runsBatter: 4, runsExtras: 1, totalRuns: 5 },
    { extraType: 'legbye', runsExtras: 2, totalRuns: 2 },
  ];

  for (const overrides of cases) {
    const ball = makeBall(overrides);
    const prof = formatBallCommentaryByStyle(ball, 'professional');
    const enth = formatBallCommentaryByStyle(ball, 'enthusiastic');

    assert.ok(prof.length > 10, 'professional commentary should be non-empty');
    assert.ok(enth.length > 10, 'enthusiastic commentary should be non-empty');
    assert.notEqual(prof, enth, 'professional and enthusiastic lines must differ');

    // Grounding: exact player name & score appear in both
    assert.ok(prof.includes('42/1'), `professional missing score: ${prof}`);
    assert.ok(enth.includes('42/1'), `enthusiastic missing score: ${enth}`);
    assert.ok(prof.includes('Jasprit Bumrah'), `professional missing bowler: ${prof}`);
    assert.ok(enth.includes('Jasprit Bumrah'), `enthusiastic missing bowler: ${enth}`);
  }
});
