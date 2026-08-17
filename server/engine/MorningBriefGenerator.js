/**
 * AFIE MorningBriefGenerator (V2A — Narrative Intelligence)
 *
 * Takes all active AnalysedStory objects and produces a MorningBrief.
 *
 * The brief includes:
 *   - Market sentiment classification
 *   - Executive summary with headline
 *   - Macro narrative with dominant themes
 *   - Market expectations panel
 *   - Stories being monitored (key story refs)
 *   - Watch points across all stories
 *
 * Output matches the MorningBrief schema exactly.
 *
 * AI is used for narrative synthesis only — all story data
 * comes from the AnalysedStory objects (no hallucination risk).
 */

import { Logger }           from './core/Logger.js';
import { EventBus }         from './core/EventBus.js';
import { NARRATIVE_CONFIG } from './config/narrative.config.js';
import { isRateLimitError, parseRetryAfterMs } from './utils/rateLimitUtils.js';
import { classifyAndAttach }                   from './core/ProviderErrorClassifier.js';
import { writeFile, mkdir } from 'fs/promises';
import { join }             from 'path';

const logger = new Logger('MorningBriefGenerator');

/**
 * @param {Object[]} stories    - All active AnalysedStory objects from Pass 2
 * @param {Object}   settings  - From getSettings()
 * @returns {Promise<Object>}   MorningBrief
 */
export async function generateBrief(stories, settings, router) {
  if (!stories || stories.length === 0) {
    logger.warn('No stories available for brief generation. Returning empty brief.');
    return emptyBrief();
  }

  logger.info(`Generating Morning Brief from ${stories.length} stories...`);
  EventBus.emit('brief:start', { storyCount: stories.length });

  const minConfidence = settings.minStoryConfidence || NARRATIVE_CONFIG.brief.minStoryConfidence;
  const windowDays    = settings.recentStoryWindowDays || NARRATIVE_CONFIG.brief.recentWindowDays;
  const cutoff        = new Date(Date.now() - windowDays * 86_400_000).toISOString();

  // Filter to recent, confident stories
  const relevantStories = stories
    .filter(s => s.updatedAt >= cutoff && (s.confidence?.overallScore || 0) >= minConfidence)
    .slice(0, 12); // Cap at 12 for prompt manageability

  if (relevantStories.length === 0) {
    logger.warn('No stories meet confidence/recency threshold for brief.');
    return emptyBrief();
  }

  const storyContext = buildStoryContext(relevantStories);
  const systemPrompt = buildBriefSystemPrompt();
  const userPrompt   = buildBriefUserPrompt(storyContext, settings);

  // Use the active provider's configured token budget.
  // Falls back to NARRATIVE_CONFIG value if provider config is absent.
  const maxTokens  = router.config?.maxTokens  ?? NARRATIVE_CONFIG.ai.maxOutputTokens;
  const temperature = router.config?.temperature ?? NARRATIVE_CONFIG.ai.temperature;
  const interCallDelayMs = router.config?.interCallDelayMs ?? 30000;

  // One retry on rate-limit — the TPM window may have partially recovered
  // after the Pass 2 phase. Does not retry on non-retryable errors.
  let raw;
  try {
    raw = await router.call({
      role:           'primary',
      systemPrompt,
      userPrompt,
      maxTokens,
      temperature,
      responseFormat: 'json',
    });
  } catch (firstErr) {
    // B4-G1: classify before computing backoff — mirrors the FactExtractor pattern.
    // classifyAndAttach() extracts the Retry-After header value (pe.retryAfterMs)
    // preserved by the provider adapter so we honour the actual server wait time
    // rather than re-parsing the message string and potentially under-waiting.
    const pe = classifyAndAttach(firstErr);
    if (pe.retryable) {
      const backoffMs = pe.retryAfterMs ?? interCallDelayMs;
      logger.info(`Morning Brief rate limited; retrying in ${(backoffMs / 1000).toFixed(1)}s`);
      await new Promise(r => setTimeout(r, backoffMs));
      // Re-throw on second failure — runner.js will catch and handle carry-forward
      raw = await router.call({
        role:           'primary',
        systemPrompt,
        userPrompt,
        maxTokens,
        temperature,
        responseFormat: 'json',
      });
    } else {
      throw firstErr; // non-retryable — propagate to runner (pe.retryable was false)
    }
  }

  const brief = assembleBrief(raw, relevantStories);

  // Persist brief to disk
  await saveBrief(brief);

  logger.info(`Brief generated: "${brief.executiveSummary?.headline}" [${brief.sentimentLabel}]`);
  EventBus.emit('brief:complete', { sentimentLabel: brief.sentimentLabel });

  return brief;
}

// ─── Prompt Construction ──────────────────────────────────────────────────────

function buildStoryContext(stories) {
  return stories.map((s, i) => `
Story ${i + 1}: ${s.title}
Status: ${s.status} | Confidence: ${s.confidence?.overallScore ?? '?'}% | Version: v${s.versionNumber}
Summary: ${s.executiveSummary}
Affected Assets: ${(s.affectedAssets || []).map(a => `${a.symbol}(${a.possibleDirection})`).join(', ') || 'None identified'}
Macro contribution: ${s.macroNarrativeContribution?.theme || 'N/A'} — ${s.macroNarrativeContribution?.sentiment || 'N/A'}
Watch points: ${(s.pass2?.futureWatchPoints || []).map(w => w.event).join('; ') || 'None'}
`).join('\n---\n');
}

