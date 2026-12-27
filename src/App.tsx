import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, WifiOff } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { AdminControlsBar } from './components/AdminControlsBar';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BottomNav } from './components/BottomNav';
import { ChatPanel } from './components/ChatPanel';
import { HubHomeView, type HubTab } from './components/HubHomeView';
import { LiveFeedPanel } from './components/LiveFeedPanel';
import { MatchHero } from './components/MatchHero';
import { MatchInfoPanel } from './components/MatchInfoPanel';
import { PlayerProfileModal } from './components/PlayerProfileModal';
import { PredictionsPanel } from './components/PredictionsPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RealMatchesHomeView, type RealPhaseTab } from './components/RealMatchesHomeView';
import { ScorecardPanel } from './components/ScorecardPanel';
import { StatsChartsPanel } from './components/StatsChartsPanel';
import { TopBar, type GlobalNavSection, type MatchTab } from './components/TopBar';
import { useMatchHub } from './hooks/useMatchHub';
import { useMatchSocket, type WicketAlert } from './hooks/useMatchSocket';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { api, getAuthToken, setAuthToken } from './lib/api';
import { auth, logOutFirebase } from './lib/firebase';
import { HIDE_DEMO_BOTS_STORAGE_KEY, isBotAllowedForMatch } from './shared/demoBots';
import type { PublicUser } from './shared/types';

type RouteView = 'hub' | 'match' | 'real' | 'admin';

const MATCH_TAB_ITEMS: Array<{ id: MatchTab; label: string }> = [
  { id: 'feed', label: 'Live Feed' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'stats', label: 'Stats & Charts' },
  { id: 'info', label: 'Info & Lineups' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask Match' },
];

function readInitialMatchId(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('match')?.trim();
    return id || null;
  } catch {
    return null;
  }
}

interface MatchCentreProps {
  matchId: string;
  activeTab: MatchTab;
  onSelectTab: (tab: MatchTab) => void;
  onBackToHub: () => void;
  user: PublicUser | null;
  onOpenAuth: () => void;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
  onToast: (toast: { kind: 'wicket' | 'score'; title: string; body: string }) => void;
}

