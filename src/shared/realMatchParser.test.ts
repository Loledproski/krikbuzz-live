import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStableWebMatchId,
  classifyCricApiPhase,
  computeRealMatchCounts,
  extractJsonFromGroundedText,
  filterAndSortRealMatches,
  formatRealInningLabel,
  formatRealScore,
  groupUpcomingMatchesByDate,
  isMajorCricketFixture,
  mergeAndDeduplicateCricApiMatches,
  normalizeCricApiMatch,
  normalizeMatchType,
  normalizeWebSearchMatches,
  pickNewerLiveMatchEntry,
  reconcileStaleLiveMatches,
  verifyRealMatchParity,
} from './realMatchParser';

test('normalizeMatchType handles standard and noisy format labels', () => {
  assert.equal(normalizeMatchType('t20'), 't20');
  assert.equal(normalizeMatchType('T20I'), 't20');
  assert.equal(normalizeMatchType('ODI'), 'odi');
  assert.equal(normalizeMatchType('One Day International'), 'odi');
  assert.equal(normalizeMatchType('Test'), 'test');
  assert.equal(normalizeMatchType('t10'), 't10');
  assert.equal(normalizeMatchType(''), 'unknown');
  assert.equal(normalizeMatchType(undefined), 'unknown');
});

test('classifyCricApiPhase distinguishes live, upcoming, and completed fixtures accurately', () => {
  assert.equal(classifyCricApiPhase({ matchStarted: true, matchEnded: true, status: 'India won by 6 wickets' }), 'completed');
  assert.equal(classifyCricApiPhase({ matchStarted: true, matchEnded: false, status: 'IND need 42 runs in 30 balls' }), 'live');
  assert.equal(classifyCricApiPhase({ matchStarted: false, matchEnded: false, status: 'notstarted' }), 'upcoming');
  assert.equal(classifyCricApiPhase({ matchStarted: false, matchEnded: false, status: 'Australia won by 40 runs' }), 'completed');
  assert.equal(classifyCricApiPhase({ status: 'Day 2: Stumps - AUS trail by 85 runs' }), 'live');
  // Placeholder fixture where CricAPI sets matchStarted=true despite "Match starts at ..." and no score
  assert.equal(
    classifyCricApiPhase({ matchStarted: true, matchEnded: false, status: 'Match starts at Dec 21, 02:30 GMT' }),
    'upcoming'
  );
  // Ghost abandoned/finished CricAPI fixture left on currentMatches with matchStarted=false, no date, frozen score
  assert.equal(
    classifyCricApiPhase({
      matchStarted: false,
      matchEnded: false,
      status: 'Match reduced to 45 overs due to rain - Australia Women opt to bowl',
      score: [{ r: 92, w: 5, o: 21, inning: 'Sri Lanka Women Inning 1' }],
    }),
    'completed'
  );
  // Genuine live toss/rain fixture with a schedule date stays live
  assert.equal(
    classifyCricApiPhase({
      matchStarted: false,
      matchEnded: false,
      date: '2026-12-26',
      status: 'Perth Scorchers opt to bowl',
    }),
    'live'
  );
});

