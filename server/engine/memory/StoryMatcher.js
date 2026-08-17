/**
 * AFIE StoryMatcher
 *
 * Determines whether a new FKO belongs to an existing story
 * (UPDATE) or is a new story (CREATE).
 *
 * THREE-TIER MATCHING — ordered by cost:
 *
 *   Tier 1 — Fast heuristic (no AI, < 1ms)
 *     Strong signals that immediately confirm a match:
 *     - Exact symbol set overlap + shared macro theme
 *     - High title similarity (≥ 0.70) with any symbol overlap
 *     These produce an immediate decision without scoring.
 *
 *   Tier 2 — Weighted multi-signal scoring (no AI, < 5ms)
 *     Combines four signals with different weights:
 *       40%  Asset symbol overlap
 *       25%  Macro theme / narrative category match
 *       20%  Title / keyword similarity
 *       15%  Institution + country name overlap
 *     Scores ≥ 0.60 → UPDATE.  Scores < 0.30 → CREATE.
 *
 *   Tier 3 — AI tiebreaker (AI call, ~1s, only when uncertain)
 *     Invoked only when Tier 2 score falls in [0.30, 0.60).
 *     Uses claude-haiku (fast, cheap) to answer a single yes/no question:
 *     "Are these two items describing the same developing macro story?"
 *     The AI response overrides the heuristic score.
 *
 * Design principle:
 *   Two articles with different headlines but describing the same
 *   macroeconomic event must match. Title similarity alone cannot
 *   achieve this — a Fed rate decision reported by Reuters and Bloomberg
 *   will share symbols (USDJPY, NAS100) and themes (monetary_policy)
 *   but may share few headline words.
 */

import { loadAllStories }  from './StoryStore.js';
import { Logger }          from '../core/Logger.js';

const logger = new Logger('StoryMatcher');

// Tier 2 thresholds
const MATCH_THRESHOLD    = 0.60;   // ≥ this → UPDATE
const UNCERTAIN_LOW      = 0.30;   // < this → CREATE without AI
const UNCERTAIN_HIGH     = 0.60;   // ≥ this → UPDATE without AI
// Stories older than this are not candidate matches
const MATCH_WINDOW_HOURS = 96;

// Tier 2 signal weights (must sum to 1.0)
const W_SYMBOLS   = 0.40;
const W_THEME     = 0.25;
const W_TITLE     = 0.20;
const W_ENTITIES  = 0.15;

/**
 * @typedef {Object} MatchResult
 * @property {'create_new'|'update_existing'} decision
 * @property {Object|null} matchedStory
 * @property {number}      matchScore
 * @property {string}      matchReason
 * @property {'tier1'|'tier2'|'tier3'} matchTier
 */

/**
 * @param {import('../pass1/FactExtractor.js').FactualKnowledgeObject} fko
 * @returns {Promise<MatchResult>}
 */
