import React, { useMemo, useState } from 'react';
import { computeMatchAnalytics } from '../shared/cricketEngine';
import type { BallEvent, InningsNumber, MatchAnalytics, MatchInfo } from '../shared/types';

interface StatsChartsPanelProps {
  match: MatchInfo;
  balls: BallEvent[];
  onSelectPlayer?: (playerName: string) => void;
}

export const StatsChartsPanel: React.FC<StatsChartsPanelProps> = ({
  match,
  balls,
  onSelectPlayer,
}) => {
  const analytics: MatchAnalytics = useMemo(
    () => computeMatchAnalytics(match, balls),
    [match, balls]
  );

  const [selectedInnings, setSelectedInnings] = useState<InningsNumber>(
    analytics.manhattanByInnings[analytics.manhattanByInnings.length - 1]?.innings ?? 1
  );
  const [hoveredOver, setHoveredOver] = useState<number | null>(null);
  const [hoveredWormOver, setHoveredWormOver] = useState<number | null>(null);

  const activeManhattan =
    analytics.manhattanByInnings.find((m) => m.innings === selectedInnings) ??
    analytics.manhattanByInnings[analytics.manhattanByInnings.length - 1];
  const activePhases =
    analytics.phasesByInnings.find((p) => p.innings === (activeManhattan?.innings ?? 1)) ??
    analytics.phasesByInnings[0];
  const activePartnerships =
    analytics.partnershipsByInnings.find((p) => p.innings === (activeManhattan?.innings ?? 1)) ??
    analytics.partnershipsByInnings[0];

  if (match.status === 'upcoming' || balls.length === 0) {
    return (
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-8 sm:p-10 text-center space-y-2">
        <h2 className="font-display text-2xl font-bold text-white">Stats &amp; Charts</h2>
        <p className="text-sm text-[#9CA3AF]">
          Run rate worm, Manhattan over chart, phase breakdowns, partnerships, and team comparison will populate once the first ball is bowled.
        </p>
      </div>
    );
  }

  const manBars = activeManhattan?.bars ?? [];
  const maxBarRuns = Math.max(12, ...manBars.map((b) => b.runs));
  const manW = 680;
  const manH = 220;
  const manPad = { top: 24, right: 16, bottom: 28, left: 36 };
  const manPlotW = manW - manPad.left - manPad.right;
  const manPlotH = manH - manPad.top - manPad.bottom;
  const barStep = manBars.length > 0 ? manPlotW / manBars.length : manPlotW;
  const barWidth = Math.max(4, Math.min(28, barStep * 0.68));
  const hoveredManBar = hoveredOver !== null ? manBars.find((b) => b.over === hoveredOver) : null;

  const wormSeries = analytics.wormSeries;
  const maxWormOver = Math.max(5, ...wormSeries.flatMap((s) => s.points.map((p) => p.over)));
  const maxWormRuns = Math.max(20, ...wormSeries.flatMap((s) => s.points.map((p) => p.runs)));
  const wormW = 680;
  const wormH = 230;
  const wormPad = { top: 20, right: 20, bottom: 28, left: 42 };
  const wormPlotW = wormW - wormPad.left - wormPad.right;
  const wormPlotH = wormH - wormPad.top - wormPad.bottom;
  const xForOver = (ov: number) => wormPad.left + (ov / maxWormOver) * wormPlotW;
  const yForRuns = (r: number) => wormPad.top + wormPlotH - (r / maxWormRuns) * wormPlotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxWormRuns * t));
  const xTickStep = maxWormOver <= 10 ? 1 : maxWormOver <= 25 ? 5 : maxWormOver <= 55 ? 10 : 15;
  const xTicks: number[] = [];
  for (let ov = 0; ov <= maxWormOver; ov += xTickStep) xTicks.push(ov);
  if (xTicks[xTicks.length - 1] !== maxWormOver) xTicks.push(maxWormOver);

  const [compA, compB] = analytics.comparison;
  const compRows = [
    { label: 'Total Runs', a: compA.runs, b: compB.runs },
    { label: 'Run Rate', a: compA.runRate, b: compB.runRate, fmt: (v: number) => v.toFixed(2) },
    { label: 'Fours (4s)', a: compA.fours, b: compB.fours },
    { label: 'Sixes (6s)', a: compA.sixes, b: compB.sixes },
    { label: 'Dot Balls', a: compA.dotBalls, b: compB.dotBalls },
    { label: 'Extras', a: compA.extras, b: compB.extras },
    { label: 'Highest Stand', a: compA.highestPartnership, b: compB.highestPartnership },
  ];

  const manBarColor =
    activeManhattan && activeManhattan.innings % 2 === 1
      ? '#10B981'
      : '#3B82F6';

  return (
    <div className="space-y-5">
      {/* Innings Selector Header */}
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-white">
            Match Analytics &amp; Charts
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            Run rate worm, over-by-over Manhattan, phase splits, partnerships, and head-to-head team comparison
          </p>
        </div>

        {analytics.manhattanByInnings.length > 1 && (
          <div className="inline-flex items-center gap-1 p-1 bg-[#090E16] border border-[#1F2937] rounded-lg overflow-x-auto max-w-full">
            {analytics.manhattanByInnings.map((item) => {
              const active = (activeManhattan?.innings ?? 1) === item.innings;
              return (
                <button
                  key={item.innings}
                  type="button"
                  onClick={() => {
                    setSelectedInnings(item.innings);
                    setHoveredOver(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-[#10B981] text-[#052E1E]' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Inn {item.innings} · {item.teamCode}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Run Rate Worm + Manhattan Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xl font-bold text-white">Run Rate Worm</h3>
              <p className="text-xs text-[#9CA3AF]">Cumulative runs by over across innings (dots mark wickets)</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              {wormSeries.map((s) => (
                <span key={s.innings} className="inline-flex items-center gap-1.5 text-[#E5E7EB]">
                  <span aria-hidden="true" className="w-3 h-0.5 rounded" style={{ backgroundColor: s.innings % 2 === 1 ? '#10B981' : '#60A5FA' }} />
                  Inn {s.innings} {s.teamCode}
                </span>
              ))}
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${wormW} ${wormH}`}
              role="img"
              aria-label="Run rate worm chart showing cumulative runs by over"
              className="w-full h-auto max-h-[260px] min-w-[300px]"
            >
              {yTicks.map((tick) => {
                const y = yForRuns(tick);
                return (
                  <g key={tick}>
                    <line x1={wormPad.left} x2={wormW - wormPad.right} y1={y} y2={y} stroke="#1F2937" strokeWidth={1} />
                    <text x={wormPad.left - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#9CA3AF" fontFamily="Inter, system-ui, sans-serif">
                      {tick}
                    </text>
                  </g>
                );
              })}

              {xTicks.map((ov) => (
                <text
                  key={ov}
                  x={xForOver(ov)}
                  y={wormH - 8}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#9CA3AF"
                  fontFamily="Inter, system-ui, sans-serif"
                >
                  {ov}
                </text>
              ))}

              {wormSeries.map((s) => {
                const strokeColor = s.innings % 2 === 1 ? '#10B981' : '#60A5FA';
                const d = s.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xForOver(p.over).toFixed(1)} ${yForRuns(p.runs).toFixed(1)}`)
                  .join(' ');
                return (
                  <g key={s.innings}>
                    <path
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={s.innings > 2 ? '5 4' : undefined}
                    />
                    {s.points.map((p, idx) => {
                      const prevWk = idx > 0 ? s.points[idx - 1].wickets : 0;
                      const fellWicket = p.wickets > prevWk;
                      return (
                        <g key={`${s.innings}-${p.over}`}>
                          {fellWicket && (
                            <circle
                              cx={xForOver(p.over)}
                              cy={yForRuns(p.runs)}
                              r={4.2}
                              fill="#EF4444"
                              stroke="#111827"
                              strokeWidth={1.5}
                            />
                          )}
                          <circle
                            cx={xForOver(p.over)}
                            cy={yForRuns(p.runs)}
                            r={8}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredWormOver(p.over)}
                            onMouseLeave={() => setHoveredWormOver(null)}
                            onClick={() => setHoveredWormOver(p.over)}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {hoveredWormOver !== null && (
                <line
                  x1={xForOver(hoveredWormOver)}
                  x2={xForOver(hoveredWormOver)}
                  y1={wormPad.top}
                  y2={wormPad.top + wormPlotH}
                  stroke="#6B7280"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}
            </svg>
          </div>

          <div className="min-h-[20px] text-xs font-mono text-[#9CA3AF] tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1">
            {hoveredWormOver !== null ? (
              <>
                <span className="font-semibold text-white">Over {hoveredWormOver}:</span>
                {wormSeries.map((s) => {
                  const pt = s.points.find((p) => p.over === hoveredWormOver);
                  if (!pt) return null;
                  return (
                    <span key={s.innings} className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.innings % 2 === 1 ? '#10B981' : '#60A5FA' }} />
                      Inn {s.innings} {s.teamCode}: {pt.runs}/{pt.wickets} (RR {pt.runRate.toFixed(2)})
                    </span>
                  );
                })}
              </>
            ) : (
              <span className="font-sans text-[#6B7280]">Hover or tap any point on the curve to compare innings at that over.</span>
            )}
          </div>
        </section>

        {/* Manhattan Over-by-Over Chart */}
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xl font-bold text-white">
                Manhattan · Inn {activeManhattan?.innings} ({activeManhattan?.teamCode})
              </h3>
              <p className="text-xs text-[#9CA3AF]">Runs scored per over (red dots indicate wickets fallen)</p>
            </div>
            {hoveredManBar && (
              <div className="text-xs font-mono font-semibold text-white bg-[#162032] border border-[#263244] px-3 py-1.5 rounded-lg tabular-nums">
                Ov {hoveredManBar.over}: {hoveredManBar.runs}r · {hoveredManBar.wickets}w
              </div>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${manW} ${manH}`}
              role="img"
              aria-label="Manhattan bar chart showing runs scored in each over"
              className="w-full h-auto max-h-[260px] min-w-[300px]"
            >
              {[0, 0.5, 1].map((t) => {
                const val = Math.round(maxBarRuns * t);
                const y = manPad.top + manPlotH - (val / maxBarRuns) * manPlotH;
                return (
                  <g key={t}>
                    <line x1={manPad.left} x2={manW - manPad.right} y1={y} y2={y} stroke="#1F2937" strokeWidth={1} />
                    <text x={manPad.left - 6} y={y + 4} textAnchor="end" fontSize={10} fill="#9CA3AF" fontFamily="Inter, system-ui, sans-serif">
                      {val}
                    </text>
                  </g>
                );
              })}

              {manBars.map((bar, idx) => {
                const cx = manPad.left + idx * barStep + barStep / 2;
                const barH = Math.max(2, (bar.runs / maxBarRuns) * manPlotH);
                const y = manPad.top + manPlotH - barH;
                const active = hoveredOver === bar.over;
                return (
                  <g
                    key={bar.over}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredOver(bar.over)}
                    onMouseLeave={() => setHoveredOver(null)}
                    onClick={() => setHoveredOver(bar.over)}
                  >
                    <rect
                      x={cx - barWidth / 2}
                      y={y}
                      width={barWidth}
                      height={barH}
                      rx={3}
                      fill={active ? '#F59E0B' : manBarColor}
                      opacity={active ? 1 : 0.9}
                    />
                    {bar.wickets > 0 &&
                      Array.from({ length: Math.min(3, bar.wickets) }).map((_, wkIdx) => (
                        <circle
                          key={wkIdx}
                          cx={cx}
                          cy={Math.max(8, y - 6 - wkIdx * 8)}
                          r={3.2}
                          fill="#EF4444"
                        />
                      ))}
                    {(manBars.length <= 24 || bar.over % 2 === 1) && (
                      <text
                        x={cx}
                        y={manH - 8}
                        textAnchor="middle"
                        fontSize={9}
                        fill="#9CA3AF"
                        fontFamily="Inter, system-ui, sans-serif"
                      >
                        {bar.over}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </section>
      </div>

      {/* Phase Breakdown */}
      {activePhases && (
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-3">
          <div>
            <h3 className="font-display text-xl font-bold text-white">
              Phase Breakdown · Inn {activePhases.innings} ({activePhases.teamCode})
            </h3>
            <p className="text-xs text-[#9CA3AF]">Scoring rate, dot-ball pressure, and boundary share by phase</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {activePhases.phases.map((ph) => (
              <div key={ph.phaseName} className="rounded-xl border border-[#263244] bg-[#0D1420] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">{ph.phaseName}</span>
                  <span className="font-mono text-[11px] text-[#9CA3AF]">Ov {ph.oversRange}</span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-3xl font-bold text-white tabular-nums">
                    {ph.runs}/{ph.wickets}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#10B981] tabular-nums">
                    RR {ph.runRate.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] font-mono tabular-nums pt-1 border-t border-[#1F2937]">
                  <span>Dots {ph.dotPct.toFixed(0)}%</span>
                  <span>Bndry {ph.boundaryPct.toFixed(0)}%</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Partnership Breakdown */}
      {activePartnerships && (
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-3">
          <div>
            <h3 className="font-display text-xl font-bold text-white">
              Partnerships · Inn {activePartnerships.innings} ({activePartnerships.teamCode})
            </h3>
            <p className="text-xs text-[#9CA3AF]">Wicket-by-wicket stands showing individual batter contributions</p>
          </div>

          <div className="space-y-3">
            {activePartnerships.partnerships.map((p) => {
              const total = Math.max(1, p.batterARuns + p.batterBRuns);
              const pctA = Math.round((p.batterARuns / total) * 100);
              const pctB = 100 - pctA;
              return (
                <div key={`${p.innings}-${p.wicketNumber}`} className="rounded-xl border border-[#1F2937] bg-[#0D1420] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#9CA3AF]">
                      {p.wicketNumber}w stand {p.active ? '· Active' : ''}
                    </span>
                    <span className="font-mono font-bold text-white tabular-nums">
                      {p.totalRuns} ({p.totalBalls}b)
                      {p.extras > 0 ? <span className="font-normal text-[#9CA3AF]"> · {p.extras} ext</span> : null}
                    </span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                    <div className="min-w-0 text-left">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer?.(p.batterA)}
                        className="text-xs font-semibold text-white hover:text-[#10B981] truncate cursor-pointer"
                      >
                        {p.batterA}
                      </button>
                      <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                        {p.batterARuns} ({p.batterABalls})
                      </p>
                    </div>

                    <div className="w-28 sm:w-44 h-2.5 rounded-full overflow-hidden bg-[#1F2937] flex">
                      <div className="h-full bg-[#10B981]" style={{ width: `${pctA}%` }} />
                      <div className="h-full bg-[#F59E0B]" style={{ width: `${pctB}%` }} />
                    </div>

                    <div className="min-w-0 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer?.(p.batterB)}
                        className="text-xs font-semibold text-white hover:text-[#10B981] truncate cursor-pointer"
                      >
                        {p.batterB}
                      </button>
                      <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                        {p.batterBRuns} ({p.batterBBalls})
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Head-to-Head Match Team Comparison */}
      <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
            <span className="font-display text-lg font-bold text-white">{compA.teamName}</span>
          </div>
          <span className="text-xs font-semibold text-[#9CA3AF]">Match Comparison</span>
          <div className="flex items-center gap-2">
            <span className="font-display text-lg font-bold text-white">{compB.teamName}</span>
            <span className="w-2.5 h-2.5 rounded-full bg-[#60A5FA]" />
          </div>
        </div>

        <div className="space-y-3">
          {compRows.map((row) => {
            const sum = row.a + row.b;
            const pctA = sum > 0 ? Math.round((row.a / sum) * 100) : 50;
            const pctB = 100 - pctA;
            const fmt = row.fmt ?? ((v: number) => String(v));
            return (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="font-bold text-white">{fmt(row.a)}</span>
                  <span className="font-sans font-medium text-[#9CA3AF]">{row.label}</span>
                  <span className="font-bold text-white">{fmt(row.b)}</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden bg-[#1F2937] flex">
                  <div className="h-full transition-all duration-300 bg-[#10B981]" style={{ width: `${pctA}%` }} />
                  <div className="h-full transition-all duration-300 bg-[#60A5FA]" style={{ width: `${pctB}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
