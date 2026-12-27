import React, { useEffect, useState } from 'react';
import type { InningsNumber, InningsSummaryAI, MatchScorecard } from '../shared/types';

interface ScorecardPanelProps {
  scorecard: MatchScorecard;
  inningsSummaries: InningsSummaryAI[];
  isUsingCachedData: boolean;
  onSelectPlayer?: (playerName: string) => void;
}

export const ScorecardPanel: React.FC<ScorecardPanelProps> = ({
  scorecard,
  inningsSummaries,
  isUsingCachedData,
  onSelectPlayer,
}) => {
  const [selectedInnings, setSelectedInnings] = useState<InningsNumber>(scorecard.currentInnings);

  useEffect(() => {
    if (!scorecard.innings.some((i) => i.innings === selectedInnings)) {
      setSelectedInnings(scorecard.currentInnings);
    }
  }, [scorecard.innings, scorecard.currentInnings, selectedInnings]);

  const availableInnings = scorecard.innings;
  const activeInn =
    availableInnings.find((i) => i.innings === selectedInnings) ??
    availableInnings[availableInnings.length - 1];
  const summary = inningsSummaries.find((s) => s.innings === activeInn.innings);
  const isLiveCurrentInnings =
    scorecard.status === 'live' && activeInn.innings === scorecard.currentInnings;
  const strikerBatter = isLiveCurrentInnings
    ? activeInn.batters.find((b) => b.name === scorecard.currentStriker && !b.isOut) ??
      activeInn.batters.find((b) => b.onStrike && !b.isOut)
    : undefined;
  const nonStrikerBatter = isLiveCurrentInnings
    ? activeInn.batters.find(
        (b) => b.name === scorecard.currentNonStriker && !b.isOut && b.name !== strikerBatter?.name
      ) ?? activeInn.batters.find((b) => !b.isOut && b.name !== strikerBatter?.name)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1F2937] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-tight text-white">
              Full Scorecard
            </h2>
            <p className="text-xs text-[#9CA3AF] tabular-nums">
              {isUsingCachedData
                ? 'Viewing offline saved scorecard'
                : 'Tap any batter or bowler for profile & comparison'}
            </p>
          </div>

          {availableInnings.length > 1 && (
            <div className="inline-flex items-center gap-1 p-1 bg-[#090E16] border border-[#1F2937] rounded-lg overflow-x-auto max-w-full">
              {availableInnings.map((inn) => (
                <button
                  key={inn.innings}
                  type="button"
                  onClick={() => setSelectedInnings(inn.innings)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeInn.innings === inn.innings
                      ? 'bg-[#10B981] text-[#052E1E]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {availableInnings.length > 2 ? `Inn ${inn.innings} · ` : ''}
                  {inn.battingCode} {inn.runs}/{inn.wickets}
                </button>
              ))}
            </div>
          )}
        </div>

        {summary && (
          <div className="px-5 py-4 bg-[#0D1420] border-b border-[#1F2937]">
            <p className="text-xs font-semibold text-[#10B981]">
              AI Innings Summary · {summary.teamName} {summary.scoreLine}
            </p>
            <p className="text-sm text-[#E5E7EB] mt-1">{summary.summary}</p>
            <ul className="mt-2 space-y-1 text-xs text-[#9CA3AF] list-disc pl-4">
              {summary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Current Batters at the Crease (Striker & Non-Striker) */}
        {isLiveCurrentInnings && (strikerBatter || nonStrikerBatter || scorecard.currentStriker || scorecard.currentNonStriker) && (
          <div className="px-5 py-4 bg-[#0B111C] border-b border-[#1F2937] space-y-2.5" data-testid="scorecard-at-crease">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#9CA3AF]">
              At the Crease
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  role: 'Striker',
                  isStriker: true,
                  name: strikerBatter?.name ?? scorecard.currentStriker,
                  batter: strikerBatter,
                },
                {
                  role: 'Non-Striker',
                  isStriker: false,
                  name: nonStrikerBatter?.name ?? scorecard.currentNonStriker,
                  batter: nonStrikerBatter,
                },
              ].map((slot) => (
                <div
                  key={slot.role}
                  className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                    slot.isStriker
                      ? 'bg-[#064E3B]/20 border-[#10B981]/40'
                      : 'bg-[#111827] border-[#1F2937]'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                        slot.isStriker ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                      }`}
                    >
                      {slot.role}
                    </p>
                    {slot.name ? (
                      <button
                        type="button"
                        onClick={() => onSelectPlayer?.(slot.name!)}
                        className="text-sm font-semibold text-white hover:text-[#10B981] truncate block text-left cursor-pointer"
                      >
                        {slot.name}
                        {slot.isStriker ? '*' : ''}
                      </button>
                    ) : (
                      <p className="text-xs text-[#6B7280]">Waiting for next batter</p>
                    )}
                  </div>
                  {slot.batter && (
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-bold text-white tabular-nums">
                        {slot.batter.runs} <span className="text-xs font-normal text-[#9CA3AF]">({slot.batter.balls})</span>
                      </p>
                      <p className="font-mono text-[10px] text-[#9CA3AF] tabular-nums">
                        {slot.batter.fours}×4 · {slot.batter.sixes}×6 · SR {slot.batter.strikeRate.toFixed(1)}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Batting Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0D1420] border-b border-[#1F2937] text-xs font-semibold text-[#9CA3AF]">
                <th className="py-2.5 pl-5 pr-2 text-left">Batter</th>
                <th className="py-2.5 px-2 text-right">R</th>
                <th className="py-2.5 px-2 text-right">B</th>
                <th className="py-2.5 px-2 text-right">4s</th>
                <th className="py-2.5 px-2 text-right">6s</th>
                <th className="py-2.5 pl-2 pr-5 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2937]">
              {activeInn.batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#9CA3AF]">
                    Batting figures will appear after the first ball.
                  </td>
                </tr>
              ) : (
                activeInn.batters.map((b) => {
                  const isRowStriker = Boolean(strikerBatter && b.name === strikerBatter.name);
                  const isRowNonStriker = Boolean(nonStrikerBatter && b.name === nonStrikerBatter.name);
                  return (
                  <tr
                    key={b.name}
                    className={`hover:bg-[#162032] ${
                      isRowStriker
                        ? 'bg-[#064E3B]/15 border-l-2 border-l-[#10B981]'
                        : isRowNonStriker
                          ? 'bg-[#111827] border-l-2 border-l-[#4B5563]'
                          : ''
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <button
                          type="button"
                          onClick={() => onSelectPlayer?.(b.name)}
                          className="font-semibold text-white hover:text-[#10B981] text-left cursor-pointer"
                        >
                          {b.name}
                          {isRowStriker || (b.onStrike && !b.isOut) ? '*' : ''}
                        </button>
                        {isRowStriker && (
                          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#10B981]">
                            Striker
                          </span>
                        )}
                        {isRowNonStriker && (
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                            Non-Striker
                          </span>
                        )}
                      </div>
                      <p className={`text-xs ${b.isOut ? 'text-[#9CA3AF]' : 'text-[#6EE7B7]'}`}>
                        {b.isOut ? b.dismissal : 'not out'}
                      </p>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-white tabular-nums">
                      {b.runs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {b.balls}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {b.fours}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {b.sixes}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#1F2937] bg-[#0D1420] text-xs">
                <td colSpan={3} className="py-2.5 pl-5 text-[#9CA3AF]">
                  Extras: <span className="font-mono font-semibold text-white tabular-nums">{activeInn.extras.total}</span>{' '}
                  <span className="tabular-nums">
                    (wd {activeInn.extras.wides}, nb {activeInn.extras.noBalls}, b {activeInn.extras.byes}, lb {activeInn.extras.legByes})
                  </span>
                </td>
                <td colSpan={3} className="py-2.5 pr-5 text-right font-mono font-bold text-white tabular-nums">
                  Total {activeInn.runs}/{activeInn.wickets} ({activeInn.overs})
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Bowling Table */}
        <div className="border-t border-[#1F2937] overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0D1420] border-b border-[#1F2937] text-xs font-semibold text-[#9CA3AF]">
                <th className="py-2.5 pl-5 pr-2 text-left">Bowler</th>
                <th className="py-2.5 px-2 text-right">O</th>
                <th className="py-2.5 px-2 text-right">M</th>
                <th className="py-2.5 px-2 text-right">R</th>
                <th className="py-2.5 px-2 text-right">W</th>
                <th className="py-2.5 pl-2 pr-5 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2937]">
              {activeInn.bowlers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#9CA3AF]">
                    Bowling figures will appear after the first ball.
                  </td>
                </tr>
              ) : (
                activeInn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-[#162032]">
                    <td className="py-2.5 pl-5 pr-2">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer?.(bw.name)}
                        className="font-semibold text-white hover:text-[#10B981] text-left cursor-pointer"
                      >
                        {bw.name}
                        {bw.isCurrent ? '*' : ''}
                      </button>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {bw.overs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {bw.maidens}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {bw.runs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-[#10B981] tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right font-mono text-[#9CA3AF] tabular-nums">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Fall of Wickets */}
        {activeInn.fallOfWickets.length > 0 && (
          <div className="px-5 py-3.5 border-t border-[#1F2937] bg-[#0D1420]">
            <p className="text-xs font-semibold text-[#9CA3AF] mb-1">Fall of wickets</p>
            <p className="text-xs text-[#D1D5DB] font-mono tabular-nums leading-relaxed">
              {activeInn.fallOfWickets
                .map((f) => `${f.wicketNumber}-${f.runs} (${f.batter}, ${f.overs})`)
                .join(' · ')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
