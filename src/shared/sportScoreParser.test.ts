import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDetailSnapshotToRecord,
  ballsToCricketOvers,
  buildSportScoreExternalId,
  classifySportScorePhase,
  computeInningsTotals,
  extractSportScoreSlug,
  hasDuplicateLiveScoreAnomaly,
  inferSportScoreMatchType,
  mergeSportScoreMatches,
  normalizeSportScoreDetail,
  normalizeSportScoreMatch,
  parseSportScoreOvers,
  pickFresherRealScores,
  reconcileScoresWithScorecard,
  type RawSportScoreMatch,
} from './sportScoreParser';
import { verifyRealMatchParity } from './realMatchParser';

test('extractSportScoreSlug and buildSportScoreExternalId handle slug, url, and missing fields', () => {
  assert.equal(extractSportScoreSlug({ slug: 'india-vs-australia' }), 'india-vs-australia');
  assert.equal(
    extractSportScoreSlug({ url: 'https://sportscore.com/cricket/england-vs-south-africa/' }),
    'england-vs-south-africa'
  );
  assert.equal(extractSportScoreSlug({}), null);

  assert.equal(buildSportScoreExternalId({ id: 'abc-123', slug: 'x' }), 'abc-123');
  assert.equal(
    buildSportScoreExternalId({ slug: 'eng-vs-sa', time: '2026-12-26T08:00:00Z' }),
    'eng-vs-sa:2026-12-26'
  );
  assert.equal(buildSportScoreExternalId({ slug: 'eng-vs-sa' }), 'eng-vs-sa');
  assert.equal(buildSportScoreExternalId({}), null);
});

test('inferSportScoreMatchType and parseSportScoreOvers classify formats accurately', () => {
  assert.equal(inferSportScoreMatchType('Abu Dhabi T10', 'A vs B'), 't10');
  assert.equal(inferSportScoreMatchType('Big Bash League 2026', 'Stars vs Sixers'), 't20');
  assert.equal(inferSportScoreMatchType('Super Smash', 'Otago vs Canterbury'), 't20');
  assert.equal(inferSportScoreMatchType('Vijay Hazare Trophy', 'Mumbai vs Delhi'), 'odi');
  assert.equal(inferSportScoreMatchType('ICC Champions Trophy', 'IND vs AUS'), 'odi');
  assert.equal(inferSportScoreMatchType('South Africa vs England Test Series', '1st Test'), 'test');
  assert.equal(inferSportScoreMatchType('CSA 4-Day Series', 'Lions vs Titans'), 'test');
  assert.equal(inferSportScoreMatchType('Friendly Exhibition', 'XI A vs XI B'), 'unknown');

  assert.equal(parseSportScoreOvers('19.4'), 19.4);
  assert.equal(parseSportScoreOvers(42.2), 42.2);
  assert.equal(parseSportScoreOvers(-5), 0);
  assert.equal(parseSportScoreOvers('bad'), 0);
});

test('classifySportScorePhase respects live, completed, result_text, upcoming, and time fallback', () => {
  assert.equal(classifySportScorePhase({ status: 'live' }), 'live');
  assert.equal(classifySportScorePhase({ status: 'interrupted' }), 'live');
  assert.equal(classifySportScorePhase({ status: 'finished' }), 'completed');
  assert.equal(classifySportScorePhase({ status: 'abandoned' }), 'completed');
  assert.equal(classifySportScorePhase({ status: 'live', result_text: 'IND won by 5 runs' }), 'live');
  assert.equal(classifySportScorePhase({ status: 'unknown', result_text: 'IND won by 5 runs' }), 'completed');
  assert.equal(classifySportScorePhase({ status: 'unknown', winner: 'home' }), 'completed');
  assert.equal(classifySportScorePhase({ status: 'upcoming' }), 'upcoming');
  assert.equal(classifySportScorePhase({ status: 'postponed' }), 'upcoming');

  const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  assert.equal(classifySportScorePhase({ status: 'unknown', time: futureIso }), 'upcoming');
  assert.equal(classifySportScorePhase({ status: 'unknown', time: pastIso }), 'completed');
});