test('normalizeCricApiMatch enforces strict null-safety and preserves exact fields', () => {
  const result = normalizeCricApiMatch(
    {
      id: 'abc-123',
      name: 'India vs Australia, 4th Test',
      matchType: 'test',
      status: 'Day 1: Lunch - India 92/2',
      venue: 'Melbourne Cricket Ground, Melbourne',
      date: '2026-12-26',
      dateTimeGMT: '2026-12-25T23:30:00',
      teams: ['India', 'Australia'],
      teamInfo: [
        { name: 'India', shortname: 'IND', img: 'https://example.com/ind.png' },
        { name: 'Australia', shortname: 'AUS', img: 'javascript:alert(1)' },
      ],
      score: [{ r: 92, w: 2, o: 27.3, inning: 'India Inning 1' }],
      fantasyEnabled: true,
      bbbEnabled: false,
      hasSquad: true,
      matchStarted: true,
      matchEnded: false,
    },
    '2026-12-24T08:00:00.000Z'
  );

  assert.ok(result);
  assert.equal(result.record.id, 'cricapi:abc-123');
  assert.equal(result.record.matchType, 'test');
  assert.equal(result.record.phase, 'live');
  assert.equal(result.record.dateTimeGmt, '2026-12-25T23:30:00Z');
  assert.equal(result.record.teams[0].img, 'https://example.com/ind.png');
  assert.equal(result.record.teams[1].img, null); // javascript: URL rejected
  assert.equal(result.record.scores.length, 1);
  assert.equal(formatRealScore(result.record.scores[0]), '92/2 (27.3 ov)');
  assert.equal(result.record.capabilities?.fantasyEnabled, true);

  // Missing required id/name safely returns null
  assert.equal(normalizeCricApiMatch({ id: '', name: 'No ID' }, '2026-12-24T08:00:00.000Z'), null);

  // Missing raw.matchType falls back cleanly to explicit format in match name
  const inferred = normalizeCricApiMatch(
    {
      id: 'sa-eng-2',
      name: 'South Africa vs England, 2nd Test, England tour of South Africa, 2026-27',
      matchStarted: true,
      matchEnded: false,
      status: 'Day 1: 2nd Session - South Africa opt to bat',
    },
    '2026-12-26T10:44:04.212Z'
  );
  assert.equal(inferred?.record.matchType, 'test');
});

test('mergeAndDeduplicateCricApiMatches prefers currentMatches score detail and keeps unique upcoming', () => {
  const merged = mergeAndDeduplicateCricApiMatches(
    [
      {
        id: 'm1',
        name: 'IND vs AUS',
        matchType: 't20',
        status: 'IND 120/3 (14.2)',
        matchStarted: true,
        matchEnded: false,
        score: [{ r: 120, w: 3, o: 14.2, inning: 'India' }],
      },
    ],
    [
      {
        id: 'm1',
        name: 'IND vs AUS',
        matchType: 't20',
        status: 'notstarted',
        venue: 'Wankhede Stadium',
        dateTimeGMT: '2026-12-24T13:30:00',
        matchStarted: false,
        matchEnded: false,
      },
      {
        id: 'm2',
        name: 'ENG vs SA',
        matchType: 'odi',
        status: 'notstarted',
        venue: "Lord's",
        date: '2026-12-27',
        matchStarted: false,
        matchEnded: false,
      },
    ],
    '2026-12-24T08:00:00.000Z'
  );

  assert.equal(merged.length, 2);
  const m1 = merged.find((r) => r.record.externalId === 'm1');
  assert.ok(m1);
  assert.equal(m1.record.phase, 'live');
  assert.equal(m1.record.scores.length, 1);
  assert.equal(m1.record.venue, 'Wankhede Stadium');
});

test('extractJsonFromGroundedText parses raw, fenced, and embedded JSON safely', () => {
  assert.deepEqual(extractJsonFromGroundedText('{"matches":[1]}'), { matches: [1] });
  assert.deepEqual(
    extractJsonFromGroundedText('Here is what I found:\n```json\n{"matches":[{"name":"A vs B"}]}\n```\nSources above.'),
    { matches: [{ name: 'A vs B' }] }
  );
  assert.equal(extractJsonFromGroundedText('No JSON here at all'), null);
});