function buildBriefSystemPrompt() {
  return `
You are AFIE's Narrative Intelligence module (V2A).
You synthesise multiple confirmed financial intelligence stories into a coherent morning briefing.

Your brief must be:
- Factual: based only on the story data provided
- Honest about uncertainty
- Concise and actionable for a professional trader or analyst
- Free of price predictions or trading recommendations

SENTIMENT LABELS (choose one):
risk_on | risk_off | mixed | high_uncertainty | policy_dependent |
awaiting_catalyst | cautiously_constructive | cautiously_defensive

Return a single valid JSON object. No markdown, no code fences.
`.trim();
}

function buildBriefUserPrompt(storyContext, settings) {
  const watchlist = (settings.watchlist || []).join(', ');
  const maxItems  = settings.maxMonitoringItems || NARRATIVE_CONFIG.brief.maxMonitoringItems;
  const maxRisks  = settings.maxNarrativeRisks  || NARRATIVE_CONFIG.brief.maxNarrativeRisks;

  return `
## ACTIVE INTELLIGENCE STORIES

${storyContext}

## USER WATCHLIST
${watchlist}

## TASK
Synthesise the stories above into a Morning Intelligence Brief.

Return this exact JSON:

{
  "sentimentLabel": "one of the sentiment labels above",
  "executiveSummary": {
    "headline": "Single declarative sentence summarising the macro environment",
    "keyThemes": ["Theme 1", "Theme 2", "Theme 3"]
  },
  "macroNarrative": {
    "narrativeBody": "3-4 paragraph narrative explaining the current macro environment, the dominant forces at play, and how they interact. Reference specific stories.",
    "dominantThemes": [
      {
        "theme": "Theme name",
        "strength": "dominant|significant|moderate|minor",
        "description": "Brief explanation"
      }
    ],
    "keyRisks": [
      {
        "risk": "Risk description (max ${maxRisks})",
        "severity": "high|medium|low",
        "affectedAssets": ["SYMBOL"]
      }
    ]
  },
  "marketExpectations": {
    "summary": "What the consensus expects vs what AFIE sees as underpriced/overpriced risks",
    "watchPoints": [
      {
        "event": "Specific upcoming event or data release to watch",
        "affectedAssets": ["SYMBOL"],
        "significance": "high|medium|low",
        "storyContext": "Which story this watch point comes from"
      }
    ]
  },
  "storiesBeingMonitored": [
    {
      "storyId": "story_id_from_context",
      "title": "Story title",
      "status": "status",
      "confidenceScore": 0,
      "keyDevelopment": "What is most important about this story right now",
      "nextCatalyst": "What would cause this story to change status"
    }
  ],
  "assetSentiment": {
    "XAUUSD": "risk_on|risk_off|mixed|neutral",
    "USDJPY": "risk_on|risk_off|mixed|neutral"
  }
}

Limit storiesBeingMonitored to the ${maxItems} most significant stories.
Include assetSentiment only for watchlist symbols that appear in the stories.
Return ONLY the JSON.
`.trim();
}

// ─── Assembly ─────────────────────────────────────────────────────────────────

function assembleBrief(raw, stories) {
  const now = new Date().toISOString();

  // Attach real storyIds to storiesBeingMonitored
  const monitoredWithIds = (raw.storiesBeingMonitored || []).map((m, i) => ({
    ...m,
    storyId: stories[i]?.id || m.storyId,
  }));

  return {
    id:             `brief_${Date.now()}`,
    generatedAt:    now,
    sentimentLabel: raw.sentimentLabel || 'mixed',
    executiveSummary: raw.executiveSummary || { headline: '', keyThemes: [] },
    macroNarrative:   raw.macroNarrative   || { narrativeBody: '', dominantThemes: [], keyRisks: [] },
    marketExpectations: raw.marketExpectations || { summary: '', watchPoints: [] },
    storiesBeingMonitored: monitoredWithIds,
    assetSentiment:  raw.assetSentiment || {},
    storyCount:      stories.length,
  };
}

function emptyBrief() {
  return {
    id:             `brief_${Date.now()}`,
    generatedAt:    new Date().toISOString(),
    sentimentLabel: 'awaiting_catalyst',
    executiveSummary: {
      headline:   'Waiting for first intelligence run...',
      keyThemes:  [],
    },
    macroNarrative: {
      narrativeBody:  '',
      dominantThemes: [],
      keyRisks:       [],
    },
    marketExpectations: { summary: '', watchPoints: [] },
    storiesBeingMonitored: [],
    assetSentiment: {},
    storyCount:     0,
  };
}

// ─── Persistence ──────────────────────────────────────────────────────────────

async function saveBrief(brief) {
  try {
    const dir = NARRATIVE_CONFIG.storage.briefStoreDir;
    await mkdir(dir, { recursive: true });
    const filename = `brief_${new Date().toISOString().slice(0, 10)}.json`;
    await writeFile(join(dir, filename), JSON.stringify(brief, null, 2), 'utf-8');
    logger.debug(`Brief saved: ${filename}`);
  } catch (err) {
    logger.warn('Could not persist brief to disk:', err.message);
  }
}
