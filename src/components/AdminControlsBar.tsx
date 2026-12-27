import React, { useState } from 'react';
import { Play, Pause, RotateCcw, StepForward } from 'lucide-react';
import type { MatchInfo } from '../shared/types';
import { api, ApiError } from '../lib/api';

interface AdminControlsBarProps {
  match: MatchInfo;
}

export const AdminControlsBar: React.FC<AdminControlsBarProps> = ({ match }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (
    action: 'step' | 'start' | 'stop' | 'reset' | 'four' | 'six' | 'wicket' | 'wide' | 'noball'
  ) => {
    setBusy(true);
    setError(null);
    try {
      await api.simulate(match.id, { action });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Simulation command failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-[#111827] rounded-xl border border-[#263244] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold text-[#10B981]">Admin controls</span>
        <span aria-hidden="true" className="text-[#4B5563]">·</span>
        <span className="text-[#9CA3AF]">
          Simulator {match.simulatorRunning ? 'running' : 'paused'}
        </span>
        {error && <span className="text-[#FCA5A5] font-medium">({error})</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction(match.simulatorRunning ? 'stop' : 'start')}
          className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-white cursor-pointer disabled:opacity-50"
        >
          {match.simulatorRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {match.simulatorRunning ? 'Pause' : 'Resume'}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('step')}
          className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E1E] cursor-pointer disabled:opacity-50"
        >
          <StepForward className="w-3.5 h-3.5" />
          Next ball
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('four')}
          className="min-h-[34px] px-2.5 py-1 text-xs font-mono font-bold rounded-lg border border-[#10B981]/40 bg-[#064E3B]/60 hover:bg-[#065F46] text-[#6EE7B7] cursor-pointer disabled:opacity-50"
        >
          +4
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('six')}
          className="min-h-[34px] px-2.5 py-1 text-xs font-mono font-bold rounded-lg border border-[#F59E0B]/40 bg-[#78350F]/60 hover:bg-[#92400E]/80 text-[#FCD34D] cursor-pointer disabled:opacity-50"
        >
          +6
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('wicket')}
          className="min-h-[34px] px-2.5 py-1 text-xs font-mono font-bold rounded-lg border border-[#EF4444]/40 bg-[#7F1D1D]/60 hover:bg-[#991B1B]/80 text-[#FCA5A5] cursor-pointer disabled:opacity-50"
        >
          Wicket
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('wide')}
          className="min-h-[34px] px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border border-[#263244] bg-[#162032] hover:bg-[#1F2C44] text-[#D1D5DB] cursor-pointer disabled:opacity-50"
        >
          Wide
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('noball')}
          className="min-h-[34px] px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border border-[#263244] bg-[#162032] hover:bg-[#1F2C44] text-[#D1D5DB] cursor-pointer disabled:opacity-50"
        >
          No ball
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction('reset')}
          className="min-h-[34px] px-2.5 py-1 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border border-[#263244] bg-[#162032] hover:bg-[#1F2C44] text-[#9CA3AF] hover:text-white cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>
    </div>
  );
};