test('normalizeWebSearchMatches produces stable IDs and attaches clean citations', () => {
  const id1 = buildStableWebMatchId('Australia vs India, 4th Test', '2026-12-26');
  const id2 = buildStableWebMatchId('Australia vs India, 4th Test', '2026-12-26');
  assert.equal(id1, id2);

  const normalized = normalizeWebSearchMatches(
    {
      matches: [
        {
          name: 'Melbourne Stars vs Sydney Sixers',
          seriesName: 'BBL 2026-27',
          matchType: 'T20',
          phase: 'upcoming',
          statusText: 'Starts Dec 24, 08:15 GMT',
          venue: 'MCG, Melbourne',
          matchDate: '2026-12-24',
          dateTimeGmt: '2026-12-24T08:15:00Z',
          teams: ['Melbourne Stars', 'Sydney Sixers'],
          scores: [],
          summaryCommentary: 'Both sides enter with winning momentum.',
        },
        {
          name: '',
          phase: 'live',
        },
      ],
    },
    [{ title: 'ESPNCricinfo', url: 'https://www.espncricinfo.com/' }, { title: 'Bad', url: 'ftp://invalid' }],
    '2026-12-24T08:00:00.000Z'
  );

  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].record.source, 'web_search');
  assert.equal(normalized[0].record.citations.length, 1);
  assert.equal(normalized[0].record.citations[0].url, 'https://www.espncricinfo.com/');
});

test('verifyRealMatchParity flags mismatches and passes clean rows', () => {
  const valid = normalizeCricApiMatch(
    {
      id: 'p1',
      name: 'SA vs PAK',
      venue: 'Centurion',
      matchType: 'test',
      score: [{ r: 211, w: 6, o: 65, inning: 'SA Inning 1' }],
    },
    '2026-12-24T08:00:00.000Z'
  )!;

  const okReport = verifyRealMatchParity([valid]);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.totalValid, 1);

  const tampered = {
    record: { ...valid.record, venue: 'Wrong Venue' },
    rawPayload: valid.rawPayload,
  };
  const badReport = verifyRealMatchParity([tampered]);
  assert.equal(badReport.ok, false);
  assert.equal(badReport.issues[0]?.field, 'venue');
});

