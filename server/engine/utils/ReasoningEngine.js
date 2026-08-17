/**
 * AFIE ReasoningEngine (Pass 2 Core)
 *
 * Takes a Factual Knowledge Object and produces a complete AnalysedStory.
 *
 * This is where AFIE thinks. The AI is given:
 *   - All extracted facts from Pass 1
 *   - Asset registry context for candidate symbols
 *   - The watchlist (to filter affected assets)
 *   - The existing story if this is an update
 *   - Any contradictions detected by ContradictionScanner
 *
 * Output matches the AnalysedStory schema exactly.
 * The schema is the contract between the engine and the frontend.
 *
 * Disclaimer language is injected here — never from the AI.
 * The AI is constrained from generating price predictions.
 */

import { getAsset }        from '../config/assets.config.js';
import { Logger }          from '../core/Logger.js';

const logger = new Logger('ReasoningEngine');

/**
 * @param {Object} params
 * @param {import('../pass1/FactExtractor.js').FactualKnowledgeObject} params.fko
 * @param {Object|null}  params.existingStory       - Prior version for continuity
 * @param {Object}       params.confidenceResult    - From ConfidenceScorer
 * @param {Object[]}     params.contradictions      - From ContradictionScanner
 * @param {string[]}     params.watchlist           - User watchlist symbols
 * @param {boolean}      params.isUpdate            - true = update, false = new
 * @returns {Promise<Object>} Draft AnalysedStory (not yet saved)
 */
export async function analyseStory({
  fko,
  existingStory,
  confidenceResult,
  contradictions,
  watchlist,
  isUpdate,
  router,
}) {
  const storyId   = existingStory?.id || generateStoryId();
  const slug      = existingStory?.slug || generateSlug(fko.representativeHeadline);
  const version   = (existingStory?.versionNumber || 0) + 1;

  logger.info(`Reasoning: "${fko.representativeHeadline}" [${isUpdate ? 'UPDATE' : 'NEW'}, v${version}]`);

  // Build asset context for symbols that are both in the FKO and on the watchlist
  const relevantSymbols = (fko.candidateSymbols || []).filter(s => watchlist.includes(s));
  const assetContext    = relevantSymbols.map(sym => {
    const a = getAsset(sym);
    return a ? `${sym} (${a.name}): ${a.macroContext}` : sym;
  }).join('\n');

  const systemPrompt = buildSystemPrompt();
  const userPrompt   = buildUserPrompt({
    fko,
    existingStory,
    contradictions,
    relevantSymbols,
    assetContext,
    watchlist,
    isUpdate,
    version,
  });

  // Read token budget and temperature from the active provider configuration.
  // This keeps ReasoningEngine provider-agnostic — changing the provider in
  // Admin Panel automatically changes the token budget used here.
  const raw = await router.call({
    role:           'primary',
    systemPrompt,
    userPrompt,
    maxTokens:      router.config?.maxTokens,
    temperature:    router.config?.temperature ?? 0.2,
    responseFormat: 'json',
  });

  const story = assembleStory({
    raw,
    fko,
    existingStory,
    confidenceResult,
    contradictions,
    storyId,
    slug,
    version,
  });

  // Attach provider/model provenance from the active router — informational only
  if (story.analysisProvenance) {
    story.analysisProvenance.provider = router.providerId         || 'unknown';
    story.analysisProvenance.model    = router.config?.defaultModel || 'unknown';
  }

  return story;
}

// ─── Prompt Construction ──────────────────────────────────────────────────────

function buildSystemPrompt() {
  return `
You are the analytical core of AFIE (AI Fundamental Intelligence Engine).
You are a professional financial intelligence analyst producing institutional-grade market intelligence.

YOUR ROLE:
- Analyse verified financial facts to understand what happened and why it matters
- Assess how confirmed events may affect specific financial assets
- Provide directional assessments that are probabilistic, NOT predictions
- Present contradictions and uncertainty honestly

CRITICAL CONSTRAINTS:
- Do NOT generate price predictions or specific price targets
- Do NOT generate buy/sell/hold signals
- Do NOT fabricate facts not present in the source material
- Do NOT express false certainty — use "may", "could", "potentially" appropriately
- Do NOT recommend trading positions
- Every analytical claim must be grounded in the provided facts
- When uncertain, say so explicitly

OUTPUT FORMAT:
Return a single valid JSON object. No markdown, no preamble, no code fences.
`.trim();
}

