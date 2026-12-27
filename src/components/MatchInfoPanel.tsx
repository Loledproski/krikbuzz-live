import React from 'react';
import { CloudSun, MapPin, Shield, Users } from 'lucide-react';
import type { FormResult, MatchInfo, TeamRoster } from '../shared/types';

interface MatchInfoPanelProps {
  match: MatchInfo;
  onSelectPlayer: (playerName: string) => void;
}

function formColor(res: FormResult): string {
  if (res === 'W') return 'bg-[#10B981] text-[#052E1E]';
  if (res === 'L') return 'bg-[#EF4444] text-white';
  if (res === 'D') return 'bg-[#F59E0B] text-[#111827]';
  return 'bg-[#374151] text-[#E5E7EB]';
}

const FormStrip: React.FC<{ team: TeamRoster }> = ({ team }) => {
  const form = team.recentForm ?? [];
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-[#1F2937] last:border-b-0">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: team.color }} />
        <span className="text-sm font-semibold text-white truncate">{team.name}</span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {form.length === 0 ? (
          <span className="text-xs text-[#6B7280]">—</span>
        ) : (
          form.map((r, i) => (
            <span
              key={i}
              title={r === 'W' ? 'Win' : r === 'L' ? 'Loss' : r === 'D' ? 'Draw' : 'No Result'}
              className={`w-6 h-6 rounded text-[11px] font-bold inline-flex items-center justify-center ${formColor(r)}`}
            >
              {r}
            </span>
          ))
        )}
      </div>
    </div>
  );
};

export const MatchInfoPanel: React.FC<MatchInfoPanelProps> = ({ match, onSelectPlayer }) => {
  const vd = match.venueDetails;
  const h2h = match.headToHead;

  return (
    <div className="space-y-5">
      {/* Match & Venue Info */}
      <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-white">
            Match Info &amp; Venue
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            {match.seriesName ? `${match.seriesName} · ` : ''}
            {match.matchNumber ?? match.format}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3.5 space-y-1">
            <p className="text-[11px] font-semibold text-[#9CA3AF] inline-flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#10B981]" /> Toss
            </p>
            <p className="font-medium text-white">{match.toss}</p>
          </div>

          <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3.5 space-y-1">
            <p className="text-[11px] font-semibold text-[#9CA3AF] inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#10B981]" /> Venue
            </p>
            <p className="font-medium text-white">
              {vd ? `${vd.stadium}, ${vd.city}, ${vd.country}` : `${match.venue}, ${match.city}`}
            </p>
            {vd && (
              <p className="text-xs text-[#9CA3AF] tabular-nums">
                Capacity {vd.capacity} · Avg 1st Inn {vd.avgFirstInningsScore}
              </p>
            )}
          </div>

          {vd && (
            <>
              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3.5 space-y-1">
                <p className="text-[11px] font-semibold text-[#9CA3AF]">Pitch Report</p>
                <p className="font-medium text-white">{vd.pitchType}</p>
              </div>

              <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3.5 space-y-1">
                <p className="text-[11px] font-semibold text-[#9CA3AF] inline-flex items-center gap-1.5">
                  <CloudSun className="w-3.5 h-3.5 text-[#F59E0B]" /> Conditions
                </p>
                <p className="font-medium text-white">{vd.weather}</p>
              </div>
            </>
          )}
        </div>

        {vd && (
          <div className="pt-3 border-t border-[#1F2937] text-xs text-[#9CA3AF]">
            <span className="font-semibold text-white">Umpires:</span>{' '}
            {vd.umpires.join(' · ')}
          </div>
        )}
      </section>

      {/* Recent Team Form */}
      <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-2">
        <h3 className="font-display text-xl font-bold text-white">Recent Form (Last 5)</h3>
        <div>
          <FormStrip team={match.teams[0]} />
          <FormStrip team={match.teams[1]} />
        </div>
      </section>

      {/* Head-to-Head */}
      {h2h && (
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-xl font-bold text-white">Head-to-Head Record</h3>
            <span className="text-xs font-mono text-[#9CA3AF] tabular-nums">
              {h2h.totalMatches} matches played
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-[#064E3B]/35 border border-[#10B981]/30 p-3">
              <p className="font-display text-3xl font-bold text-white tabular-nums">
                {h2h.teamAWins}
              </p>
              <p className="text-xs font-semibold text-[#6EE7B7]">{match.teams[0].code} wins</p>
            </div>
            <div className="rounded-xl bg-[#0D1420] border border-[#1F2937] p-3">
              <p className="font-display text-3xl font-bold text-white tabular-nums">
                {h2h.drawsOrNoResult}
              </p>
              <p className="text-xs font-semibold text-[#9CA3AF]">Draw / NR</p>
            </div>
            <div className="rounded-xl bg-[#7F1D1D]/35 border border-[#EF4444]/30 p-3">
              <p className="font-display text-3xl font-bold text-white tabular-nums">
                {h2h.teamBWins}
              </p>
              <p className="text-xs font-semibold text-[#FCA5A5]">{match.teams[1].code} wins</p>
            </div>
          </div>

          <div className="divide-y divide-[#1F2937] border-t border-[#1F2937]">
            {h2h.recentMeetings.map((mt, idx) => (
              <div key={idx} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-[#9CA3AF]">
                  <span className="font-mono font-medium text-white">{mt.date}</span> · {mt.format} · {mt.venue}
                </div>
                <span className="font-semibold text-[#10B981]">{mt.result}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Playing XIs */}
      <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xl font-bold text-white inline-flex items-center gap-2">
            <Users className="w-5 h-5 text-[#10B981]" />
            Playing XIs
          </h3>
          <span className="text-xs text-[#9CA3AF]">Tap any player for profile &amp; comparison</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {match.teams.map((team) => (
            <div key={team.code} className="rounded-xl border border-[#1F2937] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#0D1420] border-b border-[#1F2937] flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: team.color }} />
                <span className="text-sm font-bold text-white">{team.name}</span>
              </div>
              <ul className="divide-y divide-[#1F2937]">
                {team.players.map((name, idx) => {
                  const bio = team.playerProfiles?.find((p) => p.name === name);
                  return (
                    <li key={name}>
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(name)}
                        className="w-full px-4 py-2.5 text-left hover:bg-[#162032] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[11px] text-[#6B7280] w-5 tabular-nums">
                            {idx + 1}.
                          </span>
                          <span className="text-sm font-semibold text-white truncate">
                            {name}
                            {bio?.isCaptain ? ' (C)' : ''}
                            {bio?.isKeeper ? ' †' : ''}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#9CA3AF] shrink-0">
                          {bio?.role ?? (team.bowlers.includes(name) ? 'Bowler' : 'Batter')}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
