import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { filterChatMessagesForBots, isBotMessage } from '../shared/demoBots';
import type { ChatMessage, PublicUser } from '../shared/types';
import { api, ApiError } from '../lib/api';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: PublicUser | null;
  onOpenAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
  compact?: boolean;
  showBotToggle?: boolean;
  hideBots?: boolean;
  onToggleHideBots?: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  matchId,
  messages,
  user,
  onOpenAuth,
  onMessageSent,
  compact = false,
  showBotToggle = false,
  hideBots = false,
  onToggleHideBots,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const visibleMessages = useMemo(
    () => filterChatMessagesForBots(messages, Boolean(showBotToggle && hideBots)),
    [messages, showBotToggle, hideBots]
  );

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleMessages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      const res = await api.sendChat(matchId, trimmed);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to send message right now.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-[#111827] rounded-2xl border border-[#1F2937] flex flex-col overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#1F2937] bg-[#0D1420] flex items-center justify-between gap-2">
        <div>
          <h2 className={compact ? 'text-sm font-bold text-white' : 'font-display text-xl font-bold text-white tracking-tight'}>
            Fan chat
          </h2>
          <p className="text-[11px] text-[#9CA3AF]">
            AI-moderated · limit 5 messages / 10s
          </p>
        </div>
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
            {visibleMessages.length} msgs
          </span>
        </div>
      </div>

      <ul
        ref={listRef}
        data-testid="chat-messages-list"
        className={`divide-y divide-[#1F2937] overflow-y-auto scroll-subtle px-5 ${
          compact ? 'h-52' : 'h-[420px]'
        }`}
      >
        {visibleMessages.length === 0 ? (
          <li className="py-10 text-center text-xs text-[#9CA3AF]">
            {showBotToggle && hideBots && messages.length > 0
              ? 'Bots are hidden. Say hello to start the fan chat.'
              : 'No messages yet. Say hello to the stadium crowd.'}
          </li>
        ) : (
          visibleMessages.map((msg) => {
            const isBot = isBotMessage(msg);
            return (
              <li key={msg.id} className="py-2.5 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-white text-xs inline-flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{msg.userName}</span>
                    {msg.role === 'admin' && (
                      <span className="text-[11px] font-medium text-[#10B981] shrink-0">Admin</span>
                    )}
                    {isBot && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[#162032] border border-[#263244] text-[#60A5FA] shrink-0">
                        Bot
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[10px] text-[#6B7280] tabular-nums shrink-0">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-sm text-[#D1D5DB] mt-0.5 break-words">{msg.text}</p>
              </li>
            );
          })
        )}
      </ul>

      <form onSubmit={(e) => void handleSubmit(e)} className="p-3 border-t border-[#1F2937] bg-[#0D1420]">
        {error && (
          <p
            role="alert"
            data-testid="chat-error"
            className="mb-2 text-xs font-medium text-[#FCA5A5]"
          >
            {error}
          </p>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor={compact ? 'chat-input-compact' : 'chat-input-main'} className="sr-only">
            Chat message
          </label>
          <input
            id={compact ? 'chat-input-compact' : 'chat-input-main'}
            type="text"
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? 'Share your take on the match...' : 'Sign in to join fan chat...'}
            className="flex-1 min-w-0 min-h-[40px] px-3 py-2 text-sm bg-[#090E16] border border-[#263244] rounded-lg text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#10B981]"
          />
          <button
            type="submit"
            disabled={sending || (Boolean(user) && !text.trim())}
            aria-label="Send message"
            className="min-h-[40px] min-w-[40px] px-3 inline-flex items-center justify-center rounded-lg bg-[#10B981] text-[#052E1E] hover:bg-[#059669] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