test('computeRealMatchCounts and filterAndSortRealMatches order live -> upcoming -> completed', () => {
  const fixtures = [
    normalizeCricApiMatch({ id: 'c1', name: 'Final Match', matchType: 'odi', matchStarted: true, matchEnded: true, dateTimeGMT: '2026-12-22T10:00:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'u2', name: 'Later Match', matchType: 't20', matchStarted: false, matchEnded: false, dateTimeGMT: '2026-12-28T10:00:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'u1', name: 'Soon Match', matchType: 't20', matchStarted: false, matchEnded: false, dateTimeGMT: '2026-12-24T12:00:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'l1', name: 'Live Match', matchType: 'test', matchStarted: true, matchEnded: false, dateTimeGMT: '2026-12-24T05:00:00' }, '2026-12-24T08:00:00Z')!.record,
  ];

  assert.deepEqual(computeRealMatchCounts(fixtures), { all: 4, live: 1, upcoming: 2, completed: 1 });
  const ordered = filterAndSortRealMatches(fixtures, { phase: 'all' });
  assert.deepEqual(
    ordered.map((m) => m.externalId),
    ['l1', 'u1', 'u2', 'c1']
  );

  const filtered = filterAndSortRealMatches(fixtures, { phase: 'upcoming', format: 't20', q: 'soon' });
  assert.deepEqual(filtered.map((m) => m.externalId), ['u1']);

  const withPriority = [
    normalizeCricApiMatch({ id: 'dom1', name: 'Services vs Haryana, Vijay Hazare Trophy', matchType: 'odi', matchStarted: true, matchEnded: false, dateTimeGMT: '2026-12-24T09:00:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'ind1', name: 'India vs Sri Lanka, 2nd T20I', seriesName: 'Sri Lanka tour of India 2026', matchType: 't20', matchStarted: false, matchEnded: false, dateTimeGMT: '2026-12-24T13:30:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'tbc1', name: 'Tbc vs Tbc, Final', matchType: 'odi', matchStarted: false, matchEnded: false, dateTimeGMT: '2026-12-24T10:00:00' }, '2026-12-24T08:00:00Z')!.record,
    normalizeCricApiMatch({ id: 'bgt1', name: 'India vs Australia, 1st Test', seriesName: 'Border-Gavaskar Trophy 2026-27', matchType: 'test', matchStarted: false, matchEnded: false, dateTimeGMT: '2027-01-21T04:00:00' }, '2026-12-24T08:00:00Z')!.record,
  ];
  const sortedUpcoming = filterAndSortRealMatches(withPriority, { phase: 'upcoming' });
  assert.deepEqual(sortedUpcoming.map((m) => m.externalId), ['tbc1', 'ind1', 'bgt1']);
});

test('pickNewerLiveMatchEntry prevents stale CDN score rollbacks without blocking completion', () => {
  const ahead = normalizeCricApiMatch(
    {
      id: 'm1',
      name: 'Thailand vs Uzbekistan',
      matchType: 't20',
      matchStarted: true,
      matchEnded: false,
      status: 'Thailand need 114 runs',
      score: [
        { r: 130, w: 3, o: 20, inning: 'Uzbekistan Inning 1' },
        { r: 17, w: 2, o: 3, inning: 'Thailand Inning 1' },
      ],
    },
    '2026-12-25T08:27:00.000Z'
  )!;

  const staleRollback = normalizeCricApiMatch(
    {
      id: 'm1',
      name: 'Thailand vs Uzbekistan',
      matchType: 't20',
      matchStarted: true,
      matchEnded: false,
      status: 'Thailand need 127 runs',
      score: [
        { r: 130, w: 3, o: 20, inning: 'Uzbekistan Inning 1' },
        { r: 4, w: 0, o: 1, inning: 'Thailand Inning 1' },
      ],
    },
    '2026-12-25T08:30:00.000Z'
  )!;

  const kept = pickNewerLiveMatchEntry(ahead, staleRollback);
  assert.equal(kept.record.scores[1]?.runs, 17);
  assert.equal(kept.record.statusText, 'Thailand need 114 runs');
  assert.equal(kept.record.fetchedAt, '2026-12-25T08:30:00.000Z');

  const progressed = normalizeCricApiMatch(
    {
      id: 'm1',
      name: 'Thailand vs Uzbekistan',
      matchType: 't20',
      matchStarted: true,
      matchEnded: false,
      status: 'Thailand need 106 runs',
      score: [
        { r: 130, w: 3, o: 20, inning: 'Uzbekistan Inning 1' },
        { r: 25, w: 2, o: 4, inning: 'Thailand Inning 1' },
      ],
    },
    '2026-12-25T08:32:00.000Z'
  )!;
  assert.equal(pickNewerLiveMatchEntry(ahead, progressed).record.scores[1]?.runs, 25);

  const ended = normalizeCricApiMatch(
    {
      id: 'm1',
      name: 'Thailand vs Uzbekistan',
      matchType: 't20',
      matchStarted: true,
      matchEnded: true,
      status: 'Uzbekistan won by 40 runs',
      score: [{ r: 130, w: 3, o: 20, inning: 'Uzbekistan Inning 1' }],
    },
    '2026-12-25T09:10:00.000Z'
  )!;
  assert.equal(pickNewerLiveMatchEntry(ahead, ended).record.phase, 'completed');
});

test('reconcileStaleLiveMatches demotes ghost live rows without mutating scores or statusText', () => {
  const staleLive = normalizeCricApiMatch(
    {
      id: 'slw-ausw-1',
      name: 'Sri Lanka Women vs Australia Women, 1st ODI',
      matchType: 'odi',
      date: '2026-12-25',
      matchStarted: true,
      matchEnded: false,
      status: 'Match reduced to 45 overs due to rain - Australia Women opt to bowl',
      score: [{ r: 92, w: 5, o: 21, inning: 'Sri Lanka Women Inning 1' }],
    },
    '2026-12-25T08:32:09.535Z'
  )!;

  const freshLive = normalizeCricApiMatch(
    {
      id: 'live-now',
      name: 'Active Match',
      matchType: 't20',
      matchStarted: true,
      matchEnded: false,
      status: 'Team A need 12 runs',
      score: [{ r: 100, w: 2, o: 12, inning: 'Team A Inning 1' }],
    },
    '2026-12-25T10:49:00.000Z'
  )!;

  const upcoming = normalizeCricApiMatch(
    {
      id: 'up-1',
      name: 'India vs Zimbabwe, 1st ODI',
      matchType: 'odi',
      matchStarted: false,
      matchEnded: false,
      status: 'Match not started',
    },
    '2026-12-25T08:32:09.535Z'
  )!;

  const syncMs = Date.parse('2026-12-25T10:49:39.591Z');
  const { entries, demotedIds } = reconcileStaleLiveMatches([staleLive, freshLive, upcoming], syncMs);

  assert.deepEqual(demotedIds, ['cricapi:slw-ausw-1']);
  assert.equal(entries[0].record.phase, 'completed');
  assert.equal(entries[0].record.statusText, staleLive.record.statusText);
  assert.deepEqual(entries[0].record.scores, staleLive.record.scores);
  assert.equal(entries[1].record.phase, 'live');
  assert.equal(entries[2].record.phase, 'upcoming');

  // If upstream reports the match live again later, pickNewerLiveMatchEntry restores it to live
  const resumed = { ...staleLive, record: { ...staleLive.record, fetchedAt: '2026-12-25T11:00:00.000Z' } };
  assert.equal(pickNewerLiveMatchEntry(entries[0], resumed).record.phase, 'live');
});

test('formatRealInningLabel hides redundant Inning 1 on T20/ODI while keeping Test innings numbers', () => {
  const t20 = {
    matchType: 't20' as const,
    teams: [
      { name: 'Sydney Sixers', shortName: 'SIX', img: null },
      { name: 'Brisbane Heat', shortName: 'HEA', img: null },
    ],
    scores: [
      { inning: 'sydney sixers Inning 1', runs: 165, wickets: 6, overs: 20 },
      { inning: 'Sydney Sixers,Brisbane Heat Inning 1', runs: 166, wickets: 4, overs: 19.2 },
    ],
  };
  assert.equal(formatRealInningLabel(t20.scores[0].inning, t20, 0), 'Sydney Sixers');
  assert.equal(formatRealInningLabel(t20.scores[1].inning, t20, 1), 'Brisbane Heat');

  const odi = {
    matchType: 'odi' as const,
    teams: [
      { name: 'India Women', shortName: 'INDW', img: null },
      { name: 'South Africa Women', shortName: 'SAW', img: null },
    ],
    scores: [
      { inning: 'india women Inning 1', runs: 250, wickets: 5, overs: 50 },
      { inning: 'South Africa Women,India Women Inning 1', runs: 240, wickets: 9, overs: 50 },
    ],
  };
  assert.equal(formatRealInningLabel(odi.scores[0].inning, odi, 0), 'India Women');
  assert.equal(formatRealInningLabel(odi.scores[1].inning, odi, 1), 'South Africa Women');

  const testMatch = {
    matchType: 'test' as const,
    teams: [
      { name: 'South Africa', shortName: 'RSA', img: null },
      { name: 'England', shortName: 'ENG', img: null },
    ],
    scores: [{ inning: 'south africa Inning 1', runs: 72, wickets: 4, overs: 25.2 }],
  };
  assert.equal(formatRealInningLabel(testMatch.scores[0].inning, testMatch, 0), 'South Africa Inning 1');
});

test('isMajorCricketFixture keeps international, major leagues, and top domestic while removing CSA 4-Day and minor club trophies', () => {
  const mk = (name: string, seriesName: string | null) => ({
    name,
    seriesName,
    matchType: 't20' as const,
    teams: [],
  });

  // Allowed
  assert.equal(isMajorCricketFixture(mk('India vs Australia, Test Series India vs Australia', 'Test Series India vs Australia')), true);
  assert.equal(isMajorCricketFixture(mk('India Women vs Australia Women', 'ICC Champions Trophy, Women')), true);
  assert.equal(isMajorCricketFixture(mk('Mumbai vs Delhi', 'Vijay Hazare Trophy')), true);
  assert.equal(isMajorCricketFixture(mk('Mumbai vs Karnataka', 'Ranji Trophy')), true);
  assert.equal(isMajorCricketFixture(mk('Stars vs Sixers', 'Big Bash League')), true);
  assert.equal(isMajorCricketFixture(mk('Otago vs Canterbury', 'Super Smash')), true);
  assert.equal(isMajorCricketFixture(mk('CSK vs MI', 'Indian Premier League')), true);
  assert.equal(isMajorCricketFixture(mk('Kabul vs Balkh', 'Afghanistan Premier League')), true);
  assert.equal(isMajorCricketFixture(mk('South Africa vs England', 'ODI Series South Africa vs England')), true);
  assert.equal(isMajorCricketFixture(mk('Surrey vs Yorkshire', 'County Championship')), true);

  // Excluded
  assert.equal(isMajorCricketFixture(mk('Rocks vs Western Province', 'CSA 4-Day Franchise Series')), false);
  assert.equal(isMajorCricketFixture(mk('Knights vs Titans', 'CSA Four-Day Series')), false);
  assert.equal(isMajorCricketFixture(mk('Team A vs Team B', 'D3 Trophy T20')), false);
  assert.equal(isMajorCricketFixture(mk('Hong Kong vs Nepal', 'Hong Kong Sixes')), false);
  assert.equal(isMajorCricketFixture(mk('Club A vs Club B', 'Melbourne Super League Premiers')), false);
  assert.equal(isMajorCricketFixture(mk('India U19 vs Pakistan U19', 'U19 Asia Cup')), false);
  assert.equal(isMajorCricketFixture(mk('Thailand vs Bhutan', 'T20 Series Thailand vs Bhutan')), false);
});

test('filterAndSortRealMatches orders upcoming matches strictly earliest date first regardless of priority', () => {
  const base = (id: string, name: string, seriesName: string, dateTimeGmt: string | null) => ({
    id,
    source: 'sportscore' as const,
    externalId: id,
    name,
    seriesName,
    matchType: 't20' as const,
    phase: 'upcoming' as const,
    statusText: 'Scheduled',
    venue: null,
    matchDate: dateTimeGmt ? dateTimeGmt.slice(0, 10) : null,
    dateTimeGmt,
    matchStarted: false,
    matchEnded: false,
    teams: [],
    scores: [],
    capabilities: null,
    summaryCommentary: null,
    citations: [],
    fetchedAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
  });

  const laterTest = base('later', 'India vs Australia', 'Test Series India vs Australia', '2027-01-10T03:00:00Z');
  const soonerLeague = base('sooner', 'Otago vs Canterbury', 'Super Smash', '2026-12-28T03:00:00Z');
  const undated = base('undated', 'Team A vs Team B', 'ODI Series', null);
  const middleOdi = base('middle', 'India vs Sri Lanka', 'ODI Series India vs Sri Lanka', '2026-12-30T08:00:00Z');

  const sorted = filterAndSortRealMatches([laterTest, undated, middleOdi, soonerLeague], { phase: 'upcoming' });
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['sooner', 'middle', 'later', 'undated']
  );

  // groupUpcomingMatchesByDate builds Today / Tomorrow / formatted / Date TBC groups
  const now = new Date('2026-12-27T12:00:00');
  const todayMatch = base('today', 'Team X vs Team Y', 'Big Bash League', new Date('2026-12-27T18:00:00').toISOString());
  const groups = groupUpcomingMatchesByDate([todayMatch, soonerLeague, middleOdi, undated], now);
  assert.ok(groups[0].label.startsWith('Today'));
  assert.equal(groups[groups.length - 1].label, 'Date TBC');
  assert.equal(groups[groups.length - 1].matches[0].id, 'undated');
});