test('normalizeSportScoreMatch handles super overs, team logos, missing venue, and duplicate score anomaly', () => {
  const fetchedAt = '2026-12-27T10:00:00.000Z';
  const rawTest: RawSportScoreMatch = {
    slug: 'south-africa-vs-england',
    url: '/cricket/south-africa-vs-england/',
    home: 'South Africa',
    away: 'England',
    home_logo: 'https://cdn.sportscore.com/logos/sa.png',
    away_logo: 'javascript:alert(1)',
    home_innings: [
      { runs: 247, wickets: 10, overs: 71.2 },
      { runs: 14, wickets: 1, overs: 1, super_over: true },
    ],
    away_innings: [{ runs: 189, wickets: 7, overs: 55.4 }],
    status: 'live',
    status_text: 'Day 2 - Session 2',
    time: '2026-12-26T08:30:00Z',
    competition: 'England tour of South Africa Test Series',
  };

  const norm = normalizeSportScoreMatch(rawTest, fetchedAt);
  assert.ok(norm);
  assert.equal(norm.record.id, 'sportscore:south-africa-vs-england:2026-12-26');
  assert.equal(norm.record.source, 'sportscore');
  assert.equal(norm.record.matchType, 'test');
  assert.equal(norm.record.phase, 'live');
  assert.equal(norm.record.venue, null);
  assert.equal(norm.record.teams[0].img, 'https://cdn.sportscore.com/logos/sa.png');
  assert.equal(norm.record.teams[1].img, null); // unsafe URL stripped
  assert.equal(norm.record.scores.length, 2); // super_over filtered out
  assert.equal(norm.record.scores[0].inning, 'South Africa Inning 1');
  assert.equal(norm.record.scores[0].runs, 247);
  assert.equal(norm.record.scores[1].inning, 'England Inning 1');
  assert.equal(norm.record.scores[1].runs, 189);
  assert.equal(norm.record.citations[0]?.url, 'https://sportscore.com/cricket/south-africa-vs-england/');
  assert.equal(norm.record.summaryCommentary, null);

  // Duplicate live score anomaly (e.g. domestic match reporting identical score_text on both sides)
  const dupRaw: RawSportScoreMatch = {
    slug: 'hyderabad-vs-jharkhand',
    home: 'Hyderabad',
    away: 'Jharkhand',
    home_score_text: '388/10',
    away_score_text: '388/10',
    status: 'live',
    status_text: 'In progress',
    time: '2026-12-27T04:00:00Z',
    competition: 'Ranji Trophy',
  };
  assert.equal(hasDuplicateLiveScoreAnomaly(dupRaw), true);
  assert.equal(hasDuplicateLiveScoreAnomaly({ ...dupRaw, status_text: 'Match tied' }), false);

  const dupNorm = normalizeSportScoreMatch(dupRaw, fetchedAt);
  assert.ok(dupNorm);
  assert.equal(dupNorm.record.summaryCommentary, 'Score verification pending upstream update.');

  // Incomplete payload rejected cleanly
  assert.equal(normalizeSportScoreMatch({ home: 'A' }, fetchedAt), null);
});

test('mergeSportScoreMatches deduplicates across yesterday/today and keeps richer live entry', () => {
  const fetchedAt = '2026-12-27T10:00:00.000Z';
  const earlier: RawSportScoreMatch = {
    id: 'm1',
    slug: 'ind-vs-aus',
    home: 'India',
    away: 'Australia',
    status: 'upcoming',
    time: '2026-12-27T05:00:00Z',
    competition: 'ODI Series',
  };
  const liveUpdated: RawSportScoreMatch = {
    ...earlier,
    status: 'live',
    home_innings: [{ runs: 112, wickets: 2, overs: 18.3 }],
  };
  const merged = mergeSportScoreMatches([[earlier], [liveUpdated]], fetchedAt);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].record.phase, 'live');
  assert.equal(merged[0].record.scores[0]?.runs, 112);

  // Parity check accepts sportscore records cleanly
  const parity = verifyRealMatchParity(merged);
  assert.equal(parity.ok, true);
  assert.equal(parity.issues.length, 0);
});

