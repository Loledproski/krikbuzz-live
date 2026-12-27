import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { MatchInfo, MatchScorecard, PlayerBio } from '../shared/types';

interface PlayerProfileModalProps {
  playerName: string | null;
  match: MatchInfo;
  scorecard: MatchScorecard;
  onClose: () => void;
}

interface PlayerMatchTotals {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  sr: number;
  wickets: number;
  runsConceded: number;
  overs: string;
  econ: number;
  dots: number;
}

function getMatchTotals(scorecard: MatchScorecard, name: string): PlayerMatchTotals {
  let runs = 0;
  let balls = 0;
  let fours = 0;
  let sixes = 0;
  let wickets = 0;
  let runsConceded = 0;
  let legalBalls = 0;
  let dots = 0;

  for (const inn of scorecard.innings) {
    const bat = inn.batters.find((b) => b.name === name);
    if (bat) {
      runs += bat.runs;
      balls += bat.balls;
      fours += bat.fours;
      sixes += bat.sixes;
    }
    const bowl = inn.bowlers.find((b) => b.name === name);
    if (bowl) {
      wickets += bowl.wickets;
      runsConceded += bowl.runs;
      legalBalls += bowl.legalBalls;
      dots += bowl.dots;
    }
  }

  return {
    runs,
    balls,
    fours,
    sixes,
    sr: balls > 0 ? Number(((runs * 100) / balls).toFixed(1)) : 0,
    wickets,
    runsConceded,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    econ: legalBalls > 0 ? Number(((runsConceded * 6) / legalBalls).toFixed(2)) : 0,
    dots,
  };
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  playerName,
  match,
  scorecard,
  onClose,
}) => {
  const allProfiles = useMemo(() => {
    const list: Array<{ bio: PlayerBio; teamName: string; teamColor: string }> = [];
    for (const team of match.teams) {
      for (const name of team.players) {
        const found = team.playerProfiles?.find((p) => p.name === name);
        const bio: PlayerBio = found ?? {
          name,
          teamCode: team.code,
          role: team.bowlers.includes(name) ? 'Bowler' : 'Batter',
          battingStyle: 'Right-hand bat',
          bowlingStyle: team.bowlers.includes(name) ? 'Right-arm medium-fast' : 'Does not bowl',
          age: 26,
          matches: 42,
          careerRuns: 1200,
          careerAvg: 34.5,
          careerSR: 124.0,
          careerWickets: team.bowlers.includes(name) ? 54 : 2,
          careerEcon: 6.8,
        };
        list.push({ bio, teamName: team.name, teamColor: team.color });
      }
    }
    return list;
  }, [match]);

  const primary = allProfiles.find((p) => p.bio.name === playerName);
  const defaultCompare =
    allProfiles.find((p) => p.bio.name !== playerName && p.bio.teamCode !== primary?.bio.teamCode)?.bio.name ??
    allProfiles.find((p) => p.bio.name !== playerName)?.bio.name ??
    '';
  const [compareName, setCompareName] = useState<string>(defaultCompare);

  if (!playerName || !primary) return null;

  const secondary = allProfiles.find((p) => p.bio.name === compareName) ?? null;
  const pMatch = getMatchTotals(scorecard, primary.bio.name);
  const sMatch = secondary ? getMatchTotals(scorecard, secondary.bio.name) : null;

  const compareRows = secondary && sMatch
    ? [
        { label: 'Match Runs', a: pMatch.runs, b: sMatch.runs },
        { label: 'Match Strike Rate', a: pMatch.sr, b: sMatch.sr, fmt: (v: number) => v.toFixed(1) },
        { label: 'Match Wickets', a: pMatch.wickets, b: sMatch.wickets },
        { label: 'Career Matches', a: primary.bio.matches, b: secondary.bio.matches },
        { label: 'Career Runs', a: primary.bio.careerRuns, b: secondary.bio.careerRuns },
        { label: 'Career Avg', a: primary.bio.careerAvg, b: secondary.bio.careerAvg, fmt: (v: number) => v.toFixed(1) },
        { label: 'Career Wickets', a: primary.bio.careerWickets, b: secondary.bio.careerWickets },
      ]
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Player profile for ${primary.bio.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#111827] rounded-2xl border border-[#263244] shadow-2xl text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0D1420] border-b border-[#1F2937] px-5 py-4 flex items-start justify-between gap-3 sticky top-0 z-10">
          <div className="min-w-0">
            <p className="text-xs text-[#9CA3AF] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: primary.teamColor }} />
              {primary.teamName} · {primary.bio.role}
              {primary.bio.isCaptain ? ' · Captain' : ''}
              {primary.bio.isKeeper ? ' · Wicketkeeper' : ''}
            </p>
            <h2 className="font-display text-2xl font-bold tracking-tight mt-0.5 truncate">
              {primary.bio.name}
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Age {primary.bio.age} · {primary.bio.battingStyle} · {primary.bio.bowlingStyle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player profile"
            className="w-9 h-9 rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">This Match (Live Figures)</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3">
                <p className="text-[11px] text-[#9CA3AF]">Runs</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums">
                  {pMatch.runs} <span className="font-mono text-xs font-normal text-[#9CA3AF]">({pMatch.balls})</span>
                </p>
              </div>
              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3">
                <p className="text-[11px] text-[#9CA3AF]">Strike Rate</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums">{pMatch.sr.toFixed(1)}</p>
              </div>
              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3">
                <p className="text-[11px] text-[#9CA3AF]">Bowling</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums">
                  {pMatch.wickets}/{pMatch.runsConceded}
                </p>
              </div>
              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3">
                <p className="text-[11px] text-[#9CA3AF]">Economy</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums">{pMatch.econ.toFixed(2)}</p>
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Career Baseline ({match.format} Profile)</h3>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 text-center">
              {[
                { label: 'Mat', val: String(primary.bio.matches) },
                { label: 'Runs', val: String(primary.bio.careerRuns) },
                { label: 'Avg', val: primary.bio.careerAvg.toFixed(1) },
                { label: 'SR', val: primary.bio.careerSR.toFixed(1) },
                { label: 'Wkts', val: String(primary.bio.careerWickets) },
                { label: 'Econ', val: primary.bio.careerEcon.toFixed(2) },
              ].map((st) => (
                <div key={st.label} className="rounded-lg border border-[#1F2937] bg-[#0D1420] py-2.5 px-2">
                  <p className="font-mono text-sm font-bold text-white tabular-nums">{st.val}</p>
                  <p className="text-[10px] font-medium text-[#9CA3AF]">{st.label}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3 pt-3 border-t border-[#1F2937]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xl font-bold text-white">Compare Player</h3>
              <select
                aria-label="Select player to compare"
                value={compareName}
                onChange={(e) => setCompareName(e.target.value)}
                className="h-9 px-3 text-xs font-semibold rounded-lg border border-[#263244] bg-[#090E16] text-white focus:outline-none focus:border-[#10B981]"
              >
                {allProfiles
                  .filter((p) => p.bio.name !== primary.bio.name)
                  .map((p) => (
                    <option key={p.bio.name} value={p.bio.name}>
                      {p.bio.name} ({p.bio.teamCode})
                    </option>
                  ))}
              </select>
            </div>

            {secondary && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-[#10B981]">{primary.bio.name}</span>
                  <span className="text-[#60A5FA]">{secondary.bio.name}</span>
                </div>
                {compareRows.map((row) => {
                  const sum = row.a + row.b;
                  const pctA = sum > 0 ? Math.round((row.a / sum) * 100) : 50;
                  const pctB = 100 - pctA;
                  const fmt = row.fmt ?? ((v: number) => String(v));
                  return (
                    <div key={row.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="font-bold text-white">{fmt(row.a)}</span>
                        <span className="font-sans text-[#9CA3AF]">{row.label}</span>
                        <span className="font-bold text-white">{fmt(row.b)}</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden bg-[#1F2937] flex">
                        <div className="h-full bg-[#10B981]" style={{ width: `${pctA}%` }} />
                        <div className="h-full bg-[#60A5FA]" style={{ width: `${pctB}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