export async function findMatchingStory(fko, router = null) {
  const allStories = await loadAllStories();
  const cutoff     = Date.now() - MATCH_WINDOW_HOURS * 3_600_000;

  const candidates = allStories.filter(s =>
    new Date(s.updatedAt).getTime() > cutoff &&
    !['resolved', 'cancelled'].includes(s.status)
  );

  if (candidates.length === 0) {
    return noMatch('No recent stories in store.', 0, 'tier1');
  }

  const fkoMeta = extractFKOMeta(fko);

  // ── Tier 1: Fast heuristic ─────────────────────────────────────────────────
  for (const story of candidates) {
    const storyMeta = extractStoryMeta(story);
    const tier1 = checkTier1(fkoMeta, storyMeta);
    if (tier1.hit) {
      logger.info(`  [Tier 1] MATCH "${story.slug}" — ${tier1.reason}`);
      return {
        decision:    'update_existing',
        matchedStory: story,
        matchScore:  tier1.score,
        matchReason: `[Tier 1] ${tier1.reason}`,
        matchTier:   'tier1',
      };
    }
  }

  // ── Tier 2: Weighted multi-signal scoring ──────────────────────────────────
  let bestStory  = null;
  let bestScore  = 0;
  let bestDetail = '';

  for (const story of candidates) {
    const storyMeta = extractStoryMeta(story);
    const { score, detail } = scoreTier2(fkoMeta, storyMeta);

    if (score > bestScore) {
      bestScore  = score;
      bestStory  = story;
      bestDetail = detail;
    }
  }

  if (bestScore >= UNCERTAIN_HIGH) {
    logger.info(`  [Tier 2] MATCH "${bestStory.slug}" (score: ${bestScore.toFixed(2)}) — ${bestDetail}`);
    return {
      decision:    'update_existing',
      matchedStory: bestStory,
      matchScore:  bestScore,
      matchReason: `[Tier 2] ${bestDetail}`,
      matchTier:   'tier2',
    };
  }

  if (bestScore < UNCERTAIN_LOW || !bestStory) {
    logger.debug(`  [Tier 2] CREATE NEW (best score: ${bestScore.toFixed(2)})`);
    return noMatch(`Best score ${bestScore.toFixed(2)} below uncertain zone`, bestScore, 'tier2');
  }

  // ── Tier 3: AI tiebreaker ──────────────────────────────────────────────────
  logger.info(`  [Tier 3] Uncertain zone (${bestScore.toFixed(2)}) — invoking AI tiebreaker for "${bestStory.slug}"`);
  const aiDecision = await aiTiebreaker(fko, bestStory, router);

  if (aiDecision.isMatch) {
    logger.info(`  [Tier 3] AI: MATCH — ${aiDecision.reason}`);
    return {
      decision:    'update_existing',
      matchedStory: bestStory,
      matchScore:  bestScore,
      matchReason: `[Tier 3/AI] ${aiDecision.reason}`,
      matchTier:   'tier3',
    };
  }

  logger.info(`  [Tier 3] AI: NEW STORY — ${aiDecision.reason}`);
  return noMatch(`[Tier 3/AI] ${aiDecision.reason}`, bestScore, 'tier3');
}

// ─── Tier 1: Fast heuristics ──────────────────────────────────────────────────

function checkTier1(fkoMeta, storyMeta) {
  // Strong signal 1: Identical dominant symbol + same macro theme
  if (fkoMeta.symbols.size > 0 && storyMeta.symbols.size > 0) {
    const symbolIntersect = [...fkoMeta.symbols].filter(s => storyMeta.symbols.has(s));
    const themeMatch = fkoMeta.theme && storyMeta.theme &&
      fkoMeta.theme === storyMeta.theme;

    if (symbolIntersect.length >= 2 && themeMatch) {
      return {
        hit: true,
        score: 0.92,
        reason: `${symbolIntersect.length} shared symbols + matching theme "${fkoMeta.theme}"`,
      };
    }
  }

  // Strong signal 2: High title similarity with any symbol overlap
  const titleSim = jaccardSimilarity(fkoMeta.titleTerms, storyMeta.titleTerms);
  const hasSymbolOverlap = [...fkoMeta.symbols].some(s => storyMeta.symbols.has(s));
  if (titleSim >= 0.70 && hasSymbolOverlap) {
    return {
      hit: true,
      score: 0.88,
      reason: `Title similarity ${(titleSim * 100).toFixed(0)}% + symbol overlap`,
    };
  }

  // Strong signal 3: Same institution explicitly mentioned + same symbol
  if (fkoMeta.institutions.size > 0 && storyMeta.institutions.size > 0) {
    const instIntersect = [...fkoMeta.institutions].filter(i => storyMeta.institutions.has(i));
    const symOverlap    = [...fkoMeta.symbols].filter(s => storyMeta.symbols.has(s));
    if (instIntersect.length >= 1 && symOverlap.length >= 1) {
      return {
        hit: true,
        score: 0.85,
        reason: `Shared institution "${instIntersect[0]}" + shared symbol "${symOverlap[0]}"`,
      };
    }
  }

  return { hit: false };
}

// ─── Tier 2: Weighted scoring ─────────────────────────────────────────────────

