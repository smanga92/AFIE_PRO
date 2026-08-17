/**
 * AFIE AIProviderRegistry (V2B)
 *
 * Routes all V2B AI calls through the same IntelligenceRouter that the main
 * pipeline (Pass1, Pass2, MorningBrief) uses. This means:
 *
 *   - One source of truth: Admin Panel → admin-config.json → IntelligenceRouter
 *   - V2B enrichment honours the same active provider the user configured
 *   - Local/Groq/Ollama/any OpenAI-compat endpoint works automatically
 *   - No separate providers.config.js needed for V2B
 *
 * The router is injected at startup by EvidenceEnrichmentOrchestrator,
 * which receives it from runner.js (same router instance as Pass1/Pass2).
 */

import { Logger }   from '../../server/engine/core/Logger.js';
import { EventBus } from '../../server/engine/core/EventBus.js';

const logger = new Logger('AIProviderRegistry');

// The shared IntelligenceRouter instance — injected once at startup by
// EvidenceEnrichmentOrchestrator.setRouter(router)
let _router = null;

/**
 * Inject the IntelligenceRouter instance.
 * Called by EvidenceEnrichmentOrchestrator before any enrichment runs.
 *
 * @param {import('../../server/engine/intelligence/IntelligenceRouter.js').IntelligenceRouter} router
 */
export function setRouter(router) {
  _router = router;
  // AFIE-010: router.providerId is the correct property; activeId does not exist
  logger.info(`Router injected — active provider: ${router?.providerId ?? 'unknown'}`);
}

/**
 * Main dispatch entry point for all V2B AI calls.
 * Delegates to IntelligenceRouter so V2B always uses the same provider
 * as the rest of the pipeline.
 *
 * @param {Object} request
 * @param {string} request.systemPrompt
 * @param {string} request.userPrompt
 * @param {number} [request.maxTokens]
 * @param {number} [request.temperature]
 * @param {'text'|'json'} [request.responseFormat]
 * @param {Object} [options]
 * @param {string} [options.context]  - label for logging (e.g. 'reanalysis', 'evidence')
 * @returns {Promise<{ text: string|Object, model: string, providerId: string }>}
 */
export async function dispatchAICall(request, options = {}) {
  if (!_router) {
    throw new Error(
      'AIProviderRegistry: router not initialised. ' +
      'EvidenceEnrichmentOrchestrator.setRouter() must be called before any AI calls.'
    );
  }

  // B5-G1: providerOverrideId is accepted by this function's interface but the
  // current IntelligenceRouter has no per-call provider-switch mechanism.
  // Log a warning so the operator can see this is not silently honoured,
  // rather than allowing the call to proceed on the wrong provider without notice.
  // A future Batch may implement per-call provider switching in IntelligenceRouter.
  if (options.providerOverrideId && options.providerOverrideId !== _router.providerId) {
    logger.warn(
      `dispatchAICall: providerOverrideId "${options.providerOverrideId}" requested but ` +
      `IntelligenceRouter does not support per-call provider switching. ` +
      `Call will proceed on active provider "${_router.providerId}".`
    );
  }

  const context  = options.context ?? 'v2b';
  const startMs  = Date.now();

  try {
    // AFIE-010: use callWithProvenance() instead of call() so the returned
    // object always contains the actual providerId and model that served
    // the request — not undefined fields read from a raw string result.
    const { result, providerId, model } = await _router.callWithProvenance({
      systemPrompt: request.systemPrompt,
      userPrompt:   request.userPrompt,
      maxTokens:    request.maxTokens,
      temperature:  request.temperature,
      responseFormat: request.responseFormat,
    });

    EventBus.emit('ai:call:complete', {
      providerId,
      model,
      inputTokens:  0, // token counts not available via callWithProvenance path
      outputTokens: 0,
      durationMs:   Date.now() - startMs,
      context,
    });

    // Return the structured provenance object that callers (ReanalysisEngine etc.) expect
    return { text: result, model, providerId };

  } catch (err) {
    EventBus.emit('ai:call:error', {
      providerId: _router?.providerId ?? 'unknown', // AFIE-010: was _router?.activeId
      error:      err.message,
      durationMs: Date.now() - startMs,
      context,
    });
    throw err;
  }
}

/**
 * Returns current provider info — used by diagnostics.
 * AFIE-010: uses router.providerId (the actual property); activeId does not exist.
 */
export function getActiveProviderInfo() {
  if (!_router) return null;
  return {
    id:   _router.providerId,
    name: _router.providerId, // router has no separate display name; providerId is the canonical id
  };
}
