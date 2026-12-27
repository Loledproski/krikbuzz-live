import type { BallEvent } from './types';

export type CommentaryStyle = 'professional' | 'enthusiastic';

export const COMMENTARY_STYLE_STORAGE_KEY = 'krikbuzz:commentary-style';

export const COMMENTARY_STYLE_OPTIONS: ReadonlyArray<{ id: CommentaryStyle; label: string }> = [
  { id: 'professional', label: 'Professional' },
  { id: 'enthusiastic', label: 'Enthusiastic' },
] as const;

export function normalizeCommentaryStyle(value: unknown): CommentaryStyle {
  if (typeof value === 'string' && value.trim().toLowerCase() === 'enthusiastic') {
    return 'enthusiastic';
  }
  return 'professional';
}

function deterministicPick<T>(items: readonly T[], seed: number): T {
  const idx = Math.abs(seed) % items.length;
  return items[idx];
}

function formatWicketLabel(ball: BallEvent): string {
  switch (ball.wicketType) {
    case 'bowled':
      return `bowled by ${ball.bowler}`;
    case 'caught':
      return ball.fielder
        ? `caught by ${ball.fielder} off ${ball.bowler}`
        : `caught off ${ball.bowler}`;
    case 'caught_behind':
      return ball.fielder
        ? `caught behind by ${ball.fielder} off ${ball.bowler}`
        : `caught behind off ${ball.bowler}`;
    case 'lbw':
      return `LBW to ${ball.bowler}`;
    case 'stumped':
      return ball.fielder
        ? `stumped by ${ball.fielder} off ${ball.bowler}`
        : `stumped off ${ball.bowler}`;
    case 'run_out':
      return ball.fielder ? `run out (${ball.fielder})` : 'run out';
    default:
      return `dismissed off ${ball.bowler}`;
  }
}

/**
 * Generates a crisp, 100% fact-grounded delivery line tailored to the chosen
 * commentary style ('professional' vs 'enthusiastic'). Uses ONLY fields
 * recorded on the BallEvent — never invents shot types, speeds, or stats.
 */
export function formatBallCommentaryByStyle(ball: BallEvent, style: CommentaryStyle): string {
  const score = `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`;
  const batter = ball.batter;
  const bowler = ball.bowler;
  const seed = ball.seq + ball.over * 7 + ball.ballInOver * 13;

  if (ball.isWicket) {
    const outBatter = ball.dismissedBatter ?? batter;
    const how = formatWicketLabel(ball);
    if (style === 'enthusiastic') {
      return deterministicPick(
        [
          `OUT! Massive breakthrough — ${outBatter} is ${how}! The score stands at ${score}!`,
          `WICKET! ${bowler} strikes and sends ${outBatter} back (${how})! Huge moment at ${score}!`,
          `GOT HIM! ${outBatter} departs, ${how}! What a turning point — ${score}!`,
        ],
        seed
      );
    }
    return deterministicPick(
      [
        `Wicket. ${outBatter} is ${how}. Score moves to ${score}.`,
        `Breakthrough for ${bowler}. ${outBatter} dismissed, ${how}, leaving the total at ${score}.`,
        `${outBatter} departs, ${how}. The batting side is now ${score}.`,
      ],
      seed
    );
  }

  if (ball.extraType === 'wide') {
    const extraTxt = ball.totalRuns > 1 ? `${ball.totalRuns} runs added` : `${ball.totalRuns} run added`;
    if (style === 'enthusiastic') {
      return `Wide ball from ${bowler}! Free run on the board — ${extraTxt}, total ${score}!`;
    }
    return `Wide called against ${bowler}; ${extraTxt}. Total is ${score}.`;
  }

  if (ball.extraType === 'noball') {
    const batPart = ball.runsBatter > 0 ? ` and ${batter} scores ${ball.runsBatter}` : '';
    if (style === 'enthusiastic') {
      return `NO BALL from ${bowler}${batPart}! That adds ${ball.totalRuns} to the total — now ${score}!`;
    }
    return `No-ball by ${bowler}${batPart}. ${ball.totalRuns} runs added; score reaches ${score}.`;
  }

  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const kind = ball.extraType === 'legbye' ? 'leg bye' : 'bye';
    const unit = ball.totalRuns === 1 ? kind : `${kind}s`;
    if (style === 'enthusiastic') {
      return `Extras! ${ball.totalRuns} ${unit} taken off ${bowler} — keeping the board ticking at ${score}!`;
    }
    return `${ball.totalRuns} ${unit} off ${bowler}'s delivery. Score is ${score}.`;
  }

  if (ball.runsBatter === 6) {
    if (style === 'enthusiastic') {
      return deterministicPick(
        [
          `SIX! ${batter} launches ${bowler} all the way for six! Electric hitting — ${score}!`,
          `HUGE SIX! ${batter} clears the rope off ${bowler}! Total rockets to ${score}!`,
          `GONE! Six runs to ${batter} off ${bowler}! That brings the total to ${score}!`,
        ],
        seed
      );
    }
    return deterministicPick(
      [
        `Six runs. ${batter} takes ${bowler} for a maximum; total advances to ${score}.`,
        `Clean strike for six by ${batter} off ${bowler}. The score is now ${score}.`,
        `Maximum from ${batter} against ${bowler}, lifting the total to ${score}.`,
      ],
      seed
    );
  }

  if (ball.runsBatter === 4) {
    if (style === 'enthusiastic') {
      return deterministicPick(
        [
          `FOUR! Cracked away by ${batter} off ${bowler}! Four more runs — ${score}!`,
          `BOUNDARY! ${batter} puts ${bowler} away for four! Moves the score to ${score}!`,
          `WHAT A SHOT for four! ${batter} collects a boundary off ${bowler} — ${score}!`,
        ],
        seed
      );
    }
    return deterministicPick(
      [
        `Four runs. ${batter} scores a boundary off ${bowler}. Total is ${score}.`,
        `Boundary conceded by ${bowler}; ${batter} adds four to move the score to ${score}.`,
        `${batter} takes four runs from ${bowler}. Score stands at ${score}.`,
      ],
      seed
    );
  }

  if (ball.runsBatter === 0) {
    if (style === 'enthusiastic') {
      return deterministicPick(
        [
          `DOT BALL! Tight stuff from ${bowler} to ${batter} — pressure building at ${score}!`,
          `Nothing off that one! ${bowler} pins ${batter} down at ${score}!`,
        ],
        seed
      );
    }
    return deterministicPick(
      [
        `Dot ball. ${bowler} gives nothing away to ${batter}. Score remains ${score}.`,
        `No run from ${batter} against ${bowler}. Total stays at ${score}.`,
      ],
      seed
    );
  }

  const runWord = ball.runsBatter === 1 ? 'run' : 'runs';
  if (style === 'enthusiastic') {
    return deterministicPick(
      [
        `${ball.runsBatter} ${runWord}! ${batter} rotates the strike off ${bowler} — up to ${score}!`,
        `Good running! ${batter} takes ${ball.runsBatter} ${runWord} off ${bowler}, total ${score}!`,
      ],
      seed
    );
  }
  return deterministicPick(
    [
      `${ball.runsBatter} ${runWord} scored by ${batter} off ${bowler}. Total moves to ${score}.`,
      `${batter} adds ${ball.runsBatter} ${runWord} against ${bowler}. Score is ${score}.`,
    ],
    seed
  );
}
