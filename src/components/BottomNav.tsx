import React from 'react';
import {
  BarChart3,
  ClipboardList,
  Globe,
  Info,
  LineChart,
  MessageSquare,
  Radio,
  Shield,
} from 'lucide-react';
import type { GlobalNavSection, MatchTab } from './TopBar';

interface BottomNavProps {
  mode: 'hub' | 'match';
  activeSection: GlobalNavSection | null;
  onSelectSection: (section: GlobalNavSection) => void;
  activeMatchTab: MatchTab;
  onSelectMatchTab: (tab: MatchTab) => void;
  isAdmin?: boolean;
}

const MATCH_ITEMS: Array<{ id: MatchTab; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'feed', label: 'Feed', Icon: Radio },
  { id: 'scorecard', label: 'Score', Icon: BarChart3 },
  { id: 'stats', label: 'Stats', Icon: LineChart },
  { id: 'info', label: 'Info', Icon: Info },
  { id: 'chat', label: 'Chat', Icon: MessageSquare },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  mode,
  activeSection,
  onSelectSection,
  activeMatchTab,
  onSelectMatchTab,
  isAdmin = false,
}) => {
  const hubItems: Array<{ id: GlobalNavSection; label: string; Icon: React.FC<{ className?: string }> }> = [
    { id: 'real', label: 'Real', Icon: Globe },
    { id: 'live', label: 'Live', Icon: Radio },
    { id: 'all', label: 'Demo', Icon: ClipboardList },
    ...(isAdmin ? [{ id: 'admin' as GlobalNavSection, label: 'Admin', Icon: Shield }] : []),
  ];

  return (
    <nav
      aria-label={mode === 'hub' ? 'Mobile hub navigation' : 'Mobile match navigation'}
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#090E16]/95 backdrop-blur-md border-t border-[#1F2937] grid items-center ${
        mode === 'hub' ? (isAdmin ? 'grid-cols-4' : 'grid-cols-3') : 'grid-cols-5'
      }`}
    >
      {mode === 'hub'
        ? hubItems.map(({ id, label, Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectSection(id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </button>
            );
          })
        : MATCH_ITEMS.map(({ id, label, Icon }) => {
            const active = activeMatchTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectMatchTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </button>
            );
          })}
    </nav>
  );
};
