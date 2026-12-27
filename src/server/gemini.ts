import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import {
  buildGroundedFactSheet,
  verifyNumericGrounding,
} from '../shared/cricketEngine';
import type { CommentaryStyle } from '../shared/commentaryStyles';
import type {
  AskResponse,
  BallEvent,
  InningsScorecard,
  InningsSummaryAI,
  MatchInfo,
  MatchScorecard,
} from '../shared/types';

export const MODEL_ID = process.env.GEMINI_MODEL?.trim() || 'gemini-helium';
export const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] as const;

const RENDER_GEMINI_SECRET_PATH = '/etc/secrets/GEMINI_API_KEY';

let cachedClient: GoogleGenAI | null = null;
// Circuit breaker when upstream reports 429 / quota exhaustion so requests fail fast instead of hanging 30s
let quotaCooldownUntil = 0;

export function isQuotaCooldownActive(): boolean {
  return Date.now() < quotaCooldownUntil;
}

export function getQuotaCooldownUntil(): string | null {
  return isQuotaCooldownActive() ? new Date(quotaCooldownUntil).toISOString() : null;
}

export function isTransientOverloadError(err: unknown): boolean {
  const e = err as { status?: number; message?: string };
  const msg = e?.message ?? String(err);
  return (
    e?.status === 500 ||
    e?.status === 503 ||
    e?.status === 504 ||
    /\b(500|503|504|UNAVAILABLE|high demand|overloaded|temporarily unavailable|try again later)\b/i.test(msg) ||
    /timed out|timeout|operation was aborted|abort/i.test(msg)
  );
}

function isQuotaError(err: unknown): boolean {
  const e = err as { status?: number; message?: string };
  const msg = e?.message ?? String(err);
  return (
    !isTransientOverloadError(err) &&
    (e?.status === 429 ||
      /RESOURCE_EXHAUSTED|429|Rate limit exceeded|daily quota|quota (?:has been )?reached|quota exceeded|free-tier/i.test(msg))
  );
}

export function noteUpstreamError(err: unknown): { isQuota: boolean; isOverloaded: boolean; message: string } {
  const e = err as { status?: number; message?: string };
  const msg = e?.message ?? String(err);
  const isOverloaded = isTransientOverloadError(err);
  const isQuota = isQuotaError(err);
  const isTimeout = /timed out/i.test(msg);
  if (isQuota) {
    quotaCooldownUntil = Date.now() + 5 * 60 * 1000;
  } else if (isTimeout && !isOverloaded) {
    quotaCooldownUntil = Date.now() + 60 * 1000;
  }
  return { isQuota, isOverloaded, message: msg };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createInteractionWithFallback(
  ai: GoogleGenAI,
  buildParams: (model: string, isFallback: boolean) => Record<string, unknown>,
  timeoutMs: number
) {
  const models = Array.from(new Set([MODEL_ID, ...FALLBACK_MODELS]));
  let lastErr: unknown;

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    try {
      return await ai.interactions.create(
        buildParams(model, i > 0) as never,
        { retries: { strategy: 'none' }, timeout_ms: timeoutMs } as never
      );
    } catch (err) {
      lastErr = err;
      if (isQuotaError(err) || !isTransientOverloadError(err) || i === models.length - 1) {
        throw err;
      }
      console.warn(`[gemini] ${model} is temporarily unavailable; trying ${models[i + 1]}`);
      await sleep(350);
    }
  }

  throw lastErr;
}

function getGeminiApiKey(): string {
  const environmentKey = process.env.GEMINI_API_KEY?.trim();
  if (environmentKey && environmentKey !== 'MY_GEMINI_API_KEY') {
    return environmentKey;
  }

  try {
    return fs.readFileSync(RENDER_GEMINI_SECRET_PATH, 'utf8').trim();
  } catch {
    return '';
  }
}

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 12000,
        retryOptions: { attempts: 1 },
      },
    });
  }
  return cachedClient;
}

/**
 * Generates one crisp broadcast commentary line strictly from the given ball's facts.
 * Runs asynchronously and never blocks the live ball WebSocket feed.
 */
