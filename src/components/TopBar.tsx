import React from 'react';
import type { PublicUser } from '../shared/types';

export type GlobalNavSection = 'all' | 'live' | 'real' | 'admin';
export type MatchTab = 'feed' | 'scorecard' | 'stats' | 'info' | 'predict' | 'chat' | 'ask';

interface TopBarProps {
  activeSection: GlobalNavSection | null;
  onSelectSection: (section: GlobalNavSection) => void;
  user: PublicUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  onSelectSection,
  user,
  onOpenAuth,
  onLogout,
}) => {
  const navItems: Array<{ id: GlobalNavSection; label: string }> = [
    { id: 'real', label: 'Real Matches' },
    { id: 'all', label: 'Demo Arena' },
    ...(user?.role === 'admin' ? [{ id: 'admin' as GlobalNavSection, label: 'Admin' }] : []),
  ];

  return (
    <header className="sticky top-0 z-30 h-14 bg-[#090E16]/95 backdrop-blur-md border-b border-[#1F2937]">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectSection('real')}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981] rounded flex items-center gap-2"
        >
          <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
          Krikbuzz Live
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary sections" className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const active =
              activeSection === item.id ||
              (item.id === 'real' && activeSection === 'live');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981] rounded ${
                  active ? 'text-[#10B981]' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#10B981]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.name} (${user.role}). Click to sign out.`}
              className="min-h-[36px] px-4 py-1.5 text-xs font-semibold text-[#F3F4F6] bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
            >
              Sign Out ({user.name.split(' ')[0]})
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[36px] px-4 py-1.5 text-xs font-bold text-[#052E1E] bg-[#10B981] hover:bg-[#059669] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
