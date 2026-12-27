import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ExternalLink,
  MapPin,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  api,
  type RealMatchDetailResponse,
  type RealMatchRecord,
} from '../lib/api';
import { formatRealInningLabel, formatRealScore } from '../shared/realMatchParser';
import {
  areRealScoresEqual,
  computeInningsTotals,
  pickFresherRealScores,
  reconcileScoresWithScorecard,
} from '../shared/sportScoreParser';

interface RealMatchDetailDrawerProps {
  match: RealMatchRecord | null;
  onClose: () => void;
}

function formatScheduleBlock(dateTimeGmt: string | null, fallbackDate: string | null): {
  local: string;
  gmt: string | null;
} {
  if (!dateTimeGmt) {
    return { local: fallbackDate ?? 'Time TBC', gmt: null };
  }
  const parsed = new Date(dateTimeGmt);
  if (Number.isNaN(parsed.getTime())) {
    return { local: fallbackDate ?? dateTimeGmt, gmt: null };
  }
  return {
    local: parsed.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    gmt: `${parsed.toISOString().slice(0, 16).replace('T', ' ')} GMT`,
  };
}

export const RealMatchDetailDrawer: React.FC<RealMatchDetailDrawerProps> = ({
  match,
  onClose,
}) => {
  const [detail, setDetail] = useState<RealMatchDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});
  const lastAutoSyncScoreKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setDetail(null);
    setFailedLogos({});
    lastAutoSyncScoreKeyRef.current = null;
  }, [match?.id]);

  useEffect(() => {
    if (!match || match.source !== 'sportscore') return;
    let cancelled = false;
    setLoadingDetail(true);
    void api
      .getRealMatchDetail(match.id)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [match?.id, match?.source]);

  // Keep open drawer's Scorecard in sync with live fixture pushes — only re-fetch
  // once per distinct score jump when match.scores moves ahead of reconciled detail.scores.
  useEffect(() => {
    if (!match || match.source !== 'sportscore' || match.phase !== 'live' || !detail || loadingDetail) {
      return;
    }
    const detailScores = detail.scorecard?.length
      ? reconcileScoresWithScorecard(detail.scores, detail.scorecard)
      : (detail.scores ?? []);
    if (detailScores.length === 0 || match.scores.length === 0) return;
    const fresher = pickFresherRealScores(detailScores, match.scores);
    if (!areRealScoresEqual(detailScores, fresher)) {
      const scoreKey = match.scores
        .map((s) => `${s.inning}:${s.runs}/${s.wickets}@${s.overs}`)
        .join('|');
      if (lastAutoSyncScoreKeyRef.current === scoreKey) return;
      lastAutoSyncScoreKeyRef.current = scoreKey;
      let cancelled = false;
      setLoadingDetail(true);
      void api
        .getRealMatchDetail(match.id)
        .then((res) => {
          if (!cancelled) setDetail(res);
        })
        .catch(() => {
          // Keep current detail if sync fails
        })
        .finally(() => {
          if (!cancelled) setLoadingDetail(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [match?.id, match?.phase, match?.source, match?.scores, detail, loadingDetail]);

  useEffect(() => {
    if (!match) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [match, onClose]);

  if (!match) return null;

  const schedule = formatScheduleBlock(match.dateTimeGmt, match.matchDate);
  const sourceLabel =
    match.source === 'sportscore'
      ? 'SportScore · Public API'
      : match.source === 'cricapi'
        ? 'CricAPI · Fallback'
        : 'Web Search · Grounded';

  const reconciledDetailScores =
    detail?.scorecard?.length
      ? reconcileScoresWithScorecard(detail.scores, detail.scorecard)
      : detail?.scores;
  const displayedScores = pickFresherRealScores(match.scores, reconciledDetailScores);
  const displayedStatusText =
    detail?.phase === 'completed' && detail.resultText
      ? detail.resultText
      : detail?.statusText ?? match.statusText;
  const displayedFetchedAt =
    detail?.fetchedAt && Date.parse(detail.fetchedAt) > Date.parse(match.fetchedAt)
      ? detail.fetchedAt
      : match.fetchedAt;

  const isRealBatterNotOut = (out: boolean, dismissal: string | null) =>
    !out && (!dismissal || dismissal.toLowerCase() === 'not out');

  const latestLiveInnings =
    match.phase === 'live' && detail?.available && detail.scorecard.length > 0
      ? detail.scorecard[detail.scorecard.length - 1]
      : null;
  const activeRealBatters = latestLiveInnings
    ? latestLiveInnings.batting.filter((b) => isRealBatterNotOut(b.out, b.dismissal))
    : [];

  const refreshScorecard = async () => {
    if (match.source !== 'sportscore') return;
    setLoadingDetail(true);
    try {
      const res = await api.getRealMatchDetail(match.id);
      setDetail(res);
    } catch {
      // Preserve existing detail if refresh fails
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${match.name} details`}
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-xl max-h-[90vh] md:max-h-full bg-[#0D1420] border-t md:border-t-0 md:border-l border-[#1F2937] rounded-t-3xl md:rounded-none flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="md:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-[#374151]" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1F2937] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold">
              {match.phase === 'live' ? (
                <span className="inline-flex items-center gap-1.5 text-[#10B981] uppercase tracking-wider">
                  <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                  Live
                </span>
              ) : match.phase === 'upcoming' ? (
                <span className="inline-flex items-center gap-1 text-[#60A5FA] uppercase tracking-wider">
                  <Calendar className="w-3 h-3" />
                  Upcoming
                </span>
              ) : (
                <span className="text-[#9CA3AF] uppercase tracking-wider">Result</span>
              )}
              <span className="text-[#4B5563]" aria-hidden="true">·</span>
              <span className="text-[#D1D5DB] uppercase">{match.matchType}</span>
              <span className="text-[#4B5563]" aria-hidden="true">·</span>
              <span className="text-[#9CA3AF]">{sourceLabel}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white leading-snug">
              {match.name}
            </h2>
            {match.seriesName && (
              <p className="text-xs text-[#9CA3AF] truncate">{match.seriesName}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close match details"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] flex items-center justify-center text-[#D1D5DB] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Status Banner */}
          <div
            className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
              match.phase === 'live'
                ? 'bg-[#064E3B]/25 border-[#10B981]/40 text-[#6EE7B7]'
                : match.phase === 'upcoming'
                  ? 'bg-[#111827] border-[#263244] text-[#93C5FD]'
                  : 'bg-[#111827] border-[#263244] text-[#E5E7EB]'
            }`}
          >
            {displayedStatusText}
          </div>

          {/* Teams */}
          {match.teams.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
                Teams
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {match.teams.map((team, idx) => (
                  <div
                    key={`${team.name}-${idx}`}
                    className="rounded-xl bg-[#111827] border border-[#1F2937] px-3.5 py-3 flex items-center gap-3"
                  >
                    {team.img && !failedLogos[team.img] ? (
                      <img
                        src={team.img}
                        alt={team.name}
                        referrerPolicy="no-referrer"
                        onError={() => setFailedLogos((prev) => ({ ...prev, [team.img!]: true }))}
                        className="w-8 h-8 rounded-full object-contain bg-[#090E16] border border-[#263244] p-0.5 shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#162032] border border-[#263244] flex items-center justify-center text-[11px] font-bold text-[#10B981] shrink-0">
                        {(team.shortName ?? team.name.slice(0, 3)).toUpperCase().slice(0, 3)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{team.name}</p>
                      {team.shortName && (
                        <p className="text-[11px] text-[#9CA3AF]">{team.shortName}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Scores */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
              Scores
            </h3>
            {displayedScores.length > 0 ? (
              <div className="rounded-xl bg-[#111827] border border-[#1F2937] divide-y divide-[#1F2937]">
                {displayedScores.map((s, idx) => (
                  <div
                    key={`${s.inning}-${idx}`}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <span className="text-sm text-[#D1D5DB] truncate">
                      {formatRealInningLabel(s.inning, match, idx)}
                    </span>
                    <span className="text-base font-bold text-white tabular-nums shrink-0">
                      {formatRealScore(s)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-[#111827] border border-dashed border-[#263244] px-4 py-3 text-xs text-[#9CA3AF]">
                {match.phase === 'upcoming'
                  ? 'Match has not started yet — live scores will appear once play begins.'
                  : 'Detailed innings score breakdown was not provided by the upstream source.'}
              </p>
            )}
          </section>

          {/* Live Batting & Bowling Scorecard (SportScore on-demand) */}
          {match.source === 'sportscore' && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
                  Scorecard
                </h3>
                <button
                  type="button"
                  onClick={() => void refreshScorecard()}
                  disabled={loadingDetail}
                  className="text-[11px] font-semibold text-[#10B981] hover:text-[#34D399] disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingDetail ? 'animate-spin' : ''}`} />
                  {loadingDetail ? 'Loading...' : 'Update'}
                </button>
              </div>

              {loadingDetail && !detail ? (
                <div className="rounded-xl bg-[#111827] border border-[#1F2937] p-4 space-y-2 animate-pulse">
                  <div className="h-3 w-32 bg-[#1F2937] rounded" />
                  <div className="h-4 w-full bg-[#1F2937] rounded" />
                  <div className="h-4 w-5/6 bg-[#1F2937] rounded" />
                  <div className="h-4 w-4/6 bg-[#1F2937] rounded" />
                </div>
              ) : detail?.available && detail.scorecard.length > 0 ? (
                <div className="space-y-4">
                  {activeRealBatters.length > 0 && (
                    <div
                      className="rounded-xl bg-[#0B111C] border border-[#1F2937] p-3.5 space-y-2.5"
                      data-testid="real-match-at-crease"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#10B981]">
                          Not Out Batters · Innings {latestLiveInnings?.inning}
                        </p>
                        <span className="text-[10px] text-[#9CA3AF]">
                          Strike order not provided by SportScore
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {[0, 1].map((slotIdx) => {
                          const batter = activeRealBatters[slotIdx];
                          if (!batter) {
                            return (
                              <div
                                key={`empty-slot-${slotIdx}`}
                                className="rounded-lg bg-[#111827] border border-dashed border-[#263244] px-3 py-2.5"
                              >
                                <p className="text-[10px] font-mono uppercase tracking-wider text-[#6B7280]">
                                  Partner
                                </p>
                                <p className="text-xs text-[#9CA3AF] mt-0.5">
                                  Not listed yet by SportScore
                                </p>
                              </div>
                            );
                          }
                          return (
                            <div
                              key={`active-bat-${batter.name}-${slotIdx}`}
                              className="rounded-lg bg-[#064E3B]/15 border border-[#10B981]/35 px-3 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#10B981]">
                                  Not Out
                                </p>
                                <p className="text-xs font-semibold text-white truncate">
                                  {batter.name}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="font-mono text-xs font-bold text-white tabular-nums">
                                  {batter.runs} <span className="font-normal text-[#9CA3AF]">({batter.balls})</span>
                                </p>
                                <p className="font-mono text-[10px] text-[#9CA3AF] tabular-nums">
                                  {batter.fours}×4 · {batter.sixes}×6 · SR {batter.strikeRate}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {detail.scorecard.map((inn) => {
                    const innTotals = computeInningsTotals(inn);
                    return (
                    <div key={`inn-${inn.inning}`} className="rounded-xl bg-[#111827] border border-[#1F2937] overflow-hidden">
                      <div className="px-4 py-2.5 bg-[#090E16] border-b border-[#1F2937] flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white">
                          {inn.teamName ? `${inn.teamName} · Innings ${inn.inning}` : `Innings ${inn.inning}`}
                        </span>
                        <span className="text-[#9CA3AF] tabular-nums">
                          {innTotals.totalRuns}/{innTotals.wickets}
                          {innTotals.balls > 0 ? ` (${innTotals.overs} ov)` : ''}
                          {innTotals.extras > 0 ? ` · ${innTotals.extras} extras` : ''}
                        </span>
                      </div>

                      {inn.batting.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-[#9CA3AF] border-b border-[#1F2937]">
                                <th className="text-left font-semibold px-3.5 py-2">Batter</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">R</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">B</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">4s</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">6s</th>
                                <th className="text-right font-semibold px-3.5 py-2 tabular-nums">SR</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1F2937]/70">
                              {inn.batting.map((b, bi) => {
                                const notOut = isRealBatterNotOut(b.out, b.dismissal);
                                return (
                                <tr
                                  key={`${inn.inning}-bat-${b.name}-${bi}`}
                                  className={`hover:bg-[#162032]/50 ${
                                    notOut && match.phase === 'live' && inn.inning === latestLiveInnings?.inning
                                      ? 'bg-[#064E3B]/10'
                                      : ''
                                  }`}
                                >
                                  <td className="px-3.5 py-2 min-w-[140px]">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <p className="font-medium text-white truncate">{b.name}</p>
                                      {notOut && (
                                        <span className="font-mono text-[10px] font-semibold uppercase text-[#10B981] shrink-0">
                                          Not out
                                        </span>
                                      )}
                                    </div>
                                    {b.dismissal && !notOut && (
                                      <p className="text-[11px] text-[#9CA3AF] truncate">{b.dismissal}</p>
                                    )}
                                  </td>
                                  <td className="text-right px-2 py-2 font-bold text-white tabular-nums">{b.runs}</td>
                                  <td className="text-right px-2 py-2 text-[#D1D5DB] tabular-nums">{b.balls}</td>
                                  <td className="text-right px-2 py-2 text-[#9CA3AF] tabular-nums">{b.fours}</td>
                                  <td className="text-right px-2 py-2 text-[#9CA3AF] tabular-nums">{b.sixes}</td>
                                  <td className="text-right px-3.5 py-2 text-[#9CA3AF] tabular-nums">{b.strikeRate}</td>
                                </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="border-t border-[#1F2937] bg-[#0B111C]/70">
                              <tr data-testid={`scorecard-extras-row-${inn.inning}`}>
                                <td className="px-3.5 py-2 text-[#9CA3AF] font-medium">Extras</td>
                                <td className="text-right px-2 py-2 font-semibold text-[#D1D5DB] tabular-nums">
                                  {innTotals.extras}
                                </td>
                                <td colSpan={4} className="px-3.5 py-2" />
                              </tr>
                              <tr
                                data-testid={`scorecard-total-row-${inn.inning}`}
                                className="border-t border-[#1F2937]/80"
                              >
                                <td className="px-3.5 py-2.5 text-white font-bold">
                                  Total{' '}
                                  <span className="font-normal text-[#9CA3AF] tabular-nums">
                                    ({innTotals.wickets} wkt{innTotals.wickets === 1 ? '' : 's'}
                                    {innTotals.balls > 0 ? ` · ${innTotals.overs} ov` : ''})
                                  </span>
                                </td>
                                <td className="text-right px-2 py-2.5 font-bold text-white tabular-nums">
                                  {innTotals.totalRuns}
                                </td>
                                <td colSpan={4} className="text-right px-3.5 py-2.5 text-[11px] text-[#9CA3AF] tabular-nums">
                                  {innTotals.batterRuns} + {innTotals.extras} extras
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      )}

                      {inn.bowling.length > 0 && (
                        <div className="overflow-x-auto border-t border-[#1F2937]">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-[#9CA3AF] border-b border-[#1F2937]">
                                <th className="text-left font-semibold px-3.5 py-2">Bowler</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">O</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">M</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">R</th>
                                <th className="text-right font-semibold px-2 py-2 tabular-nums">W</th>
                                <th className="text-right font-semibold px-3.5 py-2 tabular-nums">Econ</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1F2937]/70">
                              {inn.bowling.map((bw, bwi) => (
                                <tr key={`${inn.inning}-bowl-${bw.name}-${bwi}`} className="hover:bg-[#162032]/50">
                                  <td className="px-3.5 py-2 font-medium text-white truncate min-w-[130px]">{bw.name}</td>
                                  <td className="text-right px-2 py-2 text-[#D1D5DB] tabular-nums">{bw.overs}</td>
                                  <td className="text-right px-2 py-2 text-[#9CA3AF] tabular-nums">{bw.maidens}</td>
                                  <td className="text-right px-2 py-2 text-[#D1D5DB] tabular-nums">{bw.runs}</td>
                                  <td className="text-right px-2 py-2 font-bold text-[#10B981] tabular-nums">{bw.wickets}</td>
                                  <td className="text-right px-3.5 py-2 text-[#9CA3AF] tabular-nums">{bw.economy}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl bg-[#111827] border border-dashed border-[#263244] px-4 py-3 text-xs text-[#9CA3AF]">
                  {detail?.unavailableReason ?? 'Detailed batting and bowling scorecard is not available yet.'}
                </p>
              )}
            </section>
          )}

          {/* Schedule & Venue */}
          <section className="rounded-xl bg-[#111827] border border-[#1F2937] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Calendar className="w-4 h-4 text-[#10B981] mt-0.5 shrink-0" />
              <div className="space-y-0.5 min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Schedule
                </p>
                <p className="text-sm font-semibold text-white">{schedule.local}</p>
                {schedule.gmt && (
                  <p className="text-xs text-[#9CA3AF] tabular-nums">{schedule.gmt}</p>
                )}
              </div>
            </div>
            <div className="border-t border-[#1F2937] pt-3 flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#10B981] mt-0.5 shrink-0" />
              <div className="space-y-0.5 min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Venue
                </p>
                <p className="text-sm text-[#E5E7EB]">{match.venue ?? 'Venue TBC'}</p>
              </div>
            </div>
            {match.capabilities && (
              <div className="border-t border-[#1F2937] pt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#9CA3AF]">
                <span>
                  Ball-by-ball: <strong className="text-white">{match.capabilities.bbbEnabled ? 'Yes' : 'No'}</strong>
                </span>
                <span>
                  Squad: <strong className="text-white">{match.capabilities.hasSquad ? 'Available' : 'TBC'}</strong>
                </span>
                <span>
                  Fantasy: <strong className="text-white">{match.capabilities.fantasyEnabled ? 'Yes' : 'No'}</strong>
                </span>
              </div>
            )}
          </section>

          {/* Source Citations */}
          {match.citations.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
                Verified Sources
              </h3>
              <div className="flex flex-col gap-1.5">
                {match.citations.map((cite) => (
                  <a
                    key={cite.url}
                    href={cite.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#111827] hover:bg-[#162032] border border-[#1F2937] flex items-center justify-between gap-2 text-xs text-[#60A5FA] transition-colors"
                  >
                    <span className="truncate font-medium">{cite.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer Sync Meta */}
        <div className="px-5 py-3 border-t border-[#1F2937] bg-[#090E16] flex items-center justify-between gap-2 text-[11px] text-[#6B7280] shrink-0">
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <Radio className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            {match.source === 'sportscore' ? (
              <a
                href="https://sportscore.com/developers/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#9CA3AF] hover:text-[#10B981] underline underline-offset-2 truncate"
              >
                Powered by SportScore
              </a>
            ) : (
              'Real-world feed (never mixed with Demo Arena)'
            )}
          </span>
          <span className="tabular-nums shrink-0">
            Synced {new Date(displayedFetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      </div>
    </div>
  );
};
