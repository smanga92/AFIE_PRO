/**
 * AFIE Pass2Runner
 *
 * Orchestrates Pass 2: transforms FKOs into AnalysedStory objects.
 *
 * For each FKO:
 *   1. StoryMatcher decides CREATE or UPDATE
 *   2. ContradictionScanner finds contested facts
 *   3. ConfidenceScorer computes confidence
 *   4. ReasoningEngine produces the AnalysedStory via AI
 *   5. StatusMachine validates the status transition
 *   6. SchemaValidator checks the output
 *   7. StoryStore persists the result
 *
 * Returns all active stories after this run (updated + unchanged).
 */

import { findMatchingStory }   from '../memory/StoryMatcher.js';
import { loadAllStories, saveStory } from '../memory/StoryStore.js';
import { scanContradictions }  from '../pass1/ContradictionScanner.js';
import { scoreConfidence }     from '../scoring/ConfidenceScorer.js';
import { validateTransition }  from '../scoring/StatusMachine.js';
import { analyseStory }        from '../utils/ReasoningEngine.js';
import { validateOutput }      from '../output/SchemaValidator.js';
import { parseRetryAfterMs }   from '../utils/rateLimitUtils.js';
import { classifyAndAttach }   from '../core/ProviderErrorClassifier.js';
import { enqueueFKOs, markSucceeded, markFailed } from '../core/FKOQueue.js';
import { setPaused }           from '../core/ProviderStateStore.js';
import { markArticleState }    from '../core/ArticleLedger.js';
import { EventBus }            from '../core/EventBus.js';
import { Logger }              from '../core/Logger.js';

const logger = new Logger('Pass2Runner');

/**
 * @param {Object} params
 * @param {import('../pass1/FactExtractor.js').FactualKnowledgeObject[]} params.fkos
 * @param {string[]} params.watchlist
 * @param {boolean}  params.dryRun
 * @returns {Promise<{ stories: Object[], metrics: Object }>}
 */
