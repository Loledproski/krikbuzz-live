import React, { useEffect, useState } from 'react';
import { Globe, MapPin, RefreshCw } from 'lucide-react';
import { api, type RealMatchesApiResponse } from '../lib/api';
import { formatRealScore } from '../shared/realMatchParser';

interface RealMatchesSectionProps {
  compact?: boolean;
}

export const RealMatchesSection: React.FC<RealMatchesSectionProps> = ({ compact = false }) => {
  const [data, setData] = useState<RealMatchesApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRealMatches();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check real matches feed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <section
      aria-label="Real cricket matches feed"
      className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3.5 bg-[#0D1420] border-b border-[#1F2937] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Globe className="w-4 h-4 text-[#10B981] shrink-0" />
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold tracking-tight text-white leading-none">
              Real Matches
            </h2>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 truncate">
              {data?.sync.source === 'cricapi'
                ? 'CricAPI feed · Separate from demo'
                : data?.sync.source === 'web_search'
                  ? 'Grounded web search · Separate from demo'
                  : 'Real-world feed · Separate from demo'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-xs font-semibold text-[#D1D5DB] disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className={compact ? 'p-4' : 'p-5 sm:p-6'}>
        {loading && !data ? (
          <p className="text-xs text-[#9CA3AF]">Loading cached real-world matches...</p>
        ) : error ? (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {error}
          </p>
        ) : data && data.matches.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.matches.slice(0, compact ? 4 : 18).map((m) => (
              <article
                key={m.id}
                className="rounded-xl bg-[#090E16] border border-[#263244] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                  <span className="font-semibold uppercase tracking-wide text-[#10B981]">
                    {m.matchType.toUpperCase()} · {m.phase.toUpperCase()}
                  </span>
                  <span>{m.matchDate ?? ''}</span>
                </div>
                <h3 className="text-sm font-bold text-white">{m.name}</h3>
                {m.scores.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {m.scores.map((s, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs">
                        <span className="text-[#D1D5DB] truncate pr-2">{s.inning}</span>
                        <span className="font-mono font-bold text-white tabular-nums shrink-0">
                          {formatRealScore(s)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-[#10B981] font-medium">{m.statusText}</p>
                {m.venue && (
                  <p className="text-[11px] text-[#6B7280] flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{m.venue}</span>
                  </p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-[#090E16] border border-dashed border-[#263244] p-4 sm:p-5 space-y-1">
            <p className="text-sm font-semibold text-white">No real matches cached yet</p>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {data?.message ||
                'Simulated scores are never presented as real matches.'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
