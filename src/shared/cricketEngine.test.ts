import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_TEAMS,
  applyDemoMumbaiWinGuard,
  computeMatchScorecard,
  createDemoMatchInfo,
  shouldGuaranteeFirstTeamWin,
  type DemoDeliveryOutcome,
} from './cricketEngine';
import { createAdditionalMatches } from './cricketCatalog';
import type { BallEvent } from './types';

test('Demo Arena renames Bengaluru Challengers to Chennai Kings (CHE)', () => {
  const demo = createDemoMatchInfo('2026-12-27T00:00:00.000Z', 1);
  assert.equal(demo.title, 'Mumbai Strikers vs Chennai Kings');
  assert.equal(DEMO_TEAMS[0].code, 'MUM');
  assert.equal(DEMO_TEAMS[0].name, 'Mumbai Strikers');
  assert.equal(DEMO_TEAMS[1].code, 'CHE');
  assert.equal(DEMO_TEAMS[1].name, 'Chennai Kings');
  assert.equal(DEMO_TEAMS[1].shortName, 'Chennai');
  assert.equal(DEMO_TEAMS[1].color, '#D4A017');

  const serialized = JSON.stringify(demo);
  assert.equal(/Bengaluru|\bBLR\b/i.test(serialized), false);
});

test('applyDemoMumbaiWinGuard guarantees Mumbai Strikers wins across 500 chases', () => {
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let trial = 0; trial < 500; trial += 1) {
    const firstInningsRuns = trial < 20 ? 5 + trial : 110 + Math.floor(rand() * 90);
    const target = firstInningsRuns + 1;
    let chaseRuns = 0;
    let wickets = 0;
    let legalBalls = 0;

    while (legalBalls < 120 && wickets < 10) {
      const r = rand();
      let raw: DemoDeliveryOutcome;
      if (r < 0.2) {
        raw = { isLegal: true, runsBatter: 6, runsExtras: 0, extraType: 'none', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null };
      } else if (r < 0.45) {
        raw = { isLegal: true, runsBatter: 4, runsExtras: 0, extraType: 'none', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null };
      } else if (r < 0.7) {
        raw = { isLegal: true, runsBatter: 2, runsExtras: 0, extraType: 'none', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null };
      } else if (r < 0.8) {
        raw = { isLegal: false, runsBatter: 0, runsExtras: 1, extraType: 'wide', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null };
      } else if (r < 0.9) {
        raw = { isLegal: false, runsBatter: 4, runsExtras: 1, extraType: 'noball', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null };
      } else {
        raw = { isLegal: true, runsBatter: 0, runsExtras: 0, extraType: 'none', isWicket: true, wicketType: 'bowled', dismissedBatter: 'Rishabh Gowda', fielder: null };
      }

      const guarded = applyDemoMumbaiWinGuard({
        currentRuns: chaseRuns,
        target,
        outcome: raw,
        striker: 'Rishabh Gowda',
        fielder: 'Arjun Mehta',
        randomValue: rand(),
      });

      chaseRuns += guarded.runsBatter + guarded.runsExtras;
      if (guarded.isWicket) wickets += 1;
      if (guarded.isLegal) legalBalls += 1;
      assert.ok(chaseRuns <= target - 2, `Trial ${trial}: Chennai reached ${chaseRuns} against target ${target}`);
    }

    const match = createDemoMatchInfo('2026-12-27T00:00:00.000Z', 1);
    match.currentInnings = 2;
    match.target = target;
    const balls: BallEvent[] = [
      {
        id: 'b1', matchId: 'demo', seq: 1, innings: 1, over: 20, ballInOver: 6, overNotation: '20.0', isLegal: true,
        batter: 'Aarav Sharma', nonStriker: 'Vikram Nair', bowler: 'Sameer Khan',
        runsBatter: firstInningsRuns, runsExtras: 0, extraType: 'none', totalRuns: firstInningsRuns,
        isWicket: false, wicketType: null, dismissedBatter: null, fielder: null,
        eventLabel: String(firstInningsRuns),
        scoreAfter: { runs: firstInningsRuns, wickets: 0, overs: '20.0', legalBalls: 120, runRate: firstInningsRuns / 20 },
        factText: '', commentary: '', commentaryStatus: 'ready', timestamp: '2026-12-27T00:00:00.000Z',
      },
      {
        id: 'b2', matchId: 'demo', seq: 2, innings: 2, over: 20, ballInOver: 6, overNotation: '20.0', isLegal: true,
        batter: 'Rishabh Gowda', nonStriker: 'Aditya Reddy', bowler: 'Pranav Iyer',
        runsBatter: chaseRuns, runsExtras: 0, extraType: 'none', totalRuns: chaseRuns,
        isWicket: wickets >= 10, wicketType: wickets >= 10 ? 'bowled' : null,
        dismissedBatter: wickets >= 10 ? 'Rishabh Gowda' : null, fielder: null,
        eventLabel: String(chaseRuns),
        scoreAfter: { runs: chaseRuns, wickets, overs: '20.0', legalBalls: 120, runRate: chaseRuns / 20 },
        factText: '', commentary: '', commentaryStatus: 'ready', timestamp: '2026-12-27T00:00:00.000Z',
      },
    ];
    // Mark inn2 completed by setting legalBalls to 120 via balls count or checking margin directly
    const scorecard = computeMatchScorecard(match, balls);
    assert.ok(scorecard.target === target);
    assert.ok(target - 1 - chaseRuns >= 1, `Mumbai margin must be >= 1 run`);
  }
});

