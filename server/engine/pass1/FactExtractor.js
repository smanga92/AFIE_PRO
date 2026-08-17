/**
 * AFIE FactExtractor (Pass 1, Stage 5)
 *
 * Uses AI to extract structured facts from each story cluster.
 * Produces Factual Knowledge Objects (FKOs) — the output of Pass 1.
 *
 * One FKO is produced per story cluster.
 * Each FKO contains verified facts, candidate asset symbols,
 * publisher metadata, and article IDs.
 *
 * The AI is constrained to extract only what is stated in the articles.
 * It does NOT analyse, predict, or reason about market implications.
 * That is Pass 2's job.
 *
 * @typedef {Object} Fact
 * @property {string}  id
 * @property {string}  factText
 * @property {string}  category
 * @property {boolean} isOfficial
 * @property {boolean} isContested
 * @property {string}  [contestNote]
 * @property {string}  sourceId
 * @property {string}  sourceName
 * @property {string}  dateReported
 *
 * @typedef {Object} FactualKnowledgeObject
 * @property {string}   id
 * @property {string}   representativeHeadline
 * @property {Fact[]}   facts
 * @property {string[]} candidateSymbols
 * @property {string[]} publishersSeen
 * @property {string[]} allArticleIds
 * @property {number}   articleCount
 * @property {string}   earliestPublished
 * @property {string}   latestPublished
 */

import { Logger }  from '../core/Logger.js';
import { EventBus } from '../core/EventBus.js';
import { getAllSymbols } from '../config/assets.config.js';
import { classifyAndAttach } from '../core/ProviderErrorClassifier.js';

const logger    = new Logger('FactExtractor');
const SYMBOLS   = getAllSymbols();

/**
 * Custom error signalling that the AI provider is paused for this run.
 * Pass1Runner catches this specifically so the runner can handle it
 * gracefully rather than treating it as a generic pipeline failure.
 */
export class ProviderPausedError extends Error {
  /**
   * @param {Object}   providerError   - Classified provider error from ProviderErrorClassifier
   * @param {Object[]} partialFKOs     - FKOs successfully produced before the provider failed
   */
  constructor(providerError, partialFKOs = []) {
    super(`Provider paused: ${providerError.errorClass}`);
    this.name          = 'ProviderPausedError';
    this.providerError = providerError;
    this.partialFKOs   = partialFKOs; // AFIE-002: carry survivors so callers never lose work
  }
}

/**
 * @param {import('./StoryClusterer.js').StoryCluster[]} clusters
 * @param {import('../intelligence/IntelligenceRouter.js').IntelligenceRouter} router
 * @returns {Promise<FactualKnowledgeObject[]>}
 */
export async function extractFacts(clusters, router) {
  const fkos = [];

  // Read pacing and retry config from the active provider.
  // Falls back to safe defaults if the provider config is missing these fields
  // (e.g. an existing admin-config.json written before interCallDelayMs was added).
  const interCallDelayMs = router?.config?.interCallDelayMs ?? 25000;
  const maxRetries       = router?.config?.retryCount       ?? 3;

  if (!router?.config?.interCallDelayMs) {
    logger.warn(`[Stage 5] Provider config missing interCallDelayMs — using fallback ${interCallDelayMs}ms. Update provider config in Admin Panel.`);
  }

  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];

    // Retry loop for rate-limit errors — uses provider-supplied retry interval
    let attempt = 0;
    let lastErr;
    while (attempt <= maxRetries) {
      try {
        const fko = await extractFactsFromCluster(cluster, router);
        if (fko && fko.facts.length > 0) {
          fkos.push(fko);
          logger.info(`  [Stage 5] Cluster ${i + 1}/${clusters.length}: "${cluster.representativeHeadline.slice(0, 60)}" → ${fko.facts.length} facts`);
        } else if (fko) {
          logger.warn(`  [Stage 5] Cluster ${i + 1}/${clusters.length}: "${cluster.representativeHeadline.slice(0, 60)}" → valid response but 0 facts — skipped`);
        }
        lastErr = null;
        break; // success
      } catch (err) {
        lastErr = err;

        // Classify the error to distinguish TPM (retry) from TPD/auth (pause provider)
        const pe = classifyAndAttach(err);

        if (pe.providerPaused) {
          // TPD exhaustion or auth failure during Stage 5.
          // Attach the FKOs already produced so Pass1Runner can recover them.
          // Without this, all work done before this cluster is silently lost.
          logger.error(`Stage 5 stopped: provider paused (${pe.errorClass}) — ${fkos.length} FKO(s) preserved`);
          throw new ProviderPausedError(pe, fkos); // AFIE-002: carry partial results
        }

        if (pe.retryable && attempt < maxRetries) {
          // AFIE-BATCH1-CORRECTION: use the already-classified pe.retryAfterMs so that
          // an HTTP Retry-After header preserved by the adapter (e.g. "Retry-After: 120")
          // is honoured here.  classifyAndAttach() already computed the correct wait time
          // from the header (preferred) or the body text (fallback); calling parseRetryAfterMs
          // again on err.message would bypass the header and under-wait (e.g. 20 s instead
          // of 120 s).  Fall back to interCallDelayMs only when pe.retryAfterMs is absent.
          const backoffMs = pe.retryAfterMs ?? interCallDelayMs;
          logger.warn(`Rate limited on "${cluster.representativeHeadline}" — waiting ${(backoffMs/1000).toFixed(1)}s before retry ${attempt + 1}/${maxRetries}`);
          await new Promise(r => setTimeout(r, backoffMs));
          attempt++;
        } else {
          break; // non-retryable error or retries exhausted
        }
      }
    }

    if (lastErr && !(lastErr instanceof ProviderPausedError)) {
      logger.error(`Fact extraction failed for "${cluster.representativeHeadline}":`, lastErr.message);
      EventBus.emit('pass1:factextraction:error', { headline: cluster.representativeHeadline });
    }

    // Base delay between calls — read from provider config
    if (i < clusters.length - 1) {
      await new Promise(r => setTimeout(r, interCallDelayMs));
    }
  }

  return fkos;
}