test('normalizeSportScoreDetail parses batting & bowling scorecards and handles empty payloads', () => {
  const fetchedAt = '2026-12-27T10:00:00.000Z';
  const detail = normalizeSportScoreDetail(
    {
      match: {
        status_text: 'Day 2',
        result_text: null,
        scorecard: {
          innings: [
            {
              inning: 1,
              team: 'South Africa',
              batting_runs: 247,
              batting_balls: 428,
              extras: 11,
              batting: [
                { name: 'A. Markram', runs: 78, balls: 110, fours: 10, sixes: 1, sr: 70.9, out: true, dismissal: 'c Root b Stokes' },
                { name: 'K. Verreynne', runs: 42, balls: 65, fours: 5, sixes: 0, sr: '64.6', out: false, dismissal: null },
              ],
              bowling: [
                { name: 'B. Stokes', overs: 14.2, maidens: 3, runs: 54, wickets: 3, econ: 3.77 },
              ],
            },
          ],
        },
      },
    },
    'sportscore:south-africa-vs-england:2026-12-26',
    fetchedAt
  );

  assert.equal(detail.available, true);
  assert.equal(detail.scorecard.length, 1);
  assert.equal(detail.scorecard[0].batting[0].name, 'A. Markram');
  assert.equal(detail.scorecard[0].batting[0].strikeRate, '70.9');
  assert.equal(detail.scorecard[0].batting[1].out, false);
  assert.equal(detail.scorecard[0].bowling[0].wickets, 3);
  assert.equal(detail.scorecard[0].bowling[0].economy, '3.77');
  assert.equal(detail.unavailableReason, null);

  const emptyDetail = normalizeSportScoreDetail({}, 'sportscore:missing', fetchedAt);
  assert.equal(emptyDetail.available, false);
  assert.equal(emptyDetail.scorecard.length, 0);
  assert.equal(emptyDetail.toss, null);
  assert.equal(emptyDetail.lineups?.available, false);
  assert.deepEqual(emptyDetail.lineups?.home, []);
  assert.deepEqual(emptyDetail.lineups?.away, []);
  assert.ok(emptyDetail.unavailableReason);

  const withLineups = normalizeSportScoreDetail(
    {
      match: {
        home: 'India',
        away: 'Sri Lanka',
        toss_text: 'India won the toss and elected to bat first',
        lineups: {
          home: [
            { name: 'Suryakumar Yadav', role: 'Batter', is_captain: true },
            { name: 'Sanju Samson', role: 'Wicketkeeper', wicket_keeper: true },
          ],
          away: ['Charith Asalanka', 'Pathum Nissanka'],
        },
      },
    },
    'sportscore:india-vs-sri-lanka:2026-12-27',
    fetchedAt
  );
  assert.equal(withLineups.toss, 'India won the toss and elected to bat first');
  assert.equal(withLineups.lineups?.available, true);
  assert.equal(withLineups.lineups?.home[0].name, 'Suryakumar Yadav');
  assert.equal(withLineups.lineups?.home[0].isCaptain, true);
  assert.equal(withLineups.lineups?.home[1].isKeeper, true);
  assert.equal(withLineups.lineups?.away.length, 2);
  assert.equal(withLineups.lineups?.away[0].name, 'Charith Asalanka');
});

test('normalizeSportScoreDetail extracts synced scores and applyDetailSnapshotToRecord prevents regression', () => {
  const olderFetchedAt = '2026-12-27T13:35:00.000Z';
  const newerFetchedAt = '2026-12-27T13:35:05.000Z';

  const base = normalizeSportScoreMatch(
    {
      slug: 'india-vs-sri-lanka',
      home: 'India',
      away: 'Sri Lanka',
      home_innings: [{ runs: 12, wickets: 0, overs: '0.5' }],
      away_innings: [{ runs: 0, wickets: 0, overs: '0' }],
      status: 'live',
      status_text: '1st innings (home)',
      time: '2026-12-27T13:30:00Z',
      competition: 'T20 Series India vs. Sri Lanka',
    },
    olderFetchedAt
  );
  assert.ok(base);

  const detail = normalizeSportScoreDetail(
    {
      match: {
        home: 'India',
        away: 'Sri Lanka',
        status: 'live',
        status_text: '1st innings (home)',
        cricket: {
          home: { runs: 13, wickets: 0, overs: '1.0' },
          away: { runs: 0, wickets: 0, overs: '0' },
        },
        scorecard: {
          innings: [
            {
              inning: 1,
              batting_runs: 13,
              batting_balls: 6,
              extras: 0,
              batting: [
                { name: 'Vaibhav Suryavanshi', runs: 13, balls: 6, fours: 0, sixes: 2, sr: '216.67', out: false, dismissal: 'not out' },
              ],
              bowling: [
                { name: 'Nuwan Thushara', overs: 1, maidens: 0, runs: 13, wickets: 0, econ: '13.0' },
              ],
            },
          ],
        },
      },
    },
    base.record.id,
    newerFetchedAt,
    base.record.matchType
  );

  assert.equal(detail.phase, 'live');
  assert.equal(detail.scores?.[0]?.runs, 13);
  assert.equal(detail.scores?.[0]?.overs, 1);

  const synced = applyDetailSnapshotToRecord(base.record, detail);
  assert.equal(synced.changed, true);
  assert.equal(synced.record.scores[0]?.runs, 13);
  assert.equal(synced.record.scores[0]?.overs, 1);
  assert.equal(synced.record.fetchedAt, newerFetchedAt);

  // Older fixture snapshot must never regress fresher synced scores
  const regressed = pickFresherRealScores(synced.record.scores, base.record.scores);
  assert.equal(regressed[0]?.runs, 13);
  assert.equal(regressed[0]?.overs, 1);

  // Re-applying identical snapshot reports changed: false (no redundant broadcast)
  const noop = applyDetailSnapshotToRecord(synced.record, detail);
  assert.equal(noop.changed, false);
});

