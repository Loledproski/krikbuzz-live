import React, { useMemo } from 'react';
import type { BallEvent, InningsSummaryAI } from '../shared/types';
import { COMMENTARY_STYLE_OPTIONS, formatBallCommentaryByStyle } from '../shared/commentaryStyles';
import { useCommentaryStyle } from '../hooks/useCommentaryStyle';

interface LiveFeedPanelProps {
  balls: BallEvent[];
  inningsSummaries: InningsSummaryAI[];
  loading: boolean;
  onAskShortcut: () => void;
}

function getOutcomeClass(ball: BallEvent): string {
  if (ball.isWicket) return 'bg-[#EF4444] text-white';
  if (ball.runsBatter === 6) return 'bg-[#F59E0B] text-[#111827]';
  if (ball.runsBatter === 4) return 'bg-[#10B981] text-[#052E1E]';
  if (!ball.isLegal) return 'bg-[#162032] text-[#FCD34D] border border-[#263244]';
  return 'bg-[#1F2937] text-[#E5E7EB]';
}

export const LiveFeedPanel: React.FC<LiveFeedPanelProps> = ({
  balls,
  inningsSummaries,
  loading,
  onAskShortcut,
}) => {
  const [commentaryStyle, setCommentaryStyle] = useCommentaryStyle();
  const reversed = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq), [balls]);

  if (loading) {
    return (
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 space-y-4">
        <div className="h-5 w-40 bg-[#1F2937] rounded animate-pulse" />
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex gap-3 py-3 border-t border-[#1F2937]">
            <div className="w-10 h-10 rounded-lg bg-[#1F2937] animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-3/4 bg-[#1F2937] rounded animate-pulse" />
              <div className="h-3 w-1/2 bg-[#162032] rounded animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1F2937] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold tracking-tight text-white">
            Ball-by-ball commentary
          </h2>
          <p className="text-xs text-[#9CA3AF] tabular-nums">
            {balls.length} deliveries recorded · {commentaryStyle === 'enthusiastic' ? 'Enthusiastic call' : 'Professional call'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div
            role="group"
            aria-label="Commentary style"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#090E16] border border-[#1F2937]"
          >
            {COMMENTARY_STYLE_OPTIONS.map((opt) => {
              const active = commentaryStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCommentaryStyle(opt.id)}
                  className={`min-h-[34px] px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#10B981] text-[#052E1E]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onAskShortcut}
            className="hidden sm:inline-flex min-h-[36px] items-center px-3.5 py-1.5 text-xs font-semibold text-[#10B981] bg-[#064E3B]/40 hover:bg-[#064E3B]/70 border border-[#10B981]/30 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ask Match
          </button>
        </div>
      </div>

      {inningsSummaries.length > 0 && (
        <div className="px-5 py-4 bg-[#0D1420] border-b border-[#1F2937] space-y-2">
          {inningsSummaries.slice(-1).map((sum) => (
            <div key={sum.innings}>
              <p className="text-xs font-semibold text-[#10B981]">
                Innings {sum.innings} Summary · {sum.teamName} {sum.scoreLine}
              </p>
              <p className="text-sm text-[#E5E7EB] mt-1">{sum.summary}</p>
              <ul className="mt-2 space-y-1 text-xs text-[#9CA3AF] list-disc pl-4">
                {sum.highlights.map((hl, idx) => (
                  <li key={idx}>{hl}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {reversed.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-base font-semibold text-white">Waiting for the opening delivery</p>
          <p className="text-sm text-[#9CA3AF] mt-1">
            The live demo feed bowls a delivery every few seconds. Scores and commentary will appear here automatically.
          </p>
        </div>
      ) : (
        <ul data-testid="ball-feed-list" className="divide-y divide-[#1F2937] max-h-[620px] overflow-y-auto scroll-subtle">
          {reversed.slice(0, 60).map((ball, idx) => {
            const nextBallOlder = reversed[idx + 1];
            const showOverDivider =
              ball.isLegal &&
              ball.ballInOver === 6 &&
              nextBallOlder !== undefined &&
              nextBallOlder.innings === ball.innings;

            return (
              <li
                key={ball.id}
                className={`px-5 py-3.5 transition-colors hover:bg-[#162032] ${idx === 0 ? 'animate-ball-arrive' : ''}`}
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex flex-col items-center shrink-0 w-11">
                    <span className="font-mono text-xs font-medium text-[#9CA3AF] tabular-nums">
                      {ball.overNotation}
                    </span>
                    <span
                      className={`mt-1 w-9 h-8 rounded-lg inline-flex items-center justify-center font-mono text-xs font-bold tabular-nums ${getOutcomeClass(ball)}`}
                    >
                      {ball.eventLabel}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-white">
                        {ball.bowler} to {ball.batter}
                      </p>
                      <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                        {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} · Inn {ball.innings}
                      </span>
                    </div>

                    <p className="mt-1 text-sm leading-relaxed text-[#D1D5DB]">
                      {formatBallCommentaryByStyle(ball, commentaryStyle)}
                    </p>

                    {ball.commentaryStatus === 'pending' && (
                      <p className="mt-1 text-[11px] text-[#6B7280]">
                        Generating commentary line...
                      </p>
                    )}
                  </div>
                </div>

                {showOverDivider && (
                  <div className="mt-3 pt-2 border-t border-dashed border-[#263244] flex items-center justify-between text-xs font-mono text-[#9CA3AF] tabular-nums">
                    <span>End of over {ball.over}</span>
                    <span>
                      {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} · CRR {ball.scoreAfter.runRate.toFixed(2)}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
