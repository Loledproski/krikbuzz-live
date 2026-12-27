import type {
  RealMatchCitation,
  RealMatchGroundedLineupResponse,
  RealMatchLineupPlayer,
} from './realMatchTypes';

const PLACEHOLDER_NAME_RE = /^(?:tbd|tbc|unknown|n\/a|none|player\s*\d+|batter\s*\d+|bowler\s*\d+|to be announced|not announced|-|\.+)$/i;

function sanitizeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function dedupeCitations(raw: RealMatchCitation[]): RealMatchCitation[] {
  const seen = new Map<string, RealMatchCitation>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const cleanUrl = sanitizeHttpUrl(item.url);
    if (!cleanUrl || seen.has(cleanUrl)) continue;
    let hostLabel = 'Source';
    try {
      hostLabel = new URL(cleanUrl).hostname.replace(/^www\./, '');
    } catch {
      hostLabel = 'Source';
    }
    const title = (typeof item.title === 'string' && item.title.trim() ? item.title.trim() : hostLabel).slice(0, 80);
    seen.set(cleanUrl, { title, url: cleanUrl });
  }
  return Array.from(seen.values());
}

function cleanPlayerNameAndFlags(rawName: string): {
  name: string;
  isCaptain: boolean;
  isKeeper: boolean;
} {
  let name = rawName.trim().replace(/^\d+[\).\s-]+/, '').trim();
  let isCaptain = false;
  let isKeeper = false;

  // Extract trailing role markers like (c), (wk), (c & wk), (vc)
  const parenMatches = name.match(/\(([^)]+)\)/g) ?? [];
  for (const token of parenMatches) {
    const inner = token.slice(1, -1).toLowerCase();
    if (/\b(?:c|capt|captain)\b/.test(inner) && !/\bvc\b/.test(inner)) {
      isCaptain = true;
      name = name.replace(token, '').trim();
    } else if (/\b(?:wk|keeper|wicketkeeper|wicket-keeper)\b/.test(inner)) {
      isKeeper = true;
      name = name.replace(token, '').trim();
    } else if (/\bvc\b/.test(inner)) {
      name = name.replace(token, '').trim();
    }
  }

  // Handle combined forms like "(c & wk)" already removed above or inline suffixes
  name = name.replace(/\s+/g, ' ').replace(/[,:;]+$/, '').trim();
  return { name, isCaptain, isKeeper };
}

function normalizeGroundedPlayers(raw: unknown): RealMatchLineupPlayer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RealMatchLineupPlayer[] = [];

  for (const entry of raw) {
    let rawName: string | null = null;
    let role: string | null = null;
    let flagCaptain = false;
    let flagKeeper = false;

    if (typeof entry === 'string') {
      rawName = entry;
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      if (typeof obj.name === 'string') rawName = obj.name;
      else if (typeof obj.player === 'string') rawName = obj.player;
      if (typeof obj.role === 'string' && obj.role.trim()) role = obj.role.trim().slice(0, 40);
      flagCaptain = obj.isCaptain === true || obj.captain === true || obj.is_captain === true;
      flagKeeper =
        obj.isKeeper === true ||
        obj.is_keeper === true ||
        obj.wicketkeeper === true ||
        obj.wicket_keeper === true;
    }

    if (!rawName) continue;
    const cleaned = cleanPlayerNameAndFlags(rawName);
    if (cleaned.name.length < 2 || cleaned.name.length > 60) continue;
    if (PLACEHOLDER_NAME_RE.test(cleaned.name)) continue;

    const key = cleaned.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      name: cleaned.name,
      role,
      isCaptain: flagCaptain || cleaned.isCaptain,
      isKeeper: flagKeeper || cleaned.isKeeper,
    });

    if (out.length >= 15) break;
  }

  return out;
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Strip ```json ... ``` fences if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    // Fallback: locate outermost {...}
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function parseGroundedLineupOutput(
  rawText: string | null | undefined,
  ctx: {
    matchId: string;
    homeTeamName: string | null;
    awayTeamName: string | null;
    sources: RealMatchCitation[];
    fetchedAt: string;
  }
): RealMatchGroundedLineupResponse {
  const sources = dedupeCitations(ctx.sources);
  const parsed = rawText ? extractJsonObject(rawText) : null;

  if (!parsed) {
    return {
      matchId: ctx.matchId,
      status: 'unconfirmed',
      toss: null,
      homeTeamName: ctx.homeTeamName,
      awayTeamName: ctx.awayTeamName,
      home: [],
      away: [],
      sources,
      fetchedAt: ctx.fetchedAt,
      cached: false,
      note: 'Google Search did not return a confirmed Playing XI format for this match yet.',
    };
  }

  const confirmedFlag = parsed.confirmed !== false;
  const tossRaw = typeof parsed.toss === 'string' && parsed.toss.trim() ? parsed.toss.trim() : null;
  const toss = tossRaw && !/^(?:null|none|n\/a|unknown|not yet|tbd|tbc)$/i.test(tossRaw) ? tossRaw : null;
  const noteRaw = typeof parsed.note === 'string' && parsed.note.trim() ? parsed.note.trim() : null;

  const homeTeamName =
    typeof parsed.homeTeamName === 'string' && parsed.homeTeamName.trim()
      ? parsed.homeTeamName.trim()
      : ctx.homeTeamName;
  const awayTeamName =
    typeof parsed.awayTeamName === 'string' && parsed.awayTeamName.trim()
      ? parsed.awayTeamName.trim()
      : ctx.awayTeamName;

  const home = confirmedFlag ? normalizeGroundedPlayers(parsed.home) : [];
  const away = confirmedFlag ? normalizeGroundedPlayers(parsed.away) : [];
  const hasPlayers = home.length > 0 || away.length > 0;

  if (!hasPlayers) {
    return {
      matchId: ctx.matchId,
      status: 'unconfirmed',
      toss,
      homeTeamName,
      awayTeamName,
      home: [],
      away: [],
      sources,
      fetchedAt: ctx.fetchedAt,
      cached: false,
      note: noteRaw ?? 'Official Playing XI could not be confirmed from live web sources yet.',
    };
  }

  return {
    matchId: ctx.matchId,
    status: 'verified',
    toss,
    homeTeamName,
    awayTeamName,
    home,
    away,
    sources,
    fetchedAt: ctx.fetchedAt,
    cached: false,
    note: noteRaw,
  };
}