export async function generateBallCommentary(
  ball: BallEvent,
  style: CommentaryStyle = 'professional'
): Promise<string> {
  const ai = getGeminiClient();
  if (!ai || isQuotaCooldownActive()) {
    return ball.factText;
  }

  const factPayload = JSON.stringify({
    innings: ball.innings,
    overNotation: ball.overNotation,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    fielder: ball.fielder,
    scoreAfter: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets} (${ball.scoreAfter.overs})`,
  });

  const systemInstruction =
    style === 'enthusiastic'
      ? 'You are an energetic, passionate cricket television commentator. Write exactly ONE vivid, high-energy commentary sentence (max 22 words) describing ONLY the delivery facts provided. Never invent shot types, ball speeds, stadium crowd numbers, previous deliveries, or stats not present in the JSON. No quotes, no hashtags, no emojis.'
      : 'You are a composed, authoritative Test-match cricket television analyst. Write exactly ONE crisp, measured, professional commentary sentence (max 22 words) describing ONLY the delivery facts provided. Never invent shot types, ball speeds, stadium crowd numbers, previous deliveries, or stats not present in the JSON. No quotes, no hashtags, no emojis.';

  try {
    const interaction = await createInteractionWithFallback(
      ai,
      (model, isFallback) => ({
        model,
        system_instruction: systemInstruction,
        input: `Delivery data:\n${factPayload}`,
        ...(isFallback ? {} : { generation_config: { thinking_level: 'minimal' } }),
        store: false,
      }),
      8000
    );

    const text = interaction.output_text?.trim().replace(/^["']|["']$/g, '');
    if (!text) return ball.factText;
    return text.split(/\r?\n/)[0].slice(0, 220);
  } catch (err) {
    const { isQuota, message } = noteUpstreamError(err);
    if (!isQuota && !/timed out|timeout|abort/i.test(message)) {
      console.warn('[gemini] Commentary generation skipped:', message);
    }
    return ball.factText;
  }
}

/**
 * Fast pre-check + Gemini AI moderation for fan chat.
 * Returns { allowed: false, reason } when abusive content should be blocked with HTTP 422.
 */
const SEVERE_ABUSE_PATTERN =
  /\b(fuck|fucking|shithead|asshole|bitch|bastard|cunt|slur|kill yourself|kys|die you|retard|nigger|faggot|rape|terrorist|idiot loser|stfu|motherfucker|mc\s*bc|bhenchod|madarchod|chutiya)\b/i;

export async function moderateChatMessage(text: string): Promise<{ allowed: boolean; reason: string | null }> {
  const cleaned = text.trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  // Instant deterministic guard for blatant slurs/profanity/threats
  if (SEVERE_ABUSE_PATTERN.test(cleaned)) {
    return {
      allowed: false,
      reason: 'Message blocked by moderation: abusive or disrespectful language is not allowed.',
    };
  }

  const ai = getGeminiClient();
  if (!ai || isQuotaCooldownActive()) {
    return { allowed: true, reason: null };
  }

  try {
    const interaction = await createInteractionWithFallback(
      ai,
      (model, isFallback) => ({
        model,
        system_instruction:
          'You are a strict live-sports chat moderator. Allow normal passionate cricket banter, cheers, team rivalries, predictions, and emojis. Block hate speech, slurs, profanity, harassment, threats, sexual content, doxxing, or spam scams. Respond only with the required JSON schema.',
        input: `Fan message: "${cleaned}"`,
        ...(isFallback ? {} : { generation_config: { thinking_level: 'minimal' } }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              allowed: { type: 'boolean' },
              reason: { type: 'string' },
            },
            required: ['allowed', 'reason'],
          },
        },
        store: false,
      }),
      4000
    );

    const raw = interaction.output_text?.trim();
    if (!raw) return { allowed: true, reason: null };
    const parsed = JSON.parse(raw) as { allowed: boolean; reason?: string };
    if (parsed.allowed === false) {
      return {
        allowed: false,
        reason: parsed.reason?.trim() || 'Message blocked by AI moderation policy.',
      };
    }
    return { allowed: true, reason: null };
  } catch (err) {
    const { isQuota, message } = noteUpstreamError(err);
    if (!isQuota && !/timed out|timeout|abort/i.test(message)) {
      console.warn('[gemini] Moderation fallback triggered:', message);
    }
    return { allowed: true, reason: null };
  }
}

function buildBasicMatchAnswer(params: {
  question: string;
  scorecard: MatchScorecard;
  balls: BallEvent[];
  topScorer: ReturnType<typeof buildGroundedFactSheet>['topScorer'];
  topWicketTaker: ReturnType<typeof buildGroundedFactSheet>['topWicketTaker'];
  reason: string;
}): AskResponse {
  const { question, scorecard, balls, topScorer, topWicketTaker, reason } = params;
  const normalizedQuestion = question.toLowerCase();
  const currentInnings =
    scorecard.innings.find((innings) => innings.innings === scorecard.currentInnings) ??
    scorecard.innings.at(-1);
  const scoreLine = currentInnings
    ? `${currentInnings.battingTeam} are ${currentInnings.runs}/${currentInnings.wickets} after ${currentInnings.overs} overs at a run rate of ${currentInnings.runRate}.`
    : 'The current scorecard is not available yet.';
  const basicFact = `Basic grounded mode: ${reason}`;

  if (/(top scorer|most runs|highest score|leading scorer|best batter)/i.test(normalizedQuestion)) {
    const answer = topScorer
      ? `${topScorer.name} is the top scorer overall with ${topScorer.runs} runs off ${topScorer.balls} balls.`
      : 'No batter statistics are available yet.';
    return {
      answer,
      grounded: true,
      refused: false,
      factsUsed: [basicFact, answer],
      question,
      answeredAt: new Date().toISOString(),
    };
  }

  if (/(most wickets|top wicket|leading wicket|best bowler|wicket[- ]?taker)/i.test(normalizedQuestion)) {
    const answer = topWicketTaker
      ? `${topWicketTaker.name} leads the wicket-takers with ${topWicketTaker.wickets} wickets for ${topWicketTaker.runs} runs.`
      : 'No bowling statistics are available yet.';
    return {
      answer,
      grounded: true,
      refused: false,
      factsUsed: [basicFact, answer],
      question,
      answeredAt: new Date().toISOString(),
    };
  }

  if (/(run rate|run[- ]rate|crr|extras|score|overs|how many runs)/i.test(normalizedQuestion)) {
    const extras = currentInnings
      ? ` Extras: ${currentInnings.extras.total} (${currentInnings.extras.wides} wides, ${currentInnings.extras.noBalls} no-balls, ${currentInnings.extras.byes} byes, ${currentInnings.extras.legByes} leg-byes).`
      : '';
    const answer = `${scoreLine}${extras}`;
    return {
      answer,
      grounded: true,
      refused: false,
      factsUsed: [basicFact, answer],
      question,
      answeredAt: new Date().toISOString(),
    };
  }

  if (/(last few|recent|latest|what happened)/i.test(normalizedQuestion)) {
    const recentBalls = balls.slice(-6);
    const answer = recentBalls.length > 0
      ? `The latest ${recentBalls.length} deliveries: ${recentBalls.map((ball) => `${ball.overNotation} — ${ball.factText}`).join(' ')}`
      : 'No recent deliveries are available yet.';
    return {
      answer,
      grounded: true,
      refused: false,
      factsUsed: [basicFact, `${recentBalls.length} recent deliveries`],
      question,
      answeredAt: new Date().toISOString(),
    };
  }

  return {
    answer: `I can only answer from the stored match data. ${scoreLine}`,
    grounded: true,
    refused: true,
    factsUsed: [basicFact],
    question,
    answeredAt: new Date().toISOString(),
  };
}

/**
 * Grounded "Ask the Match" answering strictly from stored balls/scorecard stats.
 * Enforces post-generation numeric verification so invented stats are never returned.
 */
export async function answerMatchQuestion(params: {
  question: string;
  match: MatchInfo;
  scorecard: MatchScorecard;
  balls: BallEvent[];
}): Promise<AskResponse> {
  const { question, match, scorecard, balls } = params;
  const { contextText, allowedNumbers, topScorer, topWicketTaker } = buildGroundedFactSheet(
    match,
    scorecard,
    balls
  );
  const now = new Date().toISOString();

  if (balls.length === 0) {
    return {
      answer: 'No deliveries have been bowled yet in this match, so there are no match stats to answer that question.',
      grounded: true,
      refused: true,
      factsUsed: ['0 deliveries recorded'],
      question,
      answeredAt: now,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw Object.assign(
      new Error('GEMINI_API_KEY is not configured on the server for Ask the Match.'),
      { status: 503 }
    );
  }

  if (isQuotaCooldownActive()) {
    return buildBasicMatchAnswer({
      question,
      scorecard,
      balls,
      topScorer,
      topWicketTaker,
      reason: 'Gemini daily quota reached; using the verified scorecard instead.',
    });
  }

  let interaction;
  try {
    interaction = await createInteractionWithFallback(
      ai,
      (model, isFallback) => ({
        model,
        system_instruction:
          'You are Krikbuzz Live Match Analyst. Answer the fan question using ONLY the verified match facts provided below. ' +
          'STRICT RULES: ' +
          '1. Never invent, estimate, or extrapolate any number, career stat, historical record, weather, pitch report, or future outcome. ' +
          '2. If the question cannot be answered strictly from the provided match facts (for example: who will win, career centuries, player age, weather, IPL history, head-to-head), set refused=true and explain clearly what the stored match data does not contain. ' +
          '3. Cite only exact numbers present in the facts. Keep answers crisp (1-3 sentences). ' +
          '4. Include 1-3 short factsUsed strings summarizing the exact stat lines you used.',
        input: `VERIFIED MATCH FACTS:\n${contextText}\n\nFAN QUESTION: ${question}`,
        ...(isFallback ? {} : { generation_config: { thinking_level: 'low' } }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              refused: { type: 'boolean' },
              factsUsed: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['answer', 'refused', 'factsUsed'],
          },
        },
        store: false,
      }),
      10000
    );
  } catch (err) {
    const { isQuota, isOverloaded, message } = noteUpstreamError(err);
    if (isQuota) {
      return buildBasicMatchAnswer({
        question,
        scorecard,
        balls,
        topScorer,
        topWicketTaker,
        reason: 'Gemini daily quota reached; using the verified scorecard instead.',
      });
    }
    if (isOverloaded) {
      return buildBasicMatchAnswer({
        question,
        scorecard,
        balls,
        topScorer,
        topWicketTaker,
        reason: 'Gemini is temporarily unavailable; using the verified scorecard instead.',
      });
    }
    throw Object.assign(new Error(`AI analysis failed: ${message}`), { status: 502 });
  }

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw Object.assign(new Error('Gemini returned an empty analysis response.'), { status: 502 });
  }

  let parsed: { answer: string; refused: boolean; factsUsed: string[] };
  try {
    parsed = JSON.parse(raw) as { answer: string; refused: boolean; factsUsed: string[] };
  } catch {
    parsed = { answer: raw, refused: false, factsUsed: [] };
  }

  // Post-generation numeric grounding audit
  const check = verifyNumericGrounding(parsed.answer, allowedNumbers);
  if (!check.grounded && !parsed.refused) {
    const safeHint = topScorer
      ? `Right now ${topScorer.name} leads with ${topScorer.runs} (${topScorer.balls})`
      : 'Check the live scorecard tab for exact figures';
    const bowlerHint = topWicketTaker
      ? ` and ${topWicketTaker.name} has ${topWicketTaker.wickets}/${topWicketTaker.runs}`
      : '';
    return {
      answer: `I cannot verify an ungrounded figure (${check.ungroundedNumbers.join(', ')}) from the stored match data. ${safeHint}${bowlerHint}.`,
      grounded: true,
      refused: true,
      factsUsed: [`Blocked unverified number(s): ${check.ungroundedNumbers.join(', ')}`],
      question,
      answeredAt: now,
    };
  }

  return {
    answer: parsed.answer.trim(),
    grounded: true,
    refused: Boolean(parsed.refused),
    factsUsed: Array.isArray(parsed.factsUsed) ? parsed.factsUsed.slice(0, 4) : [],
    question,
    answeredAt: now,
  };
}

/**
 * Generates an AI innings summary with exactly 3 grounded highlights when an innings concludes (G2).
 */
export async function generateInningsSummary(
  match: MatchInfo,
  innings: InningsScorecard
): Promise<InningsSummaryAI> {
  const scoreLine = `${innings.runs}/${innings.wickets} (${innings.overs} ov, CRR ${innings.runRate})`;
  const topBatter = [...innings.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...innings.bowlers].sort((a, b) =>
    b.wickets !== a.wickets ? b.wickets - a.wickets : a.runs - b.runs
  )[0];
  const fallbackHighlights = [
    topBatter
      ? `${topBatter.name} top-scored with ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
      : `${innings.battingTeam} posted ${scoreLine}.`,
    topBowler
      ? `${topBowler.name} returned figures of ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs.`
      : `Extras contributed ${innings.extras.total} runs.`,
    `The innings included ${innings.wickets} wickets and ${innings.extras.total} extras across ${innings.overs} overs.`,
  ];

  const ai = getGeminiClient();
  if (!ai || isQuotaCooldownActive()) {
    return {
      matchId: match.id,
      innings: innings.innings,
      teamName: innings.battingTeam,
      scoreLine,
      summary: `${innings.battingTeam} finished on ${scoreLine}.`,
      highlights: fallbackHighlights,
      generatedAt: new Date().toISOString(),
    };
  }

  try {
    const facts = JSON.stringify({
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      scoreLine,
      extras: innings.extras,
      topBatters: [...innings.batters]
        .sort((a, b) => b.runs - a.runs)
        .slice(0, 3)
        .map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes })),
      topBowlers: [...innings.bowlers]
        .sort((a, b) => (b.wickets !== a.wickets ? b.wickets - a.wickets : a.runs - b.runs))
        .slice(0, 3)
        .map((bw) => ({ name: bw.name, wickets: bw.wickets, runs: bw.runs, overs: bw.overs })),
      fallOfWickets: innings.fallOfWickets.slice(-3),
    });

    const interaction = await createInteractionWithFallback(
      ai,
      (model, isFallback) => ({
        model,
        system_instruction:
          'Summarize this completed T20 innings using ONLY the provided JSON stats. Return 1 short summary sentence and exactly 3 concise highlight bullets. Never invent any stat.',
        input: facts,
        ...(isFallback ? {} : { generation_config: { thinking_level: 'minimal' } }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              highlights: { type: 'array', items: { type: 'string' } },
            },
            required: ['summary', 'highlights'],
          },
        },
        store: false,
      }),
      8000
    );

    const parsed = JSON.parse(interaction.output_text ?? '{}') as {
      summary?: string;
      highlights?: string[];
    };
    const highlights = Array.isArray(parsed.highlights) && parsed.highlights.length >= 3
      ? parsed.highlights.slice(0, 3)
      : fallbackHighlights;

    return {
      matchId: match.id,
      innings: innings.innings,
      teamName: innings.battingTeam,
      scoreLine,
      summary: parsed.summary?.trim() || `${innings.battingTeam} finished on ${scoreLine}.`,
      highlights,
      generatedAt: new Date().toISOString(),
    };
  } catch (err) {
    const { isQuota, message } = noteUpstreamError(err);
    if (!isQuota && !/timed out|timeout|abort/i.test(message)) {
      console.warn('[gemini] Innings summary fallback:', message);
    }
    return {
      matchId: match.id,
      innings: innings.innings,
      teamName: innings.battingTeam,
      scoreLine,
      summary: `${innings.battingTeam} finished on ${scoreLine}.`,
      highlights: fallbackHighlights,
      generatedAt: new Date().toISOString(),
    };
  }
}