test('reconcileScoresWithScorecard syncs lagging summary (46/0 at 2.1) up to scorecard total (52/0 at 3.0) with extras', () => {
  assert.equal(ballsToCricketOvers(0), 0);
  assert.equal(ballsToCricketOvers(13), 2.1);
  assert.equal(ballsToCricketOvers(16), 2.4);
  assert.equal(ballsToCricketOvers(18), 3);

  const summaryScores = [
    { inning: 'India', runs: 46, wickets: 0, overs: 2.1 },
    { inning: 'Sri Lanka', runs: 0, wickets: 0, overs: 0 },
  ];

  const scorecard = [
    {
      inning: 1,
      teamName: 'India',
      battingRuns: 52,
      battingBalls: 18,
      extras: 4,
      batting: [
        { name: 'Vaibhav Suryavanshi', runs: 42, balls: 14, fours: 3, sixes: 5, strikeRate: '300.0', out: false, dismissal: 'not out' },
        { name: 'Abhishek Sharma', runs: 6, balls: 4, fours: 0, sixes: 1, strikeRate: '150.0', out: false, dismissal: 'not out' },
      ],
      bowling: [],
    },
  ];

  const totals = computeInningsTotals(scorecard[0]);
  assert.equal(totals.batterRuns, 48);
  assert.equal(totals.extras, 4);
  assert.equal(totals.totalRuns, 52);
  assert.equal(totals.wickets, 0);
  assert.equal(totals.overs, 3);

  const reconciled = reconcileScoresWithScorecard(summaryScores, scorecard);
  assert.equal(reconciled[0].runs, 52);
  assert.equal(reconciled[0].wickets, 0);
  assert.equal(reconciled[0].overs, 3);
  assert.equal(reconciled[1].runs, 0);

  // Never regress when summary is already further ahead
  const aheadSummary = [{ inning: 'India', runs: 68, wickets: 1, overs: 4.2 }];
  const kept = reconcileScoresWithScorecard(aheadSummary, scorecard);
  assert.equal(kept[0].runs, 68);
  assert.equal(kept[0].wickets, 1);
  assert.equal(kept[0].overs, 4.2);

  // Count dismissed batters (capped at 10) and handle null/0 extras
  const allOut = computeInningsTotals({
    inning: 1,
    teamName: 'India',
    battingRuns: 0,
    battingBalls: 60,
    extras: 0,
    batting: Array.from({ length: 11 }, (_, i) => ({
      name: `Batter ${i + 1}`,
      runs: 5,
      balls: 5,
      fours: 0,
      sixes: 0,
      strikeRate: '100.0',
      out: i < 11,
      dismissal: 'b Bowler',
    })),
    bowling: [],
  });
  assert.equal(allOut.wickets, 10);
  assert.equal(allOut.totalRuns, 55);
  assert.equal(allOut.overs, 10);

  // Tie on overs still advances runs (e.g. extra / boundary on no-ball)
  const sameOvers = reconcileScoresWithScorecard(
    [{ inning: 'India', runs: 46, wickets: 0, overs: 2.1 }],
    [{ ...scorecard[0], battingBalls: 13 }]
  );
  assert.equal(sameOvers[0].runs, 52);
  assert.equal(sameOvers[0].overs, 2.1);

  // normalizeSportScoreDetail automatically reconciles mismatched cricket summary
  const detail = normalizeSportScoreDetail(
    {
      match: {
        home: 'India',
        away: 'Sri Lanka',
        status: 'live',
        cricket: {
          home: { runs: 46, wickets: 0, overs: 2.1 },
          away: { runs: 0, wickets: 0, overs: 0 },
        },
        scorecard: {
          innings: [
            {
              inning: 1,
              team: 'India',
              batting_runs: 52,
              batting_balls: 18,
              extras: 4,
              batting: scorecard[0].batting.map((b) => ({ ...b, sr: b.strikeRate })),
              bowling: [],
            },
          ],
        },
      },
    },
    'sportscore:india-vs-sri-lanka:2026-12-27',
    '2026-12-27T13:55:00.000Z',
    't20'
  );
  assert.equal(detail.scores?.[0]?.runs, 52);
  assert.equal(detail.scores?.[0]?.overs, 3);
});

