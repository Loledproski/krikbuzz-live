import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeCitations, parseGroundedLineupOutput } from './groundedLineupParser';

test('dedupeCitations strips unsafe URLs and deduplicates by URL', () => {
  const result = dedupeCitations([
    { title: 'ESPNcricinfo', url: 'https://www.espncricinfo.com/series/ind-vs-sl' },
    { title: 'Duplicate', url: 'https://www.espncricinfo.com/series/ind-vs-sl' },
    { title: 'Unsafe', url: 'javascript:alert(1)' },
    { title: '', url: 'https://www.cricbuzz.com/live-cricket-scores/12345' },
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[0].title, 'ESPNcricinfo');
  assert.equal(result[1].title, 'cricbuzz.com');
});

test('parseGroundedLineupOutput parses fenced JSON, extracts captain/keeper tags, and drops placeholders', () => {
  const raw = [
    '```json',
    JSON.stringify({
      confirmed: true,
      toss: 'India won the toss and opted to bat',
      homeTeamName: 'India',
      awayTeamName: 'Sri Lanka',
      home: [
        { name: '1. Suryakumar Yadav (c)', role: 'Batter', isCaptain: false, isKeeper: false },
        { name: 'Sanju Samson (wk)', role: 'Wicketkeeper', isCaptain: false, isKeeper: false },
        { name: 'Sanju Samson', role: 'Wicketkeeper', isCaptain: false, isKeeper: false },
        { name: 'TBD', role: null, isCaptain: false, isKeeper: false },
      ],
      away: ['Charith Asalanka (c)', 'Player 1', 'Pathum Nissanka'],
      note: null,
    }),
    '```',
  ].join('\n');

  const res = parseGroundedLineupOutput(raw, {
    matchId: 'sportscore:ind-vs-sl',
    homeTeamName: 'India',
    awayTeamName: 'Sri Lanka',
    sources: [{ title: 'Cricbuzz', url: 'https://www.cricbuzz.com/match' }],
    fetchedAt: '2026-12-27T14:00:00.000Z',
  });

  assert.equal(res.status, 'verified');
  assert.equal(res.toss, 'India won the toss and opted to bat');
  assert.equal(res.home.length, 2);
  assert.equal(res.home[0].name, 'Suryakumar Yadav');
  assert.equal(res.home[0].isCaptain, true);
  assert.equal(res.home[1].name, 'Sanju Samson');
  assert.equal(res.home[1].isKeeper, true);
  assert.equal(res.away.length, 2);
  assert.equal(res.away[0].name, 'Charith Asalanka');
  assert.equal(res.away[0].isCaptain, true);
  assert.equal(res.away[1].name, 'Pathum Nissanka');
  assert.equal(res.sources.length, 1);
});

test('parseGroundedLineupOutput returns unconfirmed on false confirmation, empty players, or malformed output', () => {
  const ctx = {
    matchId: 'sportscore:pending',
    homeTeamName: 'Team A',
    awayTeamName: 'Team B',
    sources: [],
    fetchedAt: '2026-12-27T14:00:00.000Z',
  };

  const unconfirmed = parseGroundedLineupOutput(
    JSON.stringify({ confirmed: false, toss: 'null', home: ['Guessed Player'], away: [], note: 'Toss delayed' }),
    ctx
  );
  assert.equal(unconfirmed.status, 'unconfirmed');
  assert.equal(unconfirmed.toss, null);
  assert.deepEqual(unconfirmed.home, []);
  assert.equal(unconfirmed.note, 'Toss delayed');

  const malformed = parseGroundedLineupOutput('Sorry, I could not find the match.', ctx);
  assert.equal(malformed.status, 'unconfirmed');
  assert.deepEqual(malformed.home, []);
  assert.deepEqual(malformed.away, []);
});