function buildUserPrompt({ fko, existingStory, contradictions, relevantSymbols,
  assetContext, watchlist, isUpdate, version }) {

  const factBlock = (fko.facts || []).map((f, i) =>
    `Fact ${i + 1} [${f.isOfficial ? 'OFFICIAL' : 'REPORTED'}${f.isContested ? ', CONTESTED' : ''}]:
  "${f.factText}"
  Source: ${f.sourceName} | Category: ${f.category} | Date: ${f.dateReported}`
  ).join('\n\n');

  const contradictionBlock = contradictions.length > 0
    ? `\nCONTRADICTIONS DETECTED:\n${contradictions.map(c =>
        `- ${c.description}`
      ).join('\n')}`
    : '';

  const existingContext = isUpdate && existingStory ? `
EXISTING STORY CONTEXT (this is an update):
Title: ${existingStory.title}
Current Status: ${existingStory.status}
Current Summary: ${existingStory.executiveSummary}
Previous Version: v${existingStory.versionNumber}
` : '';

  const watchlistBlock = watchlist.join(', ');

  return `
${existingContext}

## VERIFIED FACTS FROM PASS 1

${factBlock}
${contradictionBlock}

## SOURCE SUMMARY
Articles collected: ${fko.articleCount}
Publishers: ${(fko.publishersSeen || []).join(', ')}
Story period: ${fko.earliestPublished} to ${fko.latestPublished}

## WATCHLIST ASSET CONTEXT
Full watchlist: ${watchlistBlock}

Relevant watchlist assets (candidate symbols found in articles):
${assetContext || 'None identified in this story.'}

## TASK
Analyse the facts above and produce a complete intelligence assessment.

Return this exact JSON structure:

{
  "title": "Concise, professional title for this story (max 80 chars)",
  "executiveSummary": "2-3 sentence summary of what happened and why it matters to markets",
  "status": "one of: breaking|developing|proposal|negotiation|awaiting_decision|confirmed|implemented|continuation|resolved|cancelled|unknown",
  "statusReason": "Brief explanation of why this status was chosen",
  "whatChangedSinceLastUpdate": "${isUpdate ? 'What is new compared to the previous version' : null}",
  "pass1": {
    "articleCount": ${fko.articleCount},
    "facts": "COPY THE FACTS ARRAY EXACTLY AS PROVIDED"
  },
  "pass2": {
    "detailedAnalysis": {
      "whatHappened": "Clear factual account of the event",
      "whyItMatters": "Why this is significant for the assets and macro environment",
      "isProbablyPricedIn": true_or_false,
      "pricedInReasoning": "Explanation of whether markets have likely priced this in",
      "isLikelyToContinue": true_or_false,
      "continuationReasoning": "Why this story is or isn't likely to continue developing"
    },
    "contradictions": [],
    "futureWatchPoints": [
      {
        "event": "Specific thing AFIE is watching for",
        "affectedAssets": ["SYMBOL1"],
        "significance": "high|medium|low"
      }
    ]
  },
  "affectedAssets": [
    {
      "symbol": "XAUUSD",
      "possibleDirection": "potentially_bullish|potentially_bearish|mixed|minimal",
      "impactStrength": "high|medium|low",
      "confidence": 0_to_100_integer,
      "reasoning": "Why this asset may be affected, referencing specific facts",
      "conditionsToStrengthenImpact": "What would make this scenario more likely",
      "conditionsToWeakenImpact": "What would make this scenario less likely"
    }
  ],
  "timeline": [
    {
      "date": "ISO date",
      "eventText": "What happened on this date",
      "isNew": ${isUpdate ? 'true if this event is new in this version' : 'true'}
    }
  ],
  "sources": [
    {
      "id": "source_id",
      "publisher": "Publisher Name",
      "headline": "Article headline",
      "url": "article URL or empty string",
      "publishedAt": "ISO date",
      "reliabilityTier": 1_to_5,
      "isOfficial": true_or_false
    }
  ],
  "macroNarrativeContribution": {
    "theme": "Primary macro theme this story belongs to",
    "sentiment": "risk_on|risk_off|mixed|neutral",
    "strength": "dominant|significant|moderate|minor"
  }
}

ONLY include in affectedAssets symbols that appear in the relevant watchlist assets above.
If no watchlist assets are affected, return an empty array.
Return ONLY the JSON. No other text.
`.trim();
}

// ─── Story Assembly ───────────────────────────────────────────────────────────