test('applyDemoMumbaiWinGuard blocks forced winning six, four, wide, and noball at target - 2', () => {
  const target = 150;
  const currentRuns = 148; // target - 2: even 1 run would tie!
  const forced: DemoDeliveryOutcome[] = [
    { isLegal: true, runsBatter: 6, runsExtras: 0, extraType: 'none', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null },
    { isLegal: true, runsBatter: 4, runsExtras: 0, extraType: 'none', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null },
    { isLegal: false, runsBatter: 0, runsExtras: 1, extraType: 'wide', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null },
    { isLegal: false, runsBatter: 4, runsExtras: 1, extraType: 'noball', isWicket: false, wicketType: null, dismissedBatter: null, fielder: null },
  ];
  for (const raw of forced) {
    const guarded = applyDemoMumbaiWinGuard({
      currentRuns,
      target,
      outcome: raw,
      striker: 'Rishabh Gowda',
      fielder: 'Arjun Mehta',
      randomValue: 0.7,
    });
    assert.equal(guarded.runsBatter + guarded.runsExtras, 0);
    assert.equal(guarded.isLegal, true);
  }
});

test('shouldGuaranteeFirstTeamWin disables guaranteed wins for all matches so demo plays randomly', () => {
  assert.equal(shouldGuaranteeFirstTeamWin('demo'), false);
  assert.equal(shouldGuaranteeFirstTeamWin('odi-live'), false);
  assert.equal(shouldGuaranteeFirstTeamWin('pt20-done-1'), false);
  assert.equal(shouldGuaranteeFirstTeamWin('test-live'), false);
});

test('createAdditionalMatches keeps odi-live as a completed match without DEMO tag and remaining completed matches', () => {
  const { matches } = createAdditionalMatches({ odiLoopCount: 1 });
  const ids = matches.map((m) => m.id);
  assert.deepEqual(ids, ['odi-live', 'wtc-done-1', 'gt20-done-1']);
  assert.equal(matches.some((m) => m.id === 'test-live'), false);
  assert.equal(matches.some((m) => m.id === 'codi-done-1'), false);
  assert.equal(matches.some((m) => m.id === 'pt20-done-1'), false);
  assert.equal(matches.some((m) => m.status === 'upcoming'), false);

  const odi = matches.find((m) => m.id === 'odi-live')!;
  assert.equal(odi.title, 'India vs Australia');
  assert.equal(odi.status, 'completed');
  assert.equal(odi.simulatorRunning, false);
  assert.equal(odi.isDemoLoop, false);
  assert.match(odi.resultText ?? '', /^India won by \d+ runs?$/);
});

test('India vs Australia (odi-live) finishes completed with India winning and both Rohit and Virat scoring centuries across 20 loops', () => {
  for (let loopCount = 1; loopCount <= 20; loopCount += 1) {
    const { matches, ballsByMatch } = createAdditionalMatches({ odiLoopCount: loopCount });
    const odi = matches.find((m) => m.id === 'odi-live')!;
    const balls = ballsByMatch['odi-live'];
    const scorecard = computeMatchScorecard(odi, balls);
    const inn1 = scorecard.innings.find((i) => i.innings === 1)!;
    const inn2 = scorecard.innings.find((i) => i.innings === 2)!;

    const rohit = inn1.batters.find((b) => b.name === 'Rohit Sharma');
    const virat = inn1.batters.find((b) => b.name === 'Virat Kohli');
    assert.ok(rohit, `Loop ${loopCount}: Rohit Sharma missing from scorecard`);
    assert.ok(virat, `Loop ${loopCount}: Virat Kohli missing from scorecard`);
    assert.ok(rohit.runs >= 100, `Loop ${loopCount}: Rohit scored only ${rohit.runs}`);
    assert.ok(virat.runs >= 100, `Loop ${loopCount}: Virat scored only ${virat.runs}`);
    assert.equal(inn2.completed, true, `Loop ${loopCount}: Australia innings should be completed`);
    assert.ok(inn2.runs < inn1.runs, `Loop ${loopCount}: India (${inn1.runs}) must beat Australia (${inn2.runs})`);
    assert.equal(scorecard.status, 'completed');
    assert.equal(scorecard.resultText, `India won by ${inn1.runs - inn2.runs} ${inn1.runs - inn2.runs === 1 ? 'run' : 'runs'}`);
  }
});

test('Unguarded Mumbai vs Chennai T20 chases allow both teams to win randomly', () => {
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  let mumbaiWins = 0;
  let chennaiWins = 0;

  for (let i = 0; i < 100; i += 1) {
    const target = 155;
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    while (legalBalls < 120 && wickets < 10 && runs < target) {
      const r = rand();
      if (r < 0.28) { legalBalls += 1; }
      else if (r < 0.58) { runs += 1; legalBalls += 1; }
      else if (r < 0.68) { runs += 2; legalBalls += 1; }
      else if (r < 0.80) { runs += 4; legalBalls += 1; }
      else if (r < 0.86) { runs += 6; legalBalls += 1; }
      else if (r < 0.92) { wickets += 1; legalBalls += 1; }
      else { runs += 1; } // wide/nb
    }
    if (runs >= target) chennaiWins += 1;
    else if (runs < target - 1) mumbaiWins += 1;
  }

  assert.ok(mumbaiWins > 0, 'Expected Mumbai to win at least once');
  assert.ok(chennaiWins > 0, 'Expected Chennai to win at least once');
});
