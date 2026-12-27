import React, { useState } from 'react';
import { Send } from 'lucide-react';
import type { AskResponse } from '../shared/types';
import { api, ApiError } from '../lib/api';

interface AskMatchPanelProps {
  matchId: string;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the current run rate and extras?',
  'What happened in the last few balls?',
  'Who won the 2011 World Cup?',
];

export const AskMatchPanel: React.FC<AskMatchPanelProps> = ({ matchId }) => {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskResponse[]>([]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setAsking(true);
    setError(null);
    try {
      const answer = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [answer, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to answer right now.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="bg-[#111827] rounded-2xl border border-[#1F2937] overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1F2937] bg-[#0D1420]">
        <h2 className="font-display text-xl font-bold tracking-tight text-white">
          Ask the match
        </h2>
        <p className="text-xs text-[#9CA3AF] mt-0.5">
          Answers are strictly grounded in stored ball-by-ball stats. Questions outside this match are refused.
        </p>
      </div>

      <div className="p-5 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="flex items-center gap-2"
        >
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the live match
          </label>
          <input
            id="ask-match-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer right now?"
            className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-sm bg-[#090E16] border border-[#263244] rounded-xl text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#10B981]"
          />

          <button
            type="submit"
            disabled={asking || question.trim().length < 2}
            aria-label="Submit match question"
            className="min-h-[44px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#10B981] text-[#052E1E] text-sm font-bold hover:bg-[#059669] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>{asking ? 'Checking...' : 'Ask'}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={asking}
              onClick={() => void submitQuestion(s)}
              className="px-3 py-1.5 text-xs font-medium text-[#D1D5DB] bg-[#162032] hover:bg-[#1F2C44] border border-[#263244] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-[#FCA5A5]">
            {error}
          </p>
        )}

        {history.length === 0 && !asking && (
          <p className="text-sm text-[#9CA3AF] py-4 border-t border-[#1F2937]">
            Ask about top scorers, wickets, strike rates, overs, or extras—or try an out-of-scope question to see the grounding guardrail in action.
          </p>
        )}

        {history.length > 0 && (
          <ul data-testid="ask-history-list" className="divide-y divide-[#1F2937] border-t border-[#1F2937]">
            {history.map((item, i) => (
              <li key={`${item.answeredAt}-${i}`} className="py-4 space-y-1.5">
                <p className="text-xs font-semibold text-[#9CA3AF]">Q: {item.question}</p>
                <p className="text-sm leading-relaxed text-white">{item.answer}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#9CA3AF]">
                  <span className={item.refused ? 'font-semibold text-[#FCD34D]' : 'font-semibold text-[#10B981]'}>
                    {item.refused ? 'Refused (out of scope)' : 'Verified from match data'}
                  </span>
                  {item.factsUsed.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{item.factsUsed.join(' / ')}</span>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