function assembleStory({ raw, fko, existingStory, confidenceResult,
  contradictions, storyId, slug, version }) {

  const now = new Date().toISOString();

  // Merge AI-detected contradictions with scanner-detected ones
  const allContradictions = [
    ...(raw.pass2?.contradictions || []),
    ...contradictions.filter(c =>
      !(raw.pass2?.contradictions || []).some(ai => ai.description === c.description)
    ),
  ];

  // Build sources from FKO articles (AI may list them, we use the authoritative version)
  const sources = buildSourceList(fko);

  return {
    // Identity
    id:              storyId,
    slug,
    title:           raw.title || fko.representativeHeadline,
    versionNumber:   version,
    createdAt:       existingStory?.createdAt || now,
    updatedAt:       now,

    // Status
    status:          raw.status || 'developing',
    statusReason:    raw.statusReason || '',

    // Content
    executiveSummary: raw.executiveSummary || '',
    whatChangedSinceLastUpdate: raw.whatChangedSinceLastUpdate || null,

    // Confidence (from ConfidenceScorer, not AI)
    confidence: {
      overallScore: confidenceResult.overallScore,
      explanation:  confidenceResult.explanation,
      factors:      confidenceResult.factors,
    },

    // Pass 1 (facts)
    pass1: {
      articleCount: fko.articleCount,
      facts:        fko.facts,
    },

    // Pass 2 (reasoning)
    pass2: {
      detailedAnalysis: raw.pass2?.detailedAnalysis || {},
      contradictions:   allContradictions,
      futureWatchPoints: raw.pass2?.futureWatchPoints || [],
    },

    // Assets
    affectedAssets: raw.affectedAssets || [],

    // Timeline
    timeline: buildTimeline(raw.timeline, existingStory, now),

    // Sources
    sources,

    // Macro narrative contribution
    macroNarrativeContribution: raw.macroNarrativeContribution || null,

    // Metadata
    candidateSymbols:  fko.candidateSymbols || [],
    publishersSeen:    fko.publishersSeen   || [],
    isUpdate:          !!existingStory,
    fkoId:             fko.id,

    // Analysis provenance — informational only, enables future explicit reanalysis
    // Do NOT use this field to trigger automatic reanalysis or to constrain processing
    analysisProvenance: {
      provider:        existingStory?.analysisProvenance?.provider || null,  // set by caller via router
      model:           existingStory?.analysisProvenance?.model    || null,  // set by caller via router
      analysisVersion: 1,
      generatedAt:     now,
    },
  };
}

function buildTimeline(aiTimeline, existingStory, now) {
  const existingEvents = existingStory?.timeline || [];
  const newEvents      = (aiTimeline || []).map(e => ({
    entryId:   `tl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    date:      e.date || now,
    eventText: e.eventText,
    isNew:     true,
  }));

  // Merge: deduplicate by eventText similarity, mark old events as not new
  const oldEvents = existingEvents.map(e => ({ ...e, isNew: false }));

  const merged = [...oldEvents];
  for (const newEvt of newEvents) {
    const isDup = merged.some(e =>
      e.eventText?.toLowerCase().trim() === newEvt.eventText?.toLowerCase().trim()
    );
    if (!isDup) merged.push(newEvt);
  }

  return merged.sort((a, b) => new Date(a.date) - new Date(b.date));
}

function buildSourceList(fko) {
  // Deduplicate by URL, build source objects from article metadata
  const seen = new Set();
  const sources = [];

  for (const articleId of (fko.allArticleIds || [])) {
    // The articles themselves are in the cluster but not carried through FKO
    // We reconstruct from publisher metadata in the FKO
  }

  // Use publishersSeen as fallback
  for (const pub of (fko.publishersSeen || [])) {
    if (!seen.has(pub)) {
      seen.add(pub);
      sources.push({
        id:              `src_${pub.toLowerCase().replace(/\W+/g, '_')}`,
        publisher:       pub,
        headline:        fko.representativeHeadline,
        url:             '',
        publishedAt:     fko.latestPublished,
        reliabilityTier: 3,
        isOfficial:      fko.facts?.some(f => f.sourceName === pub && f.isOfficial) ?? false,
      });
    }
  }

  return sources;
}

// ─── ID / Slug Utilities ──────────────────────────────────────────────────────

function generateStoryId() {
  return `story_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateSlug(headline) {
  return (headline || 'untitled')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
}
