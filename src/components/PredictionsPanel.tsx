import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PREDICTION_BUCKETS } from '../shared/cricketEngine';
import { filterLeaderboardForBots, isBotLeaderboardEntry } from '../shared/demoBots';
import type {
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
} from '../shared/types';
import { api, ApiError } from '../lib/api';

interface PredictionsPanelProps {
  matchId: string;
  scorecard: MatchScorecard;
  leaderboard: LeaderboardEntry[];
  user: PublicUser | null;
  onOpenAuth: () => void;
  compact?: boolean;
  showBotToggle?: boolean;
  hideBots?: boolean;
  onToggleHideBots?: () => void;
}

export const PredictionsPanel: React.FC<PredictionsPanelProps> = ({
  matchId,
  scorecard,
  leaderboard,
  user,
  onOpenAuth,
  compact = false,
  showBotToggle = false,
  hideBots = false,
  onToggleHideBots,
}) => {
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const nextInnings = scorecard.nextPredictableInnings;
  const nextOver = scorecard.nextPredictableOver;

  const visibleLeaderboard = useMemo(
    () => filterLeaderboardForBots(leaderboard, Boolean(showBotToggle && hideBots)),
    [leaderboard, showBotToggle, hideBots]
  );

  const loadMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getPredictions(matchId);
      setMyPredictions(res.predictions);
    } catch {
      // Ignore transient refresh failure
    }
  }, [matchId, user]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions, scorecard.lastSeq]);

  const existingForNext = myPredictions.find(
    (p) => p.innings === nextInnings && p.over === nextOver
  );

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.submitPrediction(matchId, {
        innings: nextInnings,
        over: nextOver,
        bucket,
      });
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setFeedback({
        type: 'success',
        text: `Locked in '${bucket}' for Inn ${nextInnings}, Over ${nextOver}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not save prediction.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={`bg-[#111827] rounded-2xl border border-[#1F2937] ${compact ? 'p-4' : 'p-5'}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className={compact ? 'text-base font-bold text-white' : 'font-display text-xl font-bold text-white tracking-tight'}>
              Predict Over {nextOver}
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5 tabular-nums">
              Innings {nextInnings} · 10 pts exact · 3 pts adjacent · locks on first ball
            </p>
          </div>
          {scorecard.status === 'completed' && (
            <span className="text-xs font-semibold text-[#9CA3AF]">Match ended</span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 mt-4">
          {PREDICTION_BUCKETS.map((bucket) => {
            const isSelected = existingForNext?.bucket === bucket;
            const disabled = submitting || Boolean(existingForNext) || scorecard.status === 'completed';
            return (
              <button
                key={bucket}
                type="button"
                disabled={disabled}
                onClick={() => void handlePredict(bucket)}
                className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-center transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  isSelected
                    ? 'bg-[#10B981] border-[#10B981] text-[#052E1E]'
                    : disabled
                      ? 'bg-[#090E16] border-[#1F2937] text-[#6B7280]'
                      : 'bg-[#090E16] border-[#263244] text-white hover:border-[#10B981] hover:bg-[#064E3B]/40'
                }`}
              >
                <span className="block font-mono text-sm font-bold tabular-nums">{bucket}</span>
                <span className="block text-[11px] opacity-80">runs</span>
              </button>
            );
          })}
        </div>

        {!user && (
          <p className="mt-3 text-xs text-[#9CA3AF]">
            <button
              type="button"
              onClick={onOpenAuth}
              className="font-semibold text-[#10B981] underline underline-offset-2 cursor-pointer"
            >
              Sign in
            </button>{' '}
            to lock in predictions and climb the live leaderboard.
          </p>
        )}

        {existingForNext && (
          <p className="mt-3 text-xs font-medium text-[#10B981]">
            Your pick for Over {nextOver}: <span className="font-mono font-semibold">{existingForNext.bucket}</span> runs (waiting for over to finish)
          </p>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-3 text-xs font-medium ${
              feedback.type === 'error' ? 'text-[#FCA5A5]' : 'text-[#10B981]'
            }`}
          >
            {feedback.text}
          </p>
        )}

        {!compact && myPredictions.length > 0 && (
          <div className="mt-5 pt-4 border-t border-[#1F2937]">
            <h3 className="text-xs font-semibold text-[#9CA3AF] mb-2">Your picks</h3>
            <ul className="divide-y divide-[#1F2937] text-xs">
              {myPredictions.slice(0, 8).map((pred) => (
                <li key={pred.id} className="py-2 flex items-center justify-between gap-2 tabular-nums">
                  <span className="text-[#E5E7EB] font-medium">
                    Inn {pred.innings} · Over {pred.over} · Pick <span className="font-mono">{pred.bucket}</span>
                  </span>
                  {pred.status === 'scored' ? (
                    <span
                      className={`font-mono font-semibold ${
                        pred.pointsAwarded === 10
                          ? 'text-[#10B981]'
                          : pred.pointsAwarded === 3
                            ? 'text-[#FCD34D]'
                            : 'text-[#9CA3AF]'
                      }`}
                    >
                      {pred.actualRuns} runs (+{pred.pointsAwarded})
                    </span>
                  ) : (
                    <span className="text-[#9CA3AF]">Pending</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Live Leaderboard */}
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2937] flex items-center justify-between gap-2 bg-[#0D1420]">
          <h3 className={compact ? 'text-sm font-bold text-white truncate' : 'text-base font-bold text-white truncate'}>
            Prediction leaderboard
          </h3>
          <div className="flex items-center gap-2 shrink-0">
            {showBotToggle && onToggleHideBots && (
              <button
                type="button"
                onClick={onToggleHideBots}
                aria-pressed={hideBots}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-[#263244] bg-[#090E16] text-[#D1D5DB] hover:text-white hover:border-[#10B981]/60 whitespace-nowrap cursor-pointer transition-colors"
              >
                {hideBots ? 'Show bots' : 'Hide bots'}
              </button>
            )}
            <span className="text-xs text-[#9CA3AF] tabular-nums whitespace-nowrap">
              {visibleLeaderboard.length} fans
            </span>
          </div>
        </div>

        {visibleLeaderboard.length === 0 ? (
          <p className="px-5 py-6 text-xs text-[#9CA3AF] text-center">
            {showBotToggle && hideBots && leaderboard.length > 0
              ? 'Bots are hidden. Make the first pick above to take the lead.'
              : 'No predictions scored yet. Make the first pick above to take the lead.'}
          </p>
        ) : (
          <ul className="divide-y divide-[#1F2937] text-sm">
            {visibleLeaderboard.slice(0, compact ? 5 : 20).map((entry) => {
              const isBot = isBotLeaderboardEntry(entry);
              return (
                <li key={entry.userId} className="px-5 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#9CA3AF] w-5 tabular-nums">
                      {entry.rank}.
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-white text-sm inline-flex items-center gap-1.5 min-w-0 max-w-full">
                        <span className="truncate">{entry.name}</span>
                        {isBot && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[#162032] border border-[#263244] text-[#60A5FA] shrink-0">
                            Bot
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                        {entry.exactHits} exact · {entry.closeHits} close · {entry.totalPredictions} picks
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#10B981] tabular-nums shrink-0">
                    {entry.points} pts
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
