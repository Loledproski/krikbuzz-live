import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  ExternalLink,
  Globe,
  MapPin,
  Radio,
  RefreshCw,
  Search,
} from 'lucide-react';
import { type RealMatchesApiResponse, type RealMatchRecord } from '../lib/api';
import { useRealMatchesSocket } from '../hooks/useRealMatchesSocket';
import {
  filterAndSortRealMatches,
  formatRealInningLabel,
  formatRealScore,
  groupUpcomingMatchesByDate,
} from '../shared/realMatchParser';
import { RealMatchDetailDrawer } from './RealMatchDetailDrawer';

export type RealPhaseTab = 'live' | 'upcoming' | 'completed' | 'all';

interface RealMatchesHomeViewProps {
  phaseTab: RealPhaseTab;
  onPhaseTabChange: (tab: RealPhaseTab) => void;
  onOpenDemoArena: () => void;
  onToast: (toast: { kind: 'wicket' | 'score'; title: string; body: string }) => void;
}

const FORMAT_OPTIONS = ['all', 't20', 'odi', 'test'] as const;

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

function formatFixtureStart(dateTimeGmt: string | null, fallbackDate: string | null): string {
  if (!dateTimeGmt) return fallbackDate ?? 'Time TBC';
  const d = new Date(dateTimeGmt);
  if (Number.isNaN(d.getTime())) return fallbackDate ?? dateTimeGmt;
  const diffMs = d.getTime() - Date.now();
  if (diffMs > 0 && diffMs < 60 * 60 * 1000) {
    return `Starts in ${Math.max(1, Math.round(diffMs / 60000))}m`;
  }
  if (diffMs > 0 && diffMs < 24 * 60 * 60 * 1000) {
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.round((diffMs % 3600000) / 60000);
    return `In ${hrs}h ${mins}m · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const RealMatchesHomeView: React.FC<RealMatchesHomeViewProps> = ({
  phaseTab,
  onPhaseTabChange,
  onOpenDemoArena,
  onToast,
}) => {
  const [formatFilter, setFormatFilter] = useState<(typeof FORMAT_OPTIONS)[number]>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [, setClockTick] = useState(0);
  const phaseTabRef = useRef(phaseTab);
  phaseTabRef.current = phaseTab;

  const handleFirstData = useCallback(
    (res: RealMatchesApiResponse) => {
      if (phaseTabRef.current === 'live' && res.counts.live === 0 && res.counts.all > 0) {
        onPhaseTabChange('all');
      }
    },
    [onPhaseTabChange]
  );

  const {
    data,
    loading,
    refreshing,
    error,
    socketStatus,
    cooldownRemainingSec,
    manualRefresh,
  } = useRealMatchesSocket({
    onFirstData: handleFirstData,
  });

  // Lightweight clock tick solely to refresh human-readable relative times ("Updated 18s ago")
  useEffect(() => {
    const clockId = window.setInterval(() => setClockTick((t) => t + 1), 15_000);
    return () => window.clearInterval(clockId);
  }, []);

  const selectedMatch = useMemo(() => {
    if (!selectedMatchId) return null;
    return (data?.matches ?? []).find((m) => m.id === selectedMatchId) ?? null;
  }, [data?.matches, selectedMatchId]);

  const handleManualRefresh = async () => {
    try {
      const res = await manualRefresh();
      if (res.sync.refreshReason === 'cached_cooldown') {
        onToast({
          kind: 'score',
          title: 'Recently synced',
          body: 'Showing latest cached real matches to protect upstream API quotas.',
        });
      } else if (res.sync.refreshReason === 'upstream_quota_exceeded') {
        onToast({
          kind: 'wicket',
          title: 'API quota reached',
          body: res.message,
        });
      } else if (res.sync.refreshReason === 'fresh' || res.sync.refreshReason === 'fallback_used') {
        const srcName =
          res.sync.source === 'sportscore'
            ? 'SportScore'
            : res.sync.source === 'cricapi'
              ? 'CricAPI fallback'
              : 'Web Search';
        onToast({
          kind: 'score',
          title: 'Real matches updated',
          body: `${res.counts.all} fixtures synced (${srcName}).`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to refresh real matches.';
      onToast({ kind: 'wicket', title: 'Refresh failed', body: msg });
    }
  };

  const filteredMatches = useMemo(() => {
    const items = data?.matches ?? [];
    return filterAndSortRealMatches(items, {
      phase: phaseTab,
      format: formatFilter,
      q: searchQuery,
    });
  }, [data?.matches, phaseTab, formatFilter, searchQuery]);

  const upcomingDateGroups = useMemo(() => {
    if (phaseTab !== 'upcoming') return [];
    return groupUpcomingMatchesByDate(filteredMatches);
  }, [phaseTab, filteredMatches]);

  const counts = data?.counts ?? { all: 0, live: 0, upcoming: 0, completed: 0 };
  const sync = data?.sync;
  const sourceBadge =
    loading && !data
      ? 'Loading'
      : sync?.source === 'sportscore'
        ? 'SportScore'
        : sync?.source === 'cricapi'
          ? 'CricAPI · Fallback'
          : sync?.source === 'web_search'
            ? 'Web Search · Grounded'
            : sync?.sportScoreAvailable
              ? 'SportScore'
              : sync?.cricApiConfigured
                ? 'CricAPI configured'
                : sync?.geminiConfigured
                  ? 'Web Search fallback'
                  : 'Not configured';

  const isPausedQuota = sync?.autoSyncStatus === 'paused_quota' && sync?.source === 'cricapi';
  const isWarningState =
    (sync?.refreshReason === 'upstream_quota_exceeded' && counts.all === 0) ||
    sync?.refreshReason === 'stale_cache_error' ||
    sync?.refreshReason === 'unconfigured';

  const syncIntervalSec =
    sync?.syncIntervalMs && sync.syncIntervalMs > 0 ? Math.round(sync.syncIntervalMs / 1000) : null;
  const cadenceLabel =
    syncIntervalSec === null
      ? ''
      : syncIntervalSec < 60
        ? ` · Auto ${syncIntervalSec}s`
        : ` · Auto ${Math.round(syncIntervalSec / 60)}m`;

  const socketLabel =
    socketStatus === 'connected'
      ? isPausedQuota
        ? 'Live connected · Auto-sync paused'
        : counts.live > 0
          ? `Live connected${cadenceLabel || ' · Auto 20s'}`
          : 'Live connected'
      : socketStatus === 'reconnecting'
        ? 'Reconnecting…'
        : socketStatus === 'disconnected'
          ? 'Offline'
          : 'Connecting…';

  const socketDotClass =
    socketStatus === 'connected'
      ? isPausedQuota
        ? 'bg-[#F59E0B]'
        : 'bg-[#10B981]'
      : socketStatus === 'reconnecting'
        ? 'bg-[#F59E0B] animate-pulse'
        : 'bg-[#6B7280]';

  return (
    <div className="space-y-5">
      {/* Broadcast Hero Header */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0F1B2D] via-[#111827] to-[#0A141E] border border-[#1F2F46] p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="space-y-1 text-xs font-medium text-[#9CA3AF]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#10B981] whitespace-nowrap">
                  <Globe className="w-3.5 h-3.5" />
                  {sourceBadge}
                </span>
                <span className="whitespace-nowrap">· {counts.live} live</span>
                <span className="whitespace-nowrap">· {counts.upcoming} upcoming</span>
                <span className="whitespace-nowrap">· {counts.completed} recent</span>
                {sync?.lastSuccessAt && (
                  <span className="whitespace-nowrap">· Updated {formatRelativeTime(sync.lastSuccessAt)}</span>
                )}
              </div>
              <div className="inline-flex items-center gap-1.5 text-[#D1D5DB] whitespace-nowrap">
                <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${socketDotClass}`} />
                {socketLabel}
              </div>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
              Real-World Cricket Live
            </h1>
            <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-2xl">
              Current international and major league fixtures happening now or coming up next. Never mixed with simulated demo scores.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing || cooldownRemainingSec > 0}
              className="min-h-[44px] px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-60 text-[#052E1E] text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing
                ? 'Syncing...'
                : cooldownRemainingSec > 0
                  ? `Wait ${cooldownRemainingSec}s`
                  : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={onOpenDemoArena}
              className="min-h-[44px] px-4 rounded-xl bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-[#F3F4F6] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Radio className="w-4 h-4 text-[#10B981]" />
              Demo Arena
            </button>
          </div>
        </div>

        {/* Status / Quota Notice */}
        {isWarningState && data?.message && (
          <div
            role="status"
            className="mt-4 rounded-xl bg-[#78350F]/25 border border-[#F59E0B]/40 px-4 py-3 flex items-start gap-2.5 text-xs text-[#FDE68A]"
          >
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="font-semibold text-white">
                {sync?.refreshReason === 'upstream_quota_exceeded'
                  ? 'Live feed quota temporarily reached'
                  : sync?.refreshReason === 'unconfigured'
                    ? 'Server data source setup needed'
                    : 'Live refresh unavailable'}
              </p>
              <p className="leading-relaxed text-[#FDE68A]/90">{data.message}</p>
            </div>
          </div>
        )}
      </section>

      {/* Filter Toolbar */}
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Phase Tabs */}
          <div
            role="tablist"
            aria-label="Real match status filter"
            className="w-full sm:w-auto grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 bg-[#090E16] border border-[#1F2937] rounded-xl"
          >
            {(
              [
                { id: 'live', label: `Live`, count: counts.live },
                { id: 'upcoming', label: `Soon`, desktopLabel: `Upcoming`, count: counts.upcoming },
                { id: 'completed', label: `Recent`, count: counts.completed },
                { id: 'all', label: `All`, count: counts.all },
              ] as Array<{ id: RealPhaseTab; label: string; desktopLabel?: string; count: number }>
            ).map((t) => {
              const active = phaseTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onPhaseTabChange(t.id)}
                  className={`min-h-[40px] px-1.5 sm:px-3.5 text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 ${
                    active
                      ? 'bg-[#10B981] text-[#052E1E]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{t.label}</span>
                  <span className="hidden sm:inline">{t.desktopLabel ?? t.label}</span>
                  <span className="opacity-80">({t.count})</span>
                </button>
              );
            })}
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team, series, venue..."
              aria-label="Search real cricket matches"
              className="w-full min-h-[40px] pl-9 pr-3 text-xs rounded-lg border border-[#263244] bg-[#090E16] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#10B981]"
            />
          </div>
        </div>

        {/* Format Filters */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-2.5 border-t border-[#1F2937]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-[#9CA3AF] mr-1">Format:</span>
            {FORMAT_OPTIONS.map((fmt) => {
              const active = formatFilter === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormatFilter(fmt)}
                  className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer uppercase ${
                    active
                      ? 'bg-[#1F2937] text-[#10B981] border border-[#10B981]/50'
                      : 'bg-[#090E16] text-[#9CA3AF] border border-[#1F2937] hover:text-white'
                  }`}
                >
                  {fmt === 'all' ? 'All' : fmt}
                </button>
              );
            })}
          </div>

          {sync?.source === 'cricapi' &&
            sync?.quotaInfo &&
            sync.quotaInfo.hitsToday !== null &&
            sync.quotaInfo.hitsLimit !== null && (
              <span className="text-[11px] text-[#6B7280] tabular-nums">
                CricAPI hits today: {sync.quotaInfo.hitsToday}/{sync.quotaInfo.hitsLimit}
              </span>
            )}
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" aria-label="Loading real matches">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-44 rounded-2xl bg-[#111827] border border-[#1F2937] animate-pulse p-5 space-y-3"
            >
              <div className="h-3 w-28 bg-[#1F2937] rounded" />
              <div className="h-5 w-3/4 bg-[#1F2937] rounded" />
              <div className="h-4 w-1/2 bg-[#1F2937] rounded" />
              <div className="h-3 w-2/3 bg-[#1F2937] rounded mt-4" />
            </div>
          ))}
        </div>
      ) : error && !data ? (
        <div role="alert" className="rounded-2xl bg-[#111827] border border-[#7F1D1D] p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[#FCA5A5]">{error}</p>
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            className="min-h-[44px] px-5 rounded-xl bg-[#10B981] text-[#052E1E] text-sm font-bold cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : filteredMatches.length > 0 ? (
        (() => {
          const renderMatchCard = (m: RealMatchRecord) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMatchId(m.id)}
              className="text-left rounded-2xl bg-[#111827] hover:bg-[#162032] border border-[#1F2937] hover:border-[#2E425D] p-4 sm:p-5 flex flex-col justify-between gap-3 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
            >
              <div className="space-y-2.5">
                {/* Unboxed metadata header */}
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    {m.phase === 'live' ? (
                      <span className="inline-flex items-center gap-1.5 text-[#10B981] uppercase tracking-wider shrink-0">
                        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                        Live
                      </span>
                    ) : m.phase === 'upcoming' ? (
                      <span className="inline-flex items-center gap-1 text-[#60A5FA] uppercase tracking-wider shrink-0">
                        <Calendar className="w-3 h-3" />
                        Upcoming
                      </span>
                    ) : (
                      <span className="text-[#9CA3AF] uppercase tracking-wider shrink-0">
                        Result
                      </span>
                    )}
                    <span className="text-[#4B5563]" aria-hidden="true">·</span>
                    <span className="text-[#9CA3AF] uppercase shrink-0">{m.matchType}</span>
                    {m.seriesName && (
                      <>
                        <span className="text-[#4B5563]" aria-hidden="true">·</span>
                        <span className="text-[#9CA3AF] truncate">{m.seriesName}</span>
                      </>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#6B7280] group-hover:text-[#10B981] shrink-0 transition-colors" />
                </div>

                {/* Team Crests + Match Title */}
                <div className="flex items-start gap-2.5">
                  {m.teams.length >= 2 && (
                    <div className="flex items-center -space-x-1.5 shrink-0 pt-0.5" aria-hidden="true">
                      {m.teams.slice(0, 2).map((team, idx) =>
                        team.img ? (
                          <img
                            key={`${m.id}-logo-${idx}`}
                            src={team.img}
                            alt=""
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                            className="w-6 h-6 rounded-full object-contain bg-[#090E16] border border-[#263244] p-0.5"
                          />
                        ) : (
                          <span
                            key={`${m.id}-mono-${idx}`}
                            className="w-6 h-6 rounded-full bg-[#162032] border border-[#263244] flex items-center justify-center text-[9px] font-bold text-[#9CA3AF]"
                          >
                            {(team.shortName ?? team.name.slice(0, 2)).slice(0, 2).toUpperCase()}
                          </span>
                        )
                      )}
                    </div>
                  )}
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-white leading-snug line-clamp-2">
                    {m.name}
                  </h2>
                </div>

                {/* Scores or Start Time */}
                {m.scores.length > 0 ? (
                  <div className="space-y-1.5 pt-0.5">
                    {m.scores.slice(0, 2).map((s, idx) => (
                      <div key={`${s.inning}-${idx}`} className="flex items-center justify-between gap-3 text-[13px]">
                        <span className="text-[#D1D5DB] truncate">
                          {formatRealInningLabel(s.inning, m, idx)}
                        </span>
                        <span className="font-semibold text-white tabular-nums shrink-0">
                          {formatRealScore(s)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] font-medium text-[#93C5FD] tabular-nums">
                    {formatFixtureStart(m.dateTimeGmt, m.matchDate)}
                  </p>
                )}

                {/* Status line */}
                <p
                  className={`text-[12.5px] font-medium leading-snug ${
                    m.phase === 'live'
                      ? 'text-[#34D399]'
                      : m.phase === 'completed'
                        ? 'text-[#FCD34D]'
                        : 'text-[#D1D5DB]'
                  }`}
                >
                  {m.statusText}
                </p>

                {/* Concise AI / Search commentary preview */}
                {m.summaryCommentary && (
                  <p className="text-xs text-[#9CA3AF] line-clamp-2 leading-relaxed">
                    {m.summaryCommentary}
                  </p>
                )}
              </div>

              {/* Footer venue & source attribution */}
              <div className="pt-2.5 border-t border-[#1F2937] flex items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-[#6B7280]" />
                  <span className="truncate">{m.venue ?? 'Venue TBC'}</span>
                </span>
                <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-medium text-[#9CA3AF]">
                  {m.source === 'sportscore'
                    ? 'SportScore'
                    : m.source === 'cricapi'
                      ? 'CricAPI'
                      : 'Web'}
                  {m.citations.length > 0 && <ExternalLink className="w-3 h-3" />}
                </span>
              </div>
            </button>
          );

          if (phaseTab === 'upcoming') {
            return (
              <div className="space-y-6" data-testid="upcoming-date-groups">
                {upcomingDateGroups.map((group) => (
                  <section key={group.key} className="space-y-3" data-date-group={group.key}>
                    <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#1F2937]">
                      <h2 className="text-xs font-semibold tracking-wide text-[#E5E7EB]">
                        {group.label}
                        <span className="text-[#4B5563] mx-2" aria-hidden="true">·</span>
                        <span className="text-[#9CA3AF] font-medium tabular-nums">
                          {group.matches.length} {group.matches.length === 1 ? 'match' : 'matches'}
                        </span>
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {group.matches.map(renderMatchCard)}
                    </div>
                  </section>
                ))}
              </div>
            );
          }

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredMatches.map(renderMatchCard)}
            </div>
          );
        })()
      ) : (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-[#263244] p-8 sm:p-10 text-center space-y-3">
          <p className="font-display text-2xl font-bold text-white">
            {counts.all === 0
              ? 'No real-world matches available right now'
              : phaseTab === 'live'
                ? 'No live real matches right now'
                : 'No matches match your filter'}
          </p>
          <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-lg mx-auto leading-relaxed">
            {counts.all === 0
              ? data?.message ??
                'Krikbuzz Live never fabricates real scores. Retry refreshing, configure CRICKET_API_KEY, or explore the live Demo Arena simulator.'
              : phaseTab === 'live' && counts.upcoming > 0
                ? `There are ${counts.upcoming} upcoming fixtures scheduled next — switch tabs to browse kick-off times and venues.`
                : 'Try clearing the search query or switching to All formats.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {phaseTab === 'live' && counts.upcoming > 0 && (
              <button
                type="button"
                onClick={() => onPhaseTabChange('upcoming')}
                className="min-h-[44px] px-4 rounded-xl bg-[#10B981] text-[#052E1E] text-sm font-bold cursor-pointer"
              >
                View Upcoming ({counts.upcoming})
              </button>
            )}
            {counts.all > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFormatFilter('all');
                  setSearchQuery('');
                  onPhaseTabChange('all');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#162032] border border-[#263244] text-white text-sm font-semibold cursor-pointer"
              >
                Show All Real Matches
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDemoArena}
              className="min-h-[44px] px-4 rounded-xl bg-[#162032] border border-[#263244] text-[#10B981] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Radio className="w-4 h-4" />
              Open Demo Arena
            </button>
          </div>
        </div>
      )}

      <footer className="text-[11px] text-[#6B7280] text-center pb-1">
        Live scores pushed via Socket.IO every 20s while matches are live
        {' · '}
        <a
          href="https://sportscore.com/developers/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#9CA3AF] hover:text-[#10B981] underline underline-offset-2 transition-colors"
        >
          Powered by SportScore
        </a>
        {' · '}
        CricAPI fallback enabled
      </footer>

      <RealMatchDetailDrawer match={selectedMatch} onClose={() => setSelectedMatchId(null)} />
    </div>
  );
};