function scoreTier2(fkoMeta, storyMeta) {
  const symbolScore = jaccard(fkoMeta.symbols, storyMeta.symbols);
  const themeScore  = (fkoMeta.theme && storyMeta.theme && fkoMeta.theme === storyMeta.theme) ? 1.0
                    : (fkoMeta.theme && storyMeta.theme &&
                       fkoMeta.themeGroup === storyMeta.themeGroup) ? 0.5
                    : 0;
  const titleScore  = jaccardSimilarity(fkoMeta.titleTerms, storyMeta.titleTerms);
  const entityScore = jaccard(
    new Set([...fkoMeta.institutions, ...fkoMeta.countries]),
    new Set([...storyMeta.institutions, ...storyMeta.countries])
  );

  const score  = (symbolScore * W_SYMBOLS) + (themeScore * W_THEME) +
                 (titleScore  * W_TITLE)   + (entityScore * W_ENTITIES);

  const detail = `symbols:${(symbolScore*100).toFixed(0)}% theme:${(themeScore*100).toFixed(0)}% title:${(titleScore*100).toFixed(0)}% entities:${(entityScore*100).toFixed(0)}%`;

  return { score, detail };
}

// ─── Tier 3: AI tiebreaker ────────────────────────────────────────────────────

async function aiTiebreaker(fko, candidate, router) {
  if (!router) {
    logger.warn('No router available for AI tiebreaker — defaulting to CREATE NEW');
    return { isMatch: false, reason: 'Router not available for tiebreaker' };
  }
  const systemPrompt = `
You are a financial story continuity classifier.
Your only job is to decide whether a new intelligence item is a continuation of an existing story.
Answer with a JSON object: { "isMatch": true/false, "reason": "one sentence explanation" }
Return ONLY the JSON. No preamble.
`.trim();

  const userPrompt = `
EXISTING STORY:
Title: ${candidate.title}
Summary: ${candidate.executiveSummary || ''}
Status: ${candidate.status}
Assets: ${(candidate.affectedAssets || []).map(a => a.symbol).join(', ')}
Macro theme: ${candidate.macroNarrativeContribution?.theme || 'unknown'}

NEW INTELLIGENCE ITEM:
Headline: ${fko.representativeHeadline}
Assets mentioned: ${(fko.candidateSymbols || []).join(', ')}
Facts: ${(fko.facts || []).slice(0, 3).map(f => f.factText).join(' | ')}

Question: Is the new item describing the same ongoing macroeconomic story as the existing story, 
or is it a genuinely different event that warrants a new story entry?
`.trim();

  try {
    const result = await router.call({
      role:           'fast',
      systemPrompt,
      userPrompt,
      maxTokens:      150,
      temperature:    0.1,
      responseFormat: 'json',
    });
    return {
      isMatch: !!result.isMatch,
      reason:  result.reason || (result.isMatch ? 'AI confirmed continuation' : 'AI determined new story'),
    };
  } catch (err) {
    logger.warn('AI tiebreaker failed:', err.message, '— defaulting to CREATE NEW');
    return { isMatch: false, reason: `AI tiebreaker error: ${err.message}` };
  }
}

// ─── Meta extraction ──────────────────────────────────────────────────────────

function extractFKOMeta(fko) {
  const allText = [
    fko.representativeHeadline,
    ...(fko.facts || []).map(f => f.factText),
  ].join(' ');

  // Derive macro theme from fact categories
  const categories  = (fko.facts || []).map(f => f.category).filter(Boolean);
  const { theme, group } = inferTheme(categories, allText);

  return {
    symbols:      new Set(fko.candidateSymbols || []),
    titleTerms:   tokenise(fko.representativeHeadline),
    institutions: extractInstitutions(allText),
    countries:    extractCountries(allText),
    theme,
    themeGroup:   group,
  };
}

function extractStoryMeta(story) {
  const allText = [
    story.title,
    story.executiveSummary || '',
    ...(story.pass1?.facts || []).map(f => f.factText),
  ].join(' ');

  const categories = (story.pass1?.facts || []).map(f => f.category).filter(Boolean);
  const { theme, group } = inferTheme(
    categories,
    allText,
    story.macroNarrativeContribution?.theme
  );

  return {
    symbols:      new Set((story.affectedAssets || []).map(a => a.symbol)),
    titleTerms:   tokenise(story.title),
    institutions: extractInstitutions(allText),
    countries:    extractCountries(allText),
    theme,
    themeGroup:   group,
  };
}

// ─── Theme inference ──────────────────────────────────────────────────────────