async function extractFactsFromCluster(cluster, router) {
  const { articles, representativeHeadline, earliestPublished, latestPublished } = cluster;

  // Build article text block — truncated to manage token budget
  // Keep input tokens small for free-tier compatibility.
  // 4 articles × ~350 tokens each ≈ 1,400 input tokens; leaves room in the TPM budget.
  const articleBlock = articles.slice(0, 4).map((a, i) =>
    `## Article ${i + 1}\nSource: ${a.sourceName} (Tier ${a.reliabilityTier}${a.isOfficial ? ', OFFICIAL' : ''})\nHeadline: ${a.headline}\nPublished: ${a.publishedAt}\nBody: ${(a.body || '').slice(0, 400)}`
  ).join('\n\n---\n\n');

  const systemPrompt = `
You are a fact extraction module. Extract the TOP 5 most important facts from financial news.

RULES:
1. Extract AT MOST 5 facts. Stop at 5 even if more exist.
2. Each factText: ONE sentence, under 20 words. Be concise.
3. Stated facts only — no inference, no predictions, no opinions.
4. isOfficial: true only for central banks, governments, regulators.
5. isContested: true only when sources directly contradict each other on the same claim.

OUTPUT: Return ONLY valid JSON below. No markdown. No code fences. No extra text.
{
  "facts": [
    {
      "id": "f1",
      "factText": "One-sentence fact under 20 words",
      "category": "employment_data|inflation_data|interest_rate_decision|central_bank_speech|gdp_data|trade_agreement|tariff_announcement|geopolitical_event|corporate_announcement|regulation|commodity_supply|economic_release|government_policy|other",
      "isOfficial": false,
      "isContested": false,
      "contestNote": null,
      "sourceId": "source_id_string",
      "sourceName": "Source Name",
      "dateReported": "ISO date string"
    }
  ],
  "candidateSymbols": ["XAUUSD"],
  "storyDescription": "One sentence summary of this story"
}
`.trim();

  const userPrompt = `
WATCHLIST SYMBOLS: ${SYMBOLS.join(', ')}

ARTICLES:
${articleBlock}

Extract the top 5 facts maximum. Each factText must be one sentence under 20 words.
`.trim();

  const response = await router.call({
    role:           'fast',
    systemPrompt,
    userPrompt,
    maxTokens:      1200,  // 5 facts × ~120 tokens + JSON wrapper = well within limit
    temperature:    0.1,
    responseFormat: 'json',
  });

  if (!response || !Array.isArray(response.facts)) {
    logger.warn(`Invalid fact extraction response for "${representativeHeadline}"`);
    return null;
  }

  // Guard: filter out any facts with empty or missing factText (can occur on partial responses)
  response.facts = response.facts.filter(f => f && typeof f.factText === 'string' && f.factText.trim().length > 0);

  const fkoId = `fko_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    id:                    fkoId,
    representativeHeadline,
    facts:                 response.facts.map((f, i) => ({
      id:          f.id || `f${i + 1}`,
      factText:    f.factText,
      category:    f.category || 'other',
      isOfficial:  !!f.isOfficial,
      isContested: !!f.isContested,
      contestNote: f.contestNote || null,
      sourceId:    f.sourceId || articles[0]?.sourceId,
      sourceName:  f.sourceName || articles[0]?.sourceName,
      dateReported: f.dateReported || latestPublished,
    })),
    candidateSymbols:     (response.candidateSymbols || []).filter(s => SYMBOLS.includes(s)),
    publishersSeen:       [...new Set(articles.map(a => a.sourceName))],
    allArticleIds:        articles.map(a => a.id),
    articleCount:         articles.length,
    earliestPublished,
    latestPublished,
  };
}