export async function runPass2({ fkos, pendingFKOs = [], watchlist, dryRun = false, router = null, activeProvider = 'unknown' }) {
  const runId     = `p2_${Date.now()}`;
  const startTime = Date.now();

  logger.info(`=== Pass 2 BEGIN [${runId}] — ${fkos.length} FKOs ===`);
  EventBus.emit('pass2:start', { runId, fkoCount: fkos.length });

  const metrics = {
    runId,
    startedAt:      new Date().toISOString(),
    fkosReceived:   fkos.length,
    pendingFKOs:    pendingFKOs.length,
    newStories:     0,
    updatedStories: 0,
    failedStories:  0,
    skippedStories: 0,
    enqueuedFKOs:   0,
    lostFKOs:       0,      // B2-008-C3: FKOs that failed to persist in the queue
    providerHalted: false, // AFIE-003: set true when setPaused() is called this run
    durationMs:     0,
  };

  const processedIds = new Set();

  // Read pacing and retry config from the active provider.
  // Falls back to conservative defaults if the provider config is missing these fields.
  const interCallDelayMs = router?.config?.interCallDelayMs ?? 4000;
  const maxRetries       = router?.config?.retryCount       ?? 2;

  if (!router?.config?.interCallDelayMs) {
    logger.warn(`Pass 2 provider config missing interCallDelayMs — using fallback ${interCallDelayMs}ms. Update provider config in Admin Panel.`);
  }

  logger.info(`Pass 2 pacing: ${interCallDelayMs}ms between FKOs, up to ${maxRetries} retries per rate-limit error`);
  if (pendingFKOs.length > 0) logger.info(`Processing ${pendingFKOs.length} queued FKO(s) first, then ${fkos.length} new FKO(s)`);

  // Process queued FKOs first (oldest-first), then new FKOs from this run
  const allFKOs    = [...pendingFKOs, ...fkos];
  let   fkoIndex   = 0;
  let   providerHalted = false;

  for (const fko of allFKOs) {
    if (providerHalted) break;

    // Base delay between FKOs — read from provider config, not hardcoded
    if (fkoIndex > 0) await new Promise(r => setTimeout(r, interCallDelayMs));
    fkoIndex++;

    const isFromQueue = !!fko._sourceQueueId;

    try {
      logger.info(`Processing FKO ${fkoIndex}/${allFKOs.length}: "${fko.representativeHeadline}"${isFromQueue ? ' [queued]' : ''}`);

      // AFIE-013: dryRun check MUST come before findMatchingStory().
      // findMatchingStory() can invoke aiTiebreaker() → router.call() when the
      // Tier 2 score falls in the uncertain zone [0.30, 0.60). Allowing
      // findMatchingStory() to run first and checking dryRun after means a real
      // AI call has already occurred — violating the zero-AI-calls invariant
      // required when the provider is paused (pass2DryRun = dryRun || aiPaused).
      if (dryRun) {
        logger.info(`  [DRY RUN] Skipping FKO (no StoryMatcher/AI calls): "${fko.representativeHeadline}"`);
        metrics.skippedStories++;
        continue;
      }

      // Step 1: Match to existing story (may invoke Tier 3 AI tiebreaker)
      const match = await findMatchingStory(fko, router);
      const { decision, matchedStory } = match;

      // Step 2: Scan for contradictions
      const contradictions = scanContradictions(fko);
      if (contradictions.length > 0) {
        logger.debug(`  ${contradictions.length} contradictions detected`);
      }

      // Step 3: Score confidence
      const confidenceResult = scoreConfidence({
        fko,
        existingStory: matchedStory,
        contradictions,
      });

      // Step 4: AI reasoning → AnalysedStory draft
      // Wrapped in a provider-aware retry loop for rate-limit errors.
      // Uses the provider-supplied retry interval when available.
      EventBus.emit('pass2:reasoning:start', { headline: fko.representativeHeadline });

      let storyDraft;
      let reasoningAttempt = 0;
      let lastReasoningErr;

      while (reasoningAttempt <= maxRetries) {
        try {
          storyDraft = await analyseStory({
            fko,
            existingStory:    matchedStory,
            confidenceResult,
            contradictions,
            watchlist,
            isUpdate:         decision === 'update_existing',
            router,
          });
          lastReasoningErr = null;
          break; // success
        } catch (err) {
          lastReasoningErr = err;
          const pe = classifyAndAttach(err);

          if (pe.providerPaused) {
            // TPD exhaustion or auth failure — halt AI for the entire run
            logger.error(`  Pass 2 provider paused (${pe.errorClass}) — halting AI processing`);
            await setPaused(activeProvider, pe, router?.config?.defaultModel ?? 'unknown');
            // Enqueue current FKO and all remaining unprocessed FKOs
            const currentIdx = allFKOs.indexOf(fko);
            const remaining  = allFKOs.slice(currentIdx);
            // B2-008-C3: capture the return value so we know what was actually persisted.
            // Previously we assumed remaining.length === persisted, which is false when disk writes fail.
            const enqR = await enqueueFKOs(remaining, pe.errorClass, activeProvider, router?.config?.defaultModel ?? 'unknown');
            metrics.enqueuedFKOs        += enqR.enqueued + enqR.updated;
            metrics.lostFKOs        = (metrics.lostFKOs ?? 0) + enqR.failed;
            metrics.failedStories++;
            metrics.providerHalted  = true; // AFIE-003: tells runner not to clear this pause
            providerHalted = true;
            break;
          }

          if (pe.retryable && reasoningAttempt < maxRetries) {
            const backoffMs = parseRetryAfterMs(err.message, interCallDelayMs);
            const logLevel  = reasoningAttempt === 0 ? 'info' : 'warn';
            logger[logLevel](`  Pass 2 rate limit for FKO "${fko.representativeHeadline.slice(0, 60)}"; retrying in ${(backoffMs / 1000).toFixed(1)}s (attempt ${reasoningAttempt + 1}/${maxRetries})`);
            await new Promise(r => setTimeout(r, backoffMs));
            reasoningAttempt++;
          } else {
            break; // non-retryable or retries exhausted
          }
        }
      }

      if (providerHalted) continue;

      if (lastReasoningErr) {
        const pe = lastReasoningErr.providerError || classifyAndAttach(lastReasoningErr);
        const retried = reasoningAttempt > 0;
        logger.error(`Pass 2 FAILED for FKO "${fko.representativeHeadline}"${retried ? ` after ${reasoningAttempt} retries` : ''}:`, lastReasoningErr.message);
        EventBus.emit('pass2:story:error', { headline: fko.representativeHeadline, error: lastReasoningErr.message });
        metrics.failedStories++;
        if (isFromQueue && pe.errorClass !== 'rate_limit_tpm' && pe.errorClass !== 'rate_limit_rpm') {
          await markFailed(fko._sourceQueueId, lastReasoningErr.message, true).catch(() => {});
        }
        await markArticleState(fko.allArticleIds || [], 'ai_failed_permanent').catch(() => {});
        continue;
      }

      EventBus.emit('pass2:reasoning:complete', { slug: storyDraft.slug });

      // Step 5: Status validation
      const { status, wasOverridden, reason: statusReason } = validateTransition(storyDraft, matchedStory);
      if (wasOverridden) storyDraft.statusReason = statusReason;
      storyDraft.status = status;

      // Step 6: Schema validation
      const validation = validateOutput(storyDraft);
      if (validation.critical) {
        logger.error(`Schema validation FAILED for "${storyDraft.slug}":`, validation.errors);
        metrics.failedStories++;
        continue;
      }
      if (!validation.valid) {
        logger.warn(`Schema warnings for "${storyDraft.slug}":`, validation.errors);
      }

      // Step 7: Persist
      await saveStory(storyDraft);

      // Update article ledger and clean up queue entry on success
      await markArticleState(fko.allArticleIds || [], 'story_linked',
        { storyId: storyDraft.id, fkoId: fko.id }).catch(() => {});
      if (isFromQueue) {
        await markSucceeded(fko._sourceQueueId).catch(() => {});
      }

      if (decision === 'create_new') {
        logger.info(`  ✓ NEW story: "${storyDraft.title}" [${storyDraft.status}] (confidence: ${storyDraft.confidence.overallScore})`);
        metrics.newStories++;
      } else {
        logger.info(`  ✓ UPDATED story: "${storyDraft.title}" → v${storyDraft.versionNumber} [${storyDraft.status}]`);
        metrics.updatedStories++;
      }

      processedIds.add(storyDraft.id);

    } catch (err) {
      logger.error(`Pass 2 FAILED for FKO "${fko.representativeHeadline}":`, err.message);
      EventBus.emit('pass2:story:error', { headline: fko.representativeHeadline, error: err.message });
      metrics.failedStories++;
    }
  }

  // Load all active stories (includes unchanged ones from prior runs)
  const allStories = await loadAllStories();

  metrics.durationMs  = Date.now() - startTime;
  metrics.completedAt = new Date().toISOString();
  metrics.totalActive = allStories.length;

  logger.info(`=== Pass 2 COMPLETE [${runId}] — ${metrics.newStories} new, ${metrics.updatedStories} updated, ${metrics.failedStories} failed ===`);
  EventBus.emit('pass2:complete', metrics);

  return { stories: allStories, metrics };
}