const THEME_MAP = {
  interest_rate_decision:  { theme: 'monetary_policy',    group: 'macro' },
  central_bank_speech:     { theme: 'monetary_policy',    group: 'macro' },
  inflation_data:          { theme: 'inflation',          group: 'macro' },
  employment_data:         { theme: 'labour_market',      group: 'macro' },
  gdp_data:                { theme: 'economic_growth',    group: 'macro' },
  trade_agreement:         { theme: 'trade_policy',       group: 'geopolitical' },
  tariff_announcement:     { theme: 'trade_policy',       group: 'geopolitical' },
  geopolitical_event:      { theme: 'geopolitics',        group: 'geopolitical' },
  regulation:              { theme: 'regulation',         group: 'regulatory' },
  commodity_supply:        { theme: 'commodities',        group: 'commodity' },
  corporate_announcement:  { theme: 'corporate',          group: 'corporate' },
  economic_release:        { theme: 'economic_data',      group: 'macro' },
  government_policy:       { theme: 'fiscal_policy',      group: 'macro' },
};

function inferTheme(categories, text, existingTheme) {
  // Use the existing story's theme if available
  if (existingTheme) {
    const group = Object.values(THEME_MAP).find(v => v.theme === existingTheme)?.group || 'other';
    return { theme: existingTheme, group };
  }

  // Find the most common category in the facts
  const counts = {};
  for (const cat of categories) {
    counts[cat] = (counts[cat] || 0) + 1;
  }
  const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];

  if (dominant && THEME_MAP[dominant]) {
    return THEME_MAP[dominant];
  }

  // Text keyword fallback
  const t = text.toLowerCase();
  if (t.includes('federal reserve') || t.includes('interest rate') || t.includes('fomc')) {
    return { theme: 'monetary_policy', group: 'macro' };
  }
  if (t.includes('tariff') || t.includes('trade war') || t.includes('trade deal')) {
    return { theme: 'trade_policy', group: 'geopolitical' };
  }
  if (t.includes('inflation') || t.includes('cpi') || t.includes('pce')) {
    return { theme: 'inflation', group: 'macro' };
  }
  if (t.includes('employment') || t.includes('nonfarm') || t.includes('unemployment')) {
    return { theme: 'labour_market', group: 'macro' };
  }
  if (t.includes('bitcoin') || t.includes('crypto') || t.includes('ethereum')) {
    return { theme: 'crypto_markets', group: 'crypto' };
  }

  return { theme: null, group: 'other' };
}

// ─── Entity extraction ────────────────────────────────────────────────────────

const INSTITUTIONS = new Set([
  'federal reserve', 'fed', 'fomc', 'ecb', 'european central bank',
  'bank of england', 'bank of japan', 'boj', 'boe', 'rba', 'pboc',
  'imf', 'world bank', 'treasury', 'sec', 'cftc', 'bis',
  'opec', 'white house', 'congress', 'senate', 'parliament',
  'jp morgan', 'goldman sachs', 'blackrock', 'citadel',
]);

const COUNTRIES = new Set([
  'us', 'usa', 'united states', 'china', 'japan', 'germany', 'uk',
  'united kingdom', 'france', 'russia', 'india', 'brazil',
  'europe', 'eu', 'european union', 'australia', 'canada', 'switzerland',
]);

function extractInstitutions(text) {
  const t = text.toLowerCase();
  return new Set([...INSTITUTIONS].filter(inst => t.includes(inst)));
}

function extractCountries(text) {
  const t = text.toLowerCase();
  return new Set([...COUNTRIES].filter(c => t.includes(c)));
}

// ─── Text utilities ───────────────────────────────────────────────────────────

const STOP = new Set([
  'the','a','an','and','or','in','on','at','to','for','of','by',
  'is','are','was','were','be','have','has','had','will','would','could',
  'said','says','new','market','markets','rate','rates','amid','after',
  'over','amid','amid','its','their','this','that','with','from',
]);

function tokenise(text) {
  return new Set(
    (text || '').toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !STOP.has(w))
  );
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  const intersection = [...setA].filter(x => setB.has(x)).length;
  const union        = new Set([...setA, ...setB]).size;
  return intersection / union;
}

function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  const intersection = [...setA].filter(x => setB.has(x)).length;
  const union        = new Set([...setA, ...setB]).size;
  return intersection / union;
}

function noMatch(reason, score, tier) {
  return { decision: 'create_new', matchedStory: null, matchScore: score, matchReason: reason, matchTier: tier };
}
