import React from 'react';
import { ArrowLeft, Calendar, MapPin } from 'lucide-react';
import type { ConnectionState } from '../hooks/useMatchSocket';
import type { BallEvent, MatchInfo, MatchScorecard } from '../shared/types';

const STADIUM_IMAGE = '/src/assets/images/stadium_floodlight_pitch_1798033455942.jpg';

interface MatchHeroProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  connectionState: ConnectionState;
  connectedFans: number;
  lastBall: BallEvent | null;
  onBackToHub: () => void;
  onSelectPlayer: (playerName: string) => void;
}

export const MatchHero: React.FC<MatchHeroProps> = ({
  match,
  scorecard,
  connectionState,
  connectedFans,
  lastBall,
  onBackToHub,
  onSelectPlayer,
}) => {
  const isUpcoming = scorecard.status === 'upcoming';
  const activeInn =
    scorecard.innings.find((i) => i.innings === scorecard.currentInnings) ??
    scorecard.innings[0];
  const priorInnings = scorecard.innings.filter((i) => i.innings !== activeInn.innings);
  const striker = activeInn.batters.find((b) => b.name === scorecard.currentStriker);
  const nonStriker = activeInn.batters.find((b) => b.name === scorecard.currentNonStriker);
  const bowler = activeInn.bowlers.find((b) => b.name === scorecard.currentBowler);
  const currentOverSummary = activeInn.oversList[activeInn.oversList.length - 1];

  const streamLabel = isUpcoming
    ? 'Upcoming'
    : scorecard.status === 'completed'
      ? 'Completed'
      : connectionState === 'live'
        ? 'Live'
        : connectionState === 'reconnecting'
          ? 'Reconnecting'
          : connectionState === 'offline'
            ? 'Offline'
            : 'Connecting';

  const statusText = isUpcoming
    ? match.scheduledAt
      ? `Scheduled for ${new Date(match.scheduledAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      : 'Scheduled fixture'
    : scorecard.status === 'completed'
      ? scorecard.resultText ?? 'Match completed'
      : scorecard.status === 'innings_break'
        ? 'Innings break'
        : scorecard.target !== null && scorecard.requiredRuns !== null && scorecard.ballsRemaining !== null
          ? `${activeInn.battingCode} need ${scorecard.requiredRuns} runs in ${scorecard.ballsRemaining} balls`
          : match.toss;

  return (
    <section
      aria-label="Match scoreboard header"
      className="relative overflow-hidden rounded-2xl bg-[#0D1420] border border-[#1F2F46] text-white"
    >
      <img
        src={STADIUM_IMAGE}
        alt="Twilight cricket stadium under floodlights"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-25"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#090E16]/95 via-[#0D1420]/90 to-[#090E16]/80"
      />

      <div className="relative p-5 sm:p-6 lg:p-7">
        {/* Top Row: Back link & match metadata */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#9CA3AF]">
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 font-semibold text-white hover:text-[#10B981] transition-colors cursor-pointer mr-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Matches
            </button>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <span
                aria-hidden="true"
                className={`inline-block w-2 h-2 rounded-full ${
                  isUpcoming
                    ? 'bg-[#60A5FA]'
                    : scorecard.status === 'completed'
                      ? 'bg-[#9CA3AF]'
                      : connectionState === 'live'
                        ? 'bg-[#10B981] animate-pulse'
                        : connectionState === 'reconnecting'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#6B7280]'
                }`}
              />
              {streamLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>{match.seriesName ?? match.format}</span>
            {match.matchNumber && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">{match.matchNumber}</span>
              </>
            )}
            <span aria-hidden="true" className="hidden md:inline">·</span>
            <span className="hidden md:inline">{match.format}</span>
            {(match.isDemoLoop || match.id === 'demo') && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-[#10B981]">DEMO</span>
              </>
            )}
            {!isUpcoming && scorecard.status !== 'completed' && (
              <>
                <span aria-hidden="true" className="hidden lg:inline">·</span>
                <span className="hidden lg:inline tabular-nums">{connectedFans} watching</span>
              </>
            )}
          </div>

          {!isUpcoming && (
            <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
              Ball #{scorecard.lastSeq}
            </span>
          )}
        </div>

        {/* Upcoming Fixture Preview */}
        {isUpcoming ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-6 items-end">
            <div>
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
                {match.teams[0].name}{' '}
                <span className="text-[#6B7280] font-medium">vs</span>{' '}
                {match.teams[1].name}
              </h1>
              <p className="mt-3 text-sm text-[#60A5FA] font-medium inline-flex items-center gap-2">
                <Calendar className="w-4 h-4" />
                {statusText}
              </p>
            </div>

            <div className="space-y-2 border-t lg:border-t-0 lg:border-l border-[#1F2937] pt-4 lg:pt-0 lg:pl-6 text-xs text-[#D1D5DB]">
              <p className="inline-flex items-center gap-1.5 font-semibold text-white">
                <MapPin className="w-3.5 h-3.5 text-[#10B981]" />
                {match.venue}, {match.city}
              </p>
              <p>{match.toss}</p>
              {match.venueDetails && (
                <p className="text-[#9CA3AF]">{match.venueDetails.pitchType}</p>
              )}
            </div>
          </div>
        ) : (
          /* Live or Completed Scoreboard Row */
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-6 items-end">
            <div>
              <p className="text-sm font-medium text-[#D1D5DB] mb-1">
                {activeInn.battingTeam} <span className="text-[#6B7280]">vs</span> {activeInn.bowlingTeam}
                {match.format === 'Test' && (
                  <span className="text-[#9CA3AF]">
                    {' '}· Inn {activeInn.innings}
                    {match.dayNumber ? ` · Day ${match.dayNumber}` : ''}
                    {match.sessionLabel ? ` · ${match.sessionLabel}` : ''}
                  </span>
                )}
              </p>

              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <div
                  data-testid="live-score"
                  className="font-display text-5xl sm:text-6xl font-bold tracking-tight tabular-nums leading-none text-white"
                >
                  {activeInn.runs}/{activeInn.wickets}
                </div>
                <div className="font-mono text-lg sm:text-xl text-[#D1D5DB] tabular-nums">
                  ({activeInn.overs}{match.format !== 'Test' ? ` / ${match.totalOvers}` : ''} ov)
                </div>
                <div className="font-mono text-xs sm:text-sm text-[#10B981] tabular-nums font-semibold">
                  CRR {activeInn.runRate.toFixed(2)}
                  {scorecard.requiredRunRate !== null && scorecard.requiredRunRate > 0 && scorecard.status === 'live' && (
                    <span className="text-[#FCD34D]"> · RRR {scorecard.requiredRunRate.toFixed(2)}</span>
                  )}
                </div>
              </div>

              {priorInnings.length > 0 && (
                <p className="mt-1.5 font-mono text-xs text-[#9CA3AF] tabular-nums">
                  {priorInnings
                    .map((i) => `Inn ${i.innings} ${i.battingCode} ${i.runs}/${i.wickets} (${i.overs})`)
                    .join(' · ')}
                  {scorecard.target !== null ? ` · Target ${scorecard.target}` : ''}
                </p>
              )}

              <p className="mt-3 text-sm text-[#FCD34D] font-medium">
                {statusText}
              </p>
            </div>

            {/* Right side: Current batters, bowler & latest over strip */}
            <div className="space-y-3 border-t lg:border-t-0 lg:border-l border-[#1F2937] pt-4 lg:pt-0 lg:pl-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(striker?.name ?? scorecard.currentStriker ?? '')}
                        className="font-semibold text-white hover:text-[#10B981] truncate cursor-pointer text-left"
                      >
                        {striker?.name ?? scorecard.currentStriker}*
                      </button>
                      <span className="font-mono text-[10px] font-semibold uppercase text-[#10B981] shrink-0">
                        Striker
                      </span>
                    </div>
                    <span className="font-mono text-xs text-white tabular-nums shrink-0">
                      {striker?.runs ?? 0} ({striker?.balls ?? 0})
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[#9CA3AF]">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(nonStriker?.name ?? scorecard.currentNonStriker ?? '')}
                        className="hover:text-white truncate cursor-pointer text-left"
                      >
                        {nonStriker?.name ?? scorecard.currentNonStriker}
                      </button>
                      <span className="font-mono text-[10px] uppercase text-[#6B7280] shrink-0">
                        Non-Striker
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums shrink-0">
                      {nonStriker?.runs ?? 0} ({nonStriker?.balls ?? 0})
                    </span>
                  </div>
                </div>

                <div className="space-y-1 sm:border-l sm:border-[#1F2937] sm:pl-3">
                  <p className="text-[11px] text-[#6B7280] font-medium">Bowling</p>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(bowler?.name ?? scorecard.currentBowler ?? '')}
                      className="font-medium text-[#E5E7EB] hover:text-[#10B981] truncate cursor-pointer text-left"
                    >
                      {bowler?.name ?? scorecard.currentBowler}
                    </button>
                    <span className="font-mono text-xs text-[#D1D5DB] tabular-nums shrink-0">
                      {bowler?.wickets ?? 0}/{bowler?.runs ?? 0} ({bowler?.overs ?? '0.0'})
                    </span>
                  </div>
                </div>
              </div>

              {/* Current Over Ball-by-Ball Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1F2937]">
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  <span className="text-xs text-[#9CA3AF] whitespace-nowrap shrink-0 font-mono">
                    Ov {currentOverSummary?.over ?? scorecard.currentOver}:
                  </span>
                  {(currentOverSummary?.balls ?? []).map((b) => (
                    <span
                      key={b.seq}
                      className={`min-w-[28px] h-7 px-1.5 inline-flex items-center justify-center rounded-md font-mono text-xs font-bold tabular-nums shrink-0 ${
                        b.isWicket
                          ? 'bg-[#EF4444] text-white'
                          : b.label === '6'
                            ? 'bg-[#F59E0B] text-[#111827]'
                            : b.label === '4'
                              ? 'bg-[#10B981] text-[#052E1E]'
                              : 'bg-[#1F2937] text-white'
                      }`}
                    >
                      {b.label}
                    </span>
                  ))}
                  {(currentOverSummary?.balls.length ?? 0) === 0 && (
                    <span className="text-xs text-[#6B7280]">Waiting for first delivery</span>
                  )}
                </div>

                {lastBall && (
                  <span className="font-mono text-xs font-semibold text-[#D1D5DB] tabular-nums shrink-0">
                    Last: {lastBall.eventLabel}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
