import React, { useMemo, useState } from 'react';
import { Calendar, ChevronRight, Radio, Search } from 'lucide-react';
import type { HubSocketStatus } from '../hooks/useMatchHub';
import type { MatchListItem } from '../lib/api';
import type { MatchFormat, SeriesInfo } from '../shared/types';

export type HubTab = 'all' | 'live' | 'upcoming' | 'completed';

interface HubHomeViewProps {
  matches: MatchListItem[];
  series: SeriesInfo[];
  lastBallByMatch: Record<string, string>;
  loading: boolean;
  error: string | null;
  hubStatus: HubSocketStatus;
  activeTab: HubTab;
  onTabChange: (tab: HubTab) => void;
  onOpenMatch: (matchId: string) => void;
  onRetry: () => void;
}

const FORMATS: Array<MatchFormat | 'ALL'> = ['ALL', 'T20', 'ODI', 'Test'];

function formatStartTime(iso?: string): string {
  if (!iso) return 'Schedule TBC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Schedule TBC';
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  if (diffMs > 0 && diffMs < 60 * 60 * 1000) {
    return `Starts in ${Math.max(1, Math.round(diffMs / 60000))}m`;
  }
  if (diffMs > 0 && diffMs < 24 * 60 * 60 * 1000) {
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.round((diffMs % 3600000) / 60000);
    return `In ${hrs}h ${mins}m`;
  }
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getTeamLine(match: MatchListItem, teamIndex: 0 | 1): { score: string; overs: string; isBatting: boolean } {
  const team = match.teams[teamIndex];
  const teamInnings = match.scorecard.innings.filter(
    (i) => i.battingCode === team.code && match.status !== 'upcoming'
  );
  if (teamInnings.length === 0 || match.status === 'upcoming') {
    return { score: '—', overs: '', isBatting: false };
  }
  const latest = teamInnings[teamInnings.length - 1];
  const isBatting =
    (match.status === 'live' || match.status === 'innings_break') &&
    match.scorecard.currentInnings === latest.innings;

  if (teamInnings.length === 1) {
    return {
      score: `${latest.runs}/${latest.wickets}`,
      overs: `${latest.overs}`,
      isBatting,
    };
  }
  const scoreCombined = teamInnings.map((i) => `${i.runs}/${i.wickets}`).join(' & ');
  return {
    score: scoreCombined,
    overs: `${latest.overs}`,
    isBatting,
  };
}

function isLiveMatch(m: MatchListItem): boolean {
  return m.status === 'live' || m.status === 'innings_break';
}

export const HubHomeView: React.FC<HubHomeViewProps> = ({
  matches,
  series,
  lastBallByMatch,
  loading,
  error,
  hubStatus,
  activeTab,
  onTabChange,
  onOpenMatch,
  onRetry,
}) => {
  const [formatFilter, setFormatFilter] = useState<MatchFormat | 'ALL'>('ALL');
  const [seriesFilter, setSeriesFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const live = matches.filter(isLiveMatch).length;
    const upcoming = matches.filter((m) => m.status === 'upcoming').length;
    const completed = matches.filter((m) => m.status === 'completed').length;
    return { all: matches.length, live, upcoming, completed };
  }, [matches]);

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return matches.filter((m) => {
      if (activeTab === 'live' && !isLiveMatch(m)) return false;
      if (activeTab === 'upcoming' && m.status !== 'upcoming') return false;
      if (activeTab === 'completed' && m.status !== 'completed') return false;
      if (formatFilter !== 'ALL' && m.format !== formatFilter) return false;
      if (seriesFilter !== 'ALL' && m.seriesId !== seriesFilter) return false;
      if (q) {
        const hay = `${m.title} ${m.teams[0].code} ${m.teams[1].code} ${m.seriesName ?? ''} ${m.venue} ${m.city} ${m.format}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [matches, activeTab, formatFilter, seriesFilter, query]);

  const groupedBySeries = useMemo(() => {
    const map = new Map<string, { id: string; name: string; format: MatchFormat; items: MatchListItem[] }>();
    for (const m of filteredMatches) {
      const key = m.seriesId ?? m.seriesName ?? 'other';
      let g = map.get(key);
      if (!g) {
        g = {
          id: key,
          name: m.seriesName ?? 'Featured Fixtures',
          format: m.format,
          items: [],
        };
        map.set(key, g);
      }
      g.items.push(m);
    }
    const groups = [...map.values()].map((g) => ({
      ...g,
      items: [...g.items].sort((a, b) => Number(isLiveMatch(b)) - Number(isLiveMatch(a))),
    }));
    // Always float groups containing live matches to the very top
    groups.sort((a, b) => {
      const aLive = a.items.some(isLiveMatch) ? 1 : 0;
      const bLive = b.items.some(isLiveMatch) ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return 0;
    });
    return groups;
  }, [filteredMatches]);

  const featuredDemo = useMemo(
    () => matches.find((m) => m.id === 'demo') ?? matches.find(isLiveMatch) ?? null,
    [matches]
  );

  const demoTeamA = featuredDemo ? getTeamLine(featuredDemo, 0) : null;
  const demoTeamB = featuredDemo ? getTeamLine(featuredDemo, 1) : null;
  const demoActiveInn = featuredDemo
    ? featuredDemo.scorecard.innings.find((i) => i.innings === featuredDemo.scorecard.currentInnings) ??
      featuredDemo.scorecard.innings[0]
    : null;
  const demoLastBall = featuredDemo
    ? lastBallByMatch[featuredDemo.id] ?? featuredDemo.scorecard.recentBalls[0]?.eventLabel ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Featured Always-Live Demo Match Card */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0F1B2D] via-[#111827] to-[#0A141E] border border-[#1F2F46] p-5 sm:p-7 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#9CA3AF]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#10B981]">
                <span
                  aria-hidden="true"
                  className={`inline-block w-2 h-2 rounded-full ${
                    hubStatus === 'connected' ? 'bg-[#10B981] animate-pulse' : 'bg-[#6B7280]'
                  }`}
                />
                {hubStatus === 'connected' ? 'LIVE · DEMO MATCH' : hubStatus === 'offline' ? 'OFFLINE CACHE' : 'CONNECTING'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{counts.live} live</span>
              {counts.upcoming > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{counts.upcoming} upcoming</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{counts.completed} completed</span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
              {featuredDemo ? featuredDemo.title : 'Krikbuzz Live Match Centre'}
            </h1>

            {featuredDemo && demoTeamA && demoTeamB && demoActiveInn ? (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: featuredDemo.teams[0].color }}
                  />
                  <span className="text-sm font-semibold text-[#E5E7EB]">{featuredDemo.teams[0].code}</span>
                  <span className="font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
                    {demoTeamA.score}
                  </span>
                  {demoTeamA.overs && (
                    <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">({demoTeamA.overs})</span>
                  )}
                </div>

                <span className="text-xs font-semibold text-[#6B7280] uppercase">vs</span>

                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: featuredDemo.teams[1].color }}
                  />
                  <span className="text-sm font-semibold text-[#E5E7EB]">{featuredDemo.teams[1].code}</span>
                  <span className="font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
                    {demoTeamB.score}
                  </span>
                  {demoTeamB.overs && (
                    <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">({demoTeamB.overs})</span>
                  )}
                </div>

                <span className="font-mono text-xs text-[#10B981] tabular-nums font-semibold">
                  CRR {demoActiveInn.runRate.toFixed(2)}
                </span>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-[#9CA3AF]">
                Live ball-by-ball scores, Worm &amp; Manhattan charts, partnerships, and playing XIs.
              </p>
            )}

            {featuredDemo && (
              <p className="text-xs text-[#9CA3AF]">
                {featuredDemo.venue}, {featuredDemo.city} · Simulated continuous loop (new ball every 3s)
              </p>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {demoLastBall && (
              <div
                title={`Latest delivery: ${demoLastBall}`}
                className={`w-12 h-12 rounded-xl flex items-center justify-center font-mono text-base font-bold tabular-nums border ${
                  demoLastBall === 'W'
                    ? 'bg-[#7F1D1D] border-[#EF4444]/60 text-white'
                    : demoLastBall === '6'
                      ? 'bg-[#78350F] border-[#F59E0B]/60 text-[#FCD34D]'
                      : demoLastBall === '4'
                        ? 'bg-[#065F46] border-[#10B981]/60 text-[#6EE7B7]'
                        : 'bg-[#162032] border-[#263244] text-white'
                }`}
              >
                {demoLastBall}
              </div>
            )}

            {featuredDemo && (
              <button
                type="button"
                onClick={() => onOpenMatch(featuredDemo.id)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E1E] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Radio className="w-4 h-4" />
                View Live Match
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Simulated Match Hub Header & Filters */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="font-display text-xl font-bold text-white tracking-tight">
            Simulated Match Hub
          </h2>
          <span className="text-[11px] font-medium text-[#9CA3AF]">
            Demo &amp; multi-format fixtures
          </span>
        </div>

        <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Status Tabs */}
            <div
              role="tablist"
              aria-label="Match status filter"
              className="inline-flex items-center gap-1 p-1 bg-[#090E16] border border-[#1F2937] rounded-lg overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: 'all', label: `All (${counts.all})` },
                  { id: 'live', label: `Live (${counts.live})` },
                  ...(counts.upcoming > 0 ? [{ id: 'upcoming' as HubTab, label: `Upcoming (${counts.upcoming})` }] : []),
                  { id: 'completed', label: `Completed (${counts.completed})` },
                ] as Array<{ id: HubTab; label: string }>
              ).map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onTabChange(t.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#10B981] text-[#052E1E]'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Search */}
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search team, venue, series..."
                aria-label="Search cricket matches"
                className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#263244] bg-[#090E16] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#10B981]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#1F2937]">
            {/* Format Filter */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-[#9CA3AF] mr-1">Format:</span>
              {FORMATS.map((fmt) => {
                const active = formatFilter === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormatFilter(fmt)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1F2937] text-[#10B981] border border-[#10B981]/50'
                        : 'bg-[#090E16] text-[#9CA3AF] border border-[#1F2937] hover:text-white'
                    }`}
                  >
                    {fmt === 'ALL' ? 'All' : fmt}
                  </button>
                );
              })}
            </div>

            {/* Series Filter */}
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Filter by series"
                value={seriesFilter}
                onChange={(e) => setSeriesFilter(e.target.value)}
                className="h-8 px-2.5 text-xs font-medium rounded-md border border-[#263244] bg-[#090E16] text-[#E5E7EB] focus:outline-none focus:border-[#10B981]"
              >
                <option value="ALL">All Competitions</option>
                {series.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.format})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* States */}
        {loading && matches.length === 0 ? (
          <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-8 text-center text-sm text-[#9CA3AF]">
            Loading live, upcoming, and completed matches...
          </div>
        ) : error && matches.length === 0 ? (
          <div className="bg-[#111827] rounded-2xl border border-[#7F1D1D] p-8 text-center space-y-3">
            <p className="text-sm text-[#FCA5A5] font-medium">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-2 text-xs font-bold bg-[#10B981] text-[#052E1E] rounded-lg cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : groupedBySeries.length === 0 ? (
          <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-10 text-center space-y-2">
            <p className="font-semibold text-white">No matches match your filters</p>
            <p className="text-xs text-[#9CA3AF]">Try clearing search or switching back to All formats.</p>
            <button
              type="button"
              onClick={() => {
                setFormatFilter('ALL');
                setSeriesFilter('ALL');
                setQuery('');
                onTabChange('all');
              }}
              className="mt-2 px-3.5 py-1.5 text-xs font-semibold text-[#10B981] bg-[#064E3B]/40 border border-[#10B981]/30 rounded-lg cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedBySeries.map((group) => (
              <section key={group.id} className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-[#0D1420] border-b border-[#1F2937] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-display text-base font-semibold tracking-tight text-white truncate">
                      {group.name}
                    </span>
                    <span className="text-xs font-medium text-[#9CA3AF]">· {group.format}</span>
                  </div>
                  <span className="text-xs text-[#6B7280] tabular-nums shrink-0">
                    {group.items.length} {group.items.length === 1 ? 'match' : 'matches'}
                  </span>
                </div>

                <div className="divide-y divide-[#1F2937]">
                  {group.items.map((m) => {
                    const live = isLiveMatch(m);
                    const teamA = getTeamLine(m, 0);
                    const teamB = getTeamLine(m, 1);
                    const lastBall = lastBallByMatch[m.id] ?? m.scorecard.recentBalls[0]?.eventLabel ?? null;
                    const activeInn =
                      m.scorecard.innings.find((i) => i.innings === m.scorecard.currentInnings) ??
                      m.scorecard.innings[0];

                    let statusMeta = '';
                    if (m.status === 'upcoming') {
                      statusMeta = formatStartTime(m.scheduledAt);
                    } else if (m.status === 'completed') {
                      statusMeta = m.resultText ?? m.scorecard.resultText ?? 'Completed';
                    } else if (m.status === 'innings_break') {
                      statusMeta = 'Innings Break';
                    } else if (m.scorecard.requiredRuns !== null && m.scorecard.ballsRemaining !== null) {
                      statusMeta = `${activeInn.battingCode} need ${m.scorecard.requiredRuns} in ${m.scorecard.ballsRemaining}b`;
                    } else if (m.format === 'Test') {
                      statusMeta = `${m.dayNumber ? `Day ${m.dayNumber}` : 'Live Test'}${m.sessionLabel ? ` · ${m.sessionLabel}` : ''}`;
                    } else {
                      statusMeta = `CRR ${activeInn.runRate.toFixed(2)}`;
                    }

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onOpenMatch(m.id)}
                        className="w-full text-left px-4 sm:px-5 py-4 hover:bg-[#162032] transition-colors flex items-center justify-between gap-4 cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#10B981]"
                      >
                        <div className="min-w-0 flex-1 space-y-2">
                          {/* Meta Row */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#9CA3AF]">
                            {live ? (
                              <span className="font-bold text-[#10B981] inline-flex items-center gap-1">
                                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                                {m.status === 'innings_break' ? 'BREAK' : 'LIVE'}
                              </span>
                            ) : m.status === 'upcoming' ? (
                              <span className="inline-flex items-center gap-1 text-[#60A5FA] font-semibold">
                                <Calendar className="w-3 h-3" />
                                UPCOMING
                              </span>
                            ) : (
                              <span className="font-semibold text-[#9CA3AF]">FINAL</span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{m.matchNumber ?? m.format}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{m.city}</span>
                            {(m.isDemoLoop || m.id === 'demo') && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[#10B981]">DEMO</span>
                              </>
                            )}
                          </div>

                          {/* Team Rows */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  aria-hidden="true"
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: m.teams[0].color }}
                                />
                                <span
                                  className={`text-sm truncate ${
                                    teamA.isBatting ? 'font-bold text-white' : 'font-semibold text-[#D1D5DB]'
                                  }`}
                                >
                                  {m.teams[0].name}
                                </span>
                              </div>
                              <div className="font-mono text-sm tabular-nums shrink-0 flex items-baseline gap-1.5">
                                <span className={teamA.isBatting ? 'font-bold text-white' : 'font-semibold text-[#D1D5DB]'}>
                                  {teamA.score}
                                </span>
                                {teamA.overs && (
                                  <span className="text-[11px] text-[#6B7280]">({teamA.overs})</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  aria-hidden="true"
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: m.teams[1].color }}
                                />
                                <span
                                  className={`text-sm truncate ${
                                    teamB.isBatting ? 'font-bold text-white' : 'font-semibold text-[#D1D5DB]'
                                  }`}
                                >
                                  {m.teams[1].name}
                                </span>
                              </div>
                              <div className="font-mono text-sm tabular-nums shrink-0 flex items-baseline gap-1.5">
                                <span className={teamB.isBatting ? 'font-bold text-white' : 'font-semibold text-[#D1D5DB]'}>
                                  {teamB.score}
                                </span>
                                {teamB.overs && (
                                  <span className="text-[11px] text-[#6B7280]">({teamB.overs})</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Status Line */}
                          <p
                            className={`text-xs font-medium truncate ${
                              m.status === 'completed'
                                ? 'text-[#10B981]'
                                : m.status === 'upcoming'
                                  ? 'text-[#9CA3AF]'
                                  : 'text-[#FCD34D]'
                            }`}
                          >
                            {statusMeta}
                            {live && m.scorecard.requiredRunRate !== null && m.scorecard.requiredRunRate > 0 && (
                              <span className="text-[#9CA3AF] font-mono tabular-nums">
                                {' '}· RRR {m.scorecard.requiredRunRate.toFixed(2)}
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Right Action & Last Ball */}
                        <div className="flex items-center gap-3 shrink-0">
                          {live && lastBall && (
                            <div
                              title={`Latest delivery: ${lastBall}`}
                              className={`hidden sm:flex min-w-[34px] h-8 px-2 items-center justify-center rounded-md font-mono text-xs font-bold tabular-nums ${
                                lastBall === 'W'
                                  ? 'bg-[#EF4444] text-white'
                                  : lastBall === '6'
                                    ? 'bg-[#F59E0B] text-[#111827]'
                                    : lastBall === '4'
                                      ? 'bg-[#10B981] text-[#052E1E]'
                                      : 'bg-[#1F2937] text-white'
                              }`}
                            >
                              {lastBall}
                            </div>
                          )}
                          <ChevronRight className="w-4 h-4 text-[#6B7280] group-hover:text-[#10B981] transition-colors" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <p className="text-[11px] text-[#6B7280] text-center pb-2">
        Simulated multi-match cricket data persisted in PostgreSQL with Socket.IO &amp; WebSocket real-time replay.
      </p>
    </div>
  );
};