function MatchCentre({
  matchId,
  activeTab,
  onSelectTab,
  onBackToHub,
  user,
  onOpenAuth,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  onToast,
}: MatchCentreProps) {
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [hideDemoBots, setHideDemoBots] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HIDE_DEMO_BOTS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const isOnline = useOnlineStatus();

  const toggleHideDemoBots = useCallback(() => {
    setHideDemoBots((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HIDE_DEMO_BOTS_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleWicket = useCallback(
    (alert: WicketAlert) => {
      onToast({ kind: 'wicket', title: alert.title, body: alert.body });
      if (
        wicketAlertsEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(alert.title, { body: alert.body, icon: '/pwa-192x192.png' });
        } catch {
          // Ignore environments blocking Notification constructor
        }
      }
    },
    [wicketAlertsEnabled, onToast]
  );

  const handleScoredOver = useCallback(
    (info: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: string }) => {
      onToast({
        kind: 'score',
        title: `Over ${info.over} scored`,
        body: `Inn ${info.innings} Over ${info.over} finished with ${info.actualRuns} runs (${info.actualBucket}). Leaderboard updated.`,
      });
    },
    [onToast]
  );

  const {
    match,
    scorecard,
    balls,
    chatMessages,
    leaderboard,
    inningsSummaries,
    connectedFans,
    connectionState,
    loading,
    error,
    isUsingCachedData,
    appendChatMessage,
  } = useMatchSocket(matchId, {
    onWicket: handleWicket,
    onScoredOver: handleScoredOver,
  });

  useEffect(() => {
    setSelectedPlayer(null);
  }, [matchId]);

  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const isUpcoming = match?.status === 'upcoming';
  const showSideRail = !isUpcoming && activeTab !== 'stats' && activeTab !== 'info';

  if (loading && !match) {
    return <div className="rounded-2xl bg-[#111827] border border-[#1F2937] h-48 animate-pulse" />;
  }

  if (error && !match) {
    return (
      <div role="alert" className="bg-[#111827] rounded-2xl border border-[#7F1D1D] p-8 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Unable to load match</h1>
        <p className="text-sm text-[#9CA3AF] mt-1">{error}</p>
        <button
          type="button"
          onClick={onBackToHub}
          className="mt-4 px-5 py-2.5 rounded-lg bg-[#10B981] text-[#052E1E] text-sm font-bold cursor-pointer"
        >
          Back to All Matches
        </button>
      </div>
    );
  }

  if (!match || !scorecard) return null;

  return (
    <>
      <MatchHero
        match={match}
        scorecard={scorecard}
        connectionState={connectionState}
        connectedFans={connectedFans}
        lastBall={latestBall}
        onBackToHub={onBackToHub}
        onSelectPlayer={(name) => name && setSelectedPlayer(name)}
      />

      {/* Match Centre Section Tabs + Utility Actions */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
            <span className="font-semibold text-white">
              {match.seriesName ?? match.format}
            </span>
            {match.isDemoLoop && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#10B981]">Demo Loop #{match.loopCount}</span>
              </>
            )}
            {(!isOnline || isUsingCachedData) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#FCD34D]">
                  <WifiOff className="w-3.5 h-3.5" />
                  Offline scorecard cache
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isUpcoming && match.status !== 'completed' && (
              <button
                type="button"
                onClick={onToggleWicketAlerts}
                aria-pressed={wicketAlertsEnabled}
                className={`min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  wicketAlertsEnabled
                    ? 'bg-[#10B981] border-[#10B981] text-[#052E1E]'
                    : 'bg-[#111827] border-[#263244] text-[#D1D5DB] hover:bg-[#162032]'
                }`}
              >
                {wicketAlertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                {wicketAlertsEnabled ? 'Wicket Alerts On' : 'Wicket Alerts'}
              </button>
            )}
            <PWAInstallButton />
          </div>
        </div>

        {/* Sub-navigation bar inside Match Centre */}
        <nav
          aria-label="Match sections"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#1F2937]"
        >
          {MATCH_TAB_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer rounded-t-md ${
                  active
                    ? 'text-[#10B981] bg-[#111827]'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-[#111827]/60'
                }`}
              >
                {item.label}
                {active && (
                  <span aria-hidden="true" className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#10B981]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {user?.role === 'admin' && !isUpcoming && <AdminControlsBar match={match} />}

      {/* Main Match Centre Workspace */}
      <div
        className={
          showSideRail
            ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)] gap-6 items-start'
            : 'grid grid-cols-1 gap-6'
        }
      >
        <div className="min-w-0">
          {activeTab === 'feed' && (
            <LiveFeedPanel
              balls={balls}
              inningsSummaries={inningsSummaries}
              loading={loading}
              onAskShortcut={() => onSelectTab('ask')}
            />
          )}
          {activeTab === 'scorecard' && (
            <ScorecardPanel
              scorecard={scorecard}
              inningsSummaries={inningsSummaries}
              isUsingCachedData={isUsingCachedData}
              onSelectPlayer={(name) => setSelectedPlayer(name)}
            />
          )}
          {activeTab === 'stats' && (
            <StatsChartsPanel
              match={match}
              balls={balls}
              onSelectPlayer={(name) => setSelectedPlayer(name)}
            />
          )}
          {activeTab === 'info' && (
            <MatchInfoPanel
              match={match}
              onSelectPlayer={(name) => setSelectedPlayer(name)}
            />
          )}
          {activeTab === 'predict' && (
            <PredictionsPanel
              matchId={match.id}
              scorecard={scorecard}
              leaderboard={leaderboard}
              user={user}
              onOpenAuth={onOpenAuth}
              showBotToggle={isBotAllowedForMatch(match.id)}
              hideBots={hideDemoBots}
              onToggleHideBots={toggleHideDemoBots}
            />
          )}
          {activeTab === 'chat' && (
            <ChatPanel
              matchId={match.id}
              messages={chatMessages}
              user={user}
              onOpenAuth={onOpenAuth}
              onMessageSent={appendChatMessage}
              showBotToggle={isBotAllowedForMatch(match.id)}
              hideBots={hideDemoBots}
              onToggleHideBots={toggleHideDemoBots}
            />
          )}
          {activeTab === 'ask' && <AskMatchPanel matchId={match.id} />}
        </div>

        {/* Persistent Live Side Rail on Desktop */}
        {showSideRail && (
          <aside aria-label="Live predictions and fan chat" className="hidden lg:flex flex-col gap-5 sticky top-20">
            {activeTab !== 'predict' && (
              <PredictionsPanel
                matchId={match.id}
                scorecard={scorecard}
                leaderboard={leaderboard}
                user={user}
                onOpenAuth={onOpenAuth}
                compact
                showBotToggle={isBotAllowedForMatch(match.id)}
                hideBots={hideDemoBots}
                onToggleHideBots={toggleHideDemoBots}
              />
            )}
            {activeTab !== 'chat' && (
              <ChatPanel
                matchId={match.id}
                messages={chatMessages}
                user={user}
                onOpenAuth={onOpenAuth}
                onMessageSent={appendChatMessage}
                compact
                showBotToggle={isBotAllowedForMatch(match.id)}
                hideBots={hideDemoBots}
                onToggleHideBots={toggleHideDemoBots}
              />
            )}
          </aside>
        )}
      </div>

      {/* Player Profile & Comparison Modal */}
      {selectedPlayer && (
        <PlayerProfileModal
          playerName={selectedPlayer}
          match={match}
          scorecard={scorecard}
          onClose={() => setSelectedPlayer(null)}
        />
      )}
    </>
  );
}

export default function App() {
  const initialMatchId = readInitialMatchId();
  const [routeView, setRouteView] = useState<RouteView>(initialMatchId ? 'match' : 'real');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(initialMatchId);
  const [realPhaseTab, setRealPhaseTab] = useState<RealPhaseTab>('live');
  const [hubTab, setHubTab] = useState<HubTab>('all');
  const [matchTab, setMatchTab] = useState<MatchTab>('feed');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [toast, setToast] = useState<{ kind: 'wicket' | 'score'; title: string; body: string } | null>(null);

  const {
    matches,
    series,
    lastBallByMatch,
    loading: hubLoading,
    error: hubError,
    hubStatus,
    refreshHub,
  } = useMatchHub();

  // Restore Firebase Google session cleanly into memory (never storing tokens in localStorage)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) return;
      if (getAuthToken()) return;
      try {
        const token = await fbUser.getIdToken();
        setAuthToken(token);
        const { user: synced } = await api.getMe();
        setUser(synced);
      } catch {
        setAuthToken(null);
      }
    });
    return () => unsub();
  }, []);

  const syncUrl = (matchId: string | null) => {
    try {
      const url = new URL(window.location.href);
      if (matchId) {
        url.searchParams.set('match', matchId);
      } else {
        url.searchParams.delete('match');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore history API failures
    }
  };

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(id);
  }, [toast]);

  const handleOpenMatch = (matchId: string) => {
    const target = matches.find((m) => m.id === matchId);
    setSelectedMatchId(matchId);
    setMatchTab(target?.status === 'upcoming' ? 'info' : 'feed');
    setRouteView('match');
    syncUrl(matchId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectSection = (section: GlobalNavSection) => {
    setSelectedMatchId(null);
    syncUrl(null);
    if (section === 'real') {
      setRealPhaseTab('all');
      setRouteView('real');
    } else if (section === 'live') {
      setRealPhaseTab('live');
      setRouteView('real');
    } else if (section === 'admin') {
      setRouteView('admin');
    } else {
      setHubTab(section);
      setRouteView('hub');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToHub = () => {
    setRouteView('hub');
    setSelectedMatchId(null);
    syncUrl(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleWicketAlerts = async () => {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'default') {
          await Notification.requestPermission();
        }
      } catch {
        // Fallback to in-app wicket toast alerts
      }
    }
    setWicketAlertsEnabled(true);
    setToast({
      kind: 'score',
      title: 'Wicket alerts enabled',
      body: 'You will get an instant alert whenever a wicket falls.',
    });
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    void logOutFirebase().catch(() => {});
    if (routeView === 'admin') {
      setRouteView('hub');
    }
  };

  const activeNavSection: GlobalNavSection | null =
    routeView === 'real'
      ? (realPhaseTab === 'live' ? 'live' : 'real')
      : routeView === 'admin'
        ? 'admin'
        : routeView === 'hub'
          ? 'all'
          : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#090E16] text-[#F3F4F6]">
      <TopBar
        activeSection={activeNavSection}
        onSelectSection={handleSelectSection}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-20 md:pb-10 space-y-5">
        {routeView === 'hub' && (
          <HubHomeView
            matches={matches}
            series={series}
            lastBallByMatch={lastBallByMatch}
            loading={hubLoading}
            error={hubError}
            hubStatus={hubStatus}
            activeTab={hubTab}
            onTabChange={setHubTab}
            onOpenMatch={handleOpenMatch}
            onRetry={() => void refreshHub()}
          />
        )}

        {routeView === 'real' && (
          <RealMatchesHomeView
            phaseTab={realPhaseTab}
            onPhaseTabChange={setRealPhaseTab}
            onOpenDemoArena={() => handleSelectSection('all')}
            onToast={setToast}
          />
        )}

        {routeView === 'admin' && (
          <AdminDashboardView
            user={user}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenMatch={handleOpenMatch}
          />
        )}

        {routeView === 'match' && selectedMatchId && (
          <MatchCentre
            matchId={selectedMatchId}
            activeTab={matchTab}
            onSelectTab={setMatchTab}
            onBackToHub={handleBackToHub}
            user={user}
            onOpenAuth={() => setAuthModalOpen(true)}
            wicketAlertsEnabled={wicketAlertsEnabled}
            onToggleWicketAlerts={() => void toggleWicketAlerts()}
            onToast={setToast}
          />
        )}
      </main>

      <footer className="hidden md:block border-t border-[#1F2937] bg-[#0D1420]">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between text-xs text-[#9CA3AF]">
          <span>Krikbuzz Live · Cricket match centre</span>
          <span>PostgreSQL persistence · Socket.IO &amp; /ws replay · Grounded AI</span>
        </div>
      </footer>

      <BottomNav
        mode={routeView === 'match' ? 'match' : 'hub'}
        activeSection={activeNavSection}
        onSelectSection={handleSelectSection}
        activeMatchTab={matchTab}
        onSelectMatchTab={setMatchTab}
        isAdmin={user?.role === 'admin'}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => setUser(u)}
      />

      {/* Wicket / Scored Over Alert Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-16 md:bottom-5 right-4 z-50 max-w-sm rounded-xl px-4 py-3 shadow-2xl border text-white ${
            toast.kind === 'wicket'
              ? 'bg-[#7F1D1D] border-[#EF4444]/60'
              : 'bg-[#111827] border-[#10B981]/60'
          }`}
        >
          <p className="text-sm font-bold">{toast.title}</p>
          <p className="text-xs text-white/85 mt-0.5">{toast.body}</p>
        </div>
      )}
    </div>
  );
}
