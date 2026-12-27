import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Database,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  StepForward,
  Users,
} from 'lucide-react';
import { api, ApiError, type AdminOverviewResponse } from '../lib/api';
import type { PublicUser } from '../shared/types';

interface AdminDashboardViewProps {
  user: PublicUser | null;
  onOpenAuth: () => void;
  onOpenMatch: (matchId: string) => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  user,
  onOpenAuth,
  onOpenMatch,
}) => {
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intervalSec, setIntervalSec] = useState(3);

  const load = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminOverview();
      setOverview(res);
      if (res.demo?.simulatorIntervalMs) {
        setIntervalSec(Math.max(1, Math.round(res.demo.simulatorIntervalMs / 1000)));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const runDemoAction = async (
    action: 'step' | 'start' | 'stop' | 'reset' | 'four' | 'six' | 'wicket' | 'wide' | 'noball',
    customIntervalMs?: number
  ) => {
    setBusyAction(action);
    setError(null);
    try {
      await api.simulate('demo', {
        action,
        ...(customIntervalMs ? { intervalMs: customIntervalMs } : {}),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Simulation command failed.');
    } finally {
      setBusyAction(null);
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-8 sm:p-10 text-center space-y-3">
        <div className="w-12 h-12 mx-auto rounded-xl bg-[#162032] border border-[#263244] flex items-center justify-center text-[#10B981]">
          <Shield className="w-6 h-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Admin Access Required</h1>
        <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
          Sign in with an administrator account to control the demo ball simulator, trigger match events, and inspect live server metrics.
        </p>
        {!user && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-2 px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E1E] text-sm font-bold cursor-pointer"
          >
            Sign In
          </button>
        )}
      </section>
    );
  }

  const demo = overview?.demo;
  const demoInn =
    demo && overview?.demoScorecard
      ? overview.demoScorecard.innings.find((i) => i.innings === overview.demoScorecard?.currentInnings) ??
        overview.demoScorecard.innings[0]
      : null;

  return (
    <div className="space-y-5">
      <div className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#10B981] flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            Admin Control Centre
          </p>
          <h1 className="font-display text-3xl font-bold text-white mt-1">
            Simulator &amp; Match Operations
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-1">
            Server-side controls enforced by admin role verification.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Stats
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-[#450A0A]/60 border border-[#7F1D1D] px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* High-Level KPIs */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#111827] rounded-xl border border-[#1F2937] p-4">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>Connected Clients</span>
              <Users className="w-4 h-4 text-[#10B981]" />
            </div>
            <p className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
              {overview.connectedTotal}
            </p>
            <p className="text-[11px] text-[#6B7280] mt-1">Socket.IO + /ws active</p>
          </div>

          <div className="bg-[#111827] rounded-xl border border-[#1F2937] p-4">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>Database Mode</span>
              <Database className="w-4 h-4 text-[#10B981]" />
            </div>
            <p className="font-mono text-lg font-bold text-white mt-2">
              {overview.storage.postgresConnected ? 'PostgreSQL' : 'In-Memory'}
            </p>
            <p className="text-[11px] text-[#6B7280] mt-1 tabular-nums">
              {overview.storage.totalBalls} balls stored
            </p>
          </div>

          <div className="bg-[#111827] rounded-xl border border-[#1F2937] p-4">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>Users &amp; Chat</span>
              <Activity className="w-4 h-4 text-[#10B981]" />
            </div>
            <p className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
              {overview.storage.totalUsers}
            </p>
            <p className="text-[11px] text-[#6B7280] mt-1 tabular-nums">
              {overview.storage.totalChatMessages} msgs · {overview.storage.totalPredictions} predictions
            </p>
          </div>

          <div className="bg-[#111827] rounded-xl border border-[#1F2937] p-4">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>Real API Feed</span>
              <Activity className="w-4 h-4 text-[#F59E0B]" />
            </div>
            <p className="font-mono text-lg font-bold text-white mt-2">
              {overview.realMatchesConfigured ? 'Configured' : 'Optional'}
            </p>
            <p className="text-[11px] text-[#6B7280] mt-1">
              {overview.realMatchesConfigured ? 'External feed active' : 'Demo mode active'}
            </p>
          </div>
        </div>
      )}

      {/* Demo Match Simulator Controls */}
      {demo && (
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    demo.simulatorRunning ? 'bg-[#10B981] animate-pulse' : 'bg-[#6B7280]'
                  }`}
                />
                <span className="text-xs font-semibold uppercase tracking-wider text-[#10B981]">
                  Demo Match (id: demo)
                </span>
              </div>
              <h2 className="font-display text-2xl font-bold text-white mt-1">{demo.title}</h2>
              {demoInn && (
                <p className="font-mono text-sm text-[#D1D5DB] tabular-nums mt-0.5">
                  Inn {demoInn.innings}: {demoInn.battingCode} {demoInn.runs}/{demoInn.wickets} ({demoInn.overs}) · Seq #{demo.lastSeq} · Loop #{demo.loopCount}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenMatch('demo')}
              className="px-4 py-2 rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-xs font-semibold text-white cursor-pointer"
            >
              Open Live Match
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1F2937]">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction(demo.simulatorRunning ? 'stop' : 'start', intervalSec * 1000)}
              className={`min-h-[38px] px-4 py-1.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50 ${
                demo.simulatorRunning
                  ? 'bg-[#1F2937] hover:bg-[#374151] text-white'
                  : 'bg-[#10B981] hover:bg-[#059669] text-[#052E1E]'
              }`}
            >
              {demo.simulatorRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {demo.simulatorRunning ? 'Stop Simulator' : 'Start Simulator'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('step')}
              className="min-h-[38px] px-3.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-white cursor-pointer disabled:opacity-50"
            >
              <StepForward className="w-3.5 h-3.5" />
              Next Ball
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('four')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-mono font-bold rounded-lg bg-[#064E3B]/70 hover:bg-[#065F46] border border-[#10B981]/40 text-[#6EE7B7] cursor-pointer disabled:opacity-50"
            >
              +4
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('six')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-mono font-bold rounded-lg bg-[#78350F]/60 hover:bg-[#92400E]/80 border border-[#F59E0B]/40 text-[#FCD34D] cursor-pointer disabled:opacity-50"
            >
              +6
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('wicket')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-mono font-bold rounded-lg bg-[#7F1D1D]/60 hover:bg-[#991B1B]/80 border border-[#EF4444]/40 text-[#FCA5A5] cursor-pointer disabled:opacity-50"
            >
              Wicket
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('wide')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-mono font-semibold rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-[#D1D5DB] cursor-pointer disabled:opacity-50"
            >
              Wide
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('noball')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-mono font-semibold rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-[#D1D5DB] cursor-pointer disabled:opacity-50"
            >
              No Ball
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runDemoAction('reset')}
              className="min-h-[38px] px-3 py-1.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] text-[#9CA3AF] hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <label htmlFor="sim-speed" className="text-xs font-semibold text-[#9CA3AF]">
              Ball interval:
            </label>
            <select
              id="sim-speed"
              value={intervalSec}
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                setIntervalSec(nextSec);
                if (demo.simulatorRunning) {
                  void runDemoAction('start', nextSec * 1000);
                }
              }}
              className="h-8 px-2.5 text-xs rounded-lg bg-[#090E16] border border-[#263244] text-white focus:outline-none focus:border-[#10B981]"
            >
              <option value={1}>1 second (fast)</option>
              <option value={2}>2 seconds</option>
              <option value={3}>3 seconds (standard)</option>
              <option value={5}>5 seconds</option>
            </select>
            <span className="text-[11px] text-[#6B7280]">
              Simulation runs continuously on the backend even with zero fans watching.
            </span>
          </div>
        </section>
      )}

      {/* All Matches Overview Table */}
      {overview && (
        <section className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#0D1420] border-b border-[#1F2937]">
            <h2 className="font-display text-lg font-bold text-white">Active &amp; Stored Matches</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#090E16] text-[#9CA3AF] uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Match</th>
                  <th className="px-4 py-2.5">Format</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Simulator</th>
                  <th className="px-4 py-2.5 text-right">Seq</th>
                  <th className="px-4 py-2.5 text-right">Fans</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2937]">
                {overview.matches.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => onOpenMatch(m.id)}
                    className="hover:bg-[#162032] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-white">
                      {m.title}
                      {m.id === 'demo' && (
                        <span className="ml-2 text-[10px] font-mono text-[#10B981]">[demo]</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#9CA3AF]">{m.format}</td>
                    <td className="px-4 py-3 capitalize text-[#D1D5DB]">{m.status.replace('_', ' ')}</td>
                    <td className="px-4 py-3">
                      <span className={m.simulatorRunning ? 'text-[#10B981] font-semibold' : 'text-[#6B7280]'}>
                        {m.simulatorRunning ? `${(m.simulatorIntervalMs / 1000).toFixed(0)}s live` : 'Idle'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#D1D5DB]">{m.lastSeq}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#D1D5DB]">{m.connectedFans}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
