/**
 * AFIE Pass1Runner
 *
 * Orchestrates all Pass 1 stages in sequence.
 * Matches the architecture defined in src/engine/Pass1Runner.js exactly.
 *
 * Pipeline:
 *   collectArticles → cleanArticles → detectDuplicates → clusterArticles → extractFacts
 *
 * Returns FKOs for Pass 2.
 */

import { collectArticles }  from './ArticleCollector.js';
import { cleanArticles }    from './ArticleCleaner.js';
import { detectDuplicates } from './DuplicateDetector.js';
import { clusterArticles }  from './StoryClusterer.js';
import { extractFacts, ProviderPausedError } from './FactExtractor.js';
import { setPaused }        from '../core/ProviderStateStore.js'; // AFIE-001
import { reconcileArticles, markArticleState } from '../core/ArticleLedger.js';
import { EventBus }         from '../core/EventBus.js';
import { Logger }           from '../core/Logger.js';

const logger = new Logger('Pass1Runner');

export async function runPass1({ since, dryRun = false, newsSourceSettings = {}, sourcesConfig = {}, sources = [], newsApiKey = null, router = null, maxAgeHours = 72 } = {}) {
  const runId     = `p1_${Date.now()}`;
  const startTime = Date.now();

  logger.info(`=== Pass 1 BEGIN [${runId}] ===`);
  EventBus.emit('pass1:start', { runId });

  const metrics = {
    runId,
    startedAt:            new Date().toISOString(),
    articlesCollected:    0,
    articlesNew:          0,
    articlesUpdated:      0,
    articlesUnchanged:    0,
    articlesAlreadyQueued: 0,
    ledgerCorrupt:        false,
    articlesCleaned:      0,
    articlesAfterDedup:   0,
    storyClusters:        0,
    fkosProduced:         0,
    durationMs:           0,
    stages: {},
  };

  try {
    let stageStart;

    // Stage 1: Collection
    stageStart = Date.now();
    const rawArticles = await collectArticles({
      since,
      sources:            sources,
      newsSourceSettings,
      newsApiKey,
    });
    metrics.articlesCollected = rawArticles.length;
    metrics.stages.collection = { durationMs: Date.now() - stageStart, count: rawArticles.length };
    logger.info(`Stage 1: ${rawArticles.length} articles collected`);

    if (rawArticles.length === 0) {
      logger.warn('No articles collected. Ending Pass 1 early.');
      return finalise([], metrics, startTime);
    }

    // Stage 1b: Ledger Reconciliation — filter to only new and updated articles.
    // ai_pending articles (FKO in queue awaiting provider recovery) are excluded.
    // Unchanged articles in terminal states are excluded from AI processing.
    // If the ledger is corrupt, all articles proceed (logged as ledgerCorrupt=true).
    stageStart = Date.now();
    let articlesToProcess = rawArticles;
    try {
      const rec = await reconcileArticles(rawArticles, maxAgeHours);
      articlesToProcess                 = [...rec.newArticles, ...rec.updatedArticles];
      metrics.articlesNew               = rec.newArticles.length;
      metrics.articlesUpdated           = rec.updatedArticles.length;
      metrics.articlesUnchanged         = rec.unchangedCount;
      metrics.articlesAlreadyQueued     = rec.alreadyQueuedCount;
      metrics.ledgerCorrupt             = rec.ledgerCorrupt;
      metrics.stages.reconciliation     = {
        durationMs: Date.now() - stageStart,
        new: rec.newArticles.length, updated: rec.updatedArticles.length,
        unchanged: rec.unchangedCount, queued: rec.alreadyQueuedCount,
        corrupt: rec.ledgerCorrupt,
      };
      if (rec.ledgerCorrupt) {
        // AFIE-012: Corrupt ledger must NOT cause silent mass reprocessing.
        // reconcileArticles already returned empty newArticles/updatedArticles.
        // We halt Pass 1 here — no articles go to AI processing.
        // The operator must restore the ledger from the .corrupt backup to resume.
        logger.error(`Stage 1b: LEDGER CORRUPT — Pass 1 HALTED. No AI processing will occur this run.`);
        logger.error(`Stage 1b: Restore data/article-ledger.json from the .corrupt backup to resume.`);
        return finalise([], metrics, startTime);
      } else {
        logger.info(`Stage 1b: ${rec.newArticles.length} new, ${rec.updatedArticles.length} updated, ${rec.unchangedCount} unchanged, ${rec.alreadyQueuedCount} queued`);
        if (articlesToProcess.length === 0) {
          logger.info('All collected articles unchanged — skipping clustering and AI stages.');
          return finalise([], metrics, startTime);
        }
      }
    } catch (ledgerErr) {
      // Unexpected throw from ledger reconciliation — halt rather than proceeding blindly.
      // AFIE-012: It is unsafe to continue without knowing article history.
      logger.error(`Stage 1b: Ledger reconciliation threw unexpectedly (${ledgerErr.message}) — HALTING Pass 1`);
      metrics.ledgerCorrupt = true;
      metrics.stages.reconciliation = { durationMs: Date.now() - stageStart, error: ledgerErr.message, corrupt: true };
      return finalise([], metrics, startTime);
    }

    // Stage 2: Cleaning — applied to new/updated articles only (post-reconciliation)
    stageStart = Date.now();
    const cleanedArticles = cleanArticles(articlesToProcess);
    metrics.articlesCleaned = cleanedArticles.length;
    metrics.stages.cleaning = { durationMs: Date.now() - stageStart, count: cleanedArticles.length };
    logger.info(`Stage 2: ${cleanedArticles.length} articles after cleaning`);

    // Stage 3: Deduplication
    stageStart = Date.now();
    const uniqueArticles = detectDuplicates(cleanedArticles);
    metrics.articlesAfterDedup = uniqueArticles.length;
    metrics.stages.deduplication = {
      durationMs: Date.now() - stageStart,
      count:      uniqueArticles.length,
      removed:    cleanedArticles.length - uniqueArticles.length,
    };
    logger.info(`Stage 3: ${uniqueArticles.length} unique articles (${cleanedArticles.length - uniqueArticles.length} removed)`);

    // Stage 4: Clustering
    stageStart = Date.now();
    const clusters = clusterArticles(uniqueArticles);
    metrics.storyClusters = clusters.length;
    metrics.stages.clustering = { durationMs: Date.now() - stageStart, count: clusters.length };
    logger.info(`Stage 4: ${clusters.length} story clusters`);

    if (dryRun) {
      logger.info('Dry run — skipping AI fact extraction');
      return finalise([], metrics, startTime);
    }

    // Stage 5: Fact Extraction
    stageStart = Date.now();
    let fkos           = [];
    let providerPaused = false;
    let pauseError;
    try {
      fkos = await extractFacts(clusters, router);
    } catch (err) {
      if (err instanceof ProviderPausedError) {
        // AFIE-002: recover any FKOs produced before the provider failed.
        // The error now carries err.partialFKOs so no work is silently lost.
        fkos           = err.partialFKOs || [];
        providerPaused = true;
        pauseError     = err.providerError;

        // AFIE-001: persist the provider pause state NOW, inside Pass1Runner.
        // Previously this was never called for Stage 5 failures, so the pause
        // was invisible to the next run. Pass2Runner already calls setPaused
        // for its own failures; this mirrors that behaviour for Stage 5.
        try {
          await setPaused(
            router?.providerId ?? 'unknown',
            pauseError,
            router?.config?.defaultModel ?? 'unknown'
          );
        } catch (storeErr) {
          logger.error(`Could not persist provider pause state: ${storeErr.message}`);
          // Non-fatal: run continues with the partial FKOs we recovered.
        }

        logger.warn(
          `Stage 5 halted by provider pause (${pauseError?.errorClass}) — ` +
          `${fkos.length} FKO(s) recovered and will be processed`
        );
      } else {
        throw err; // genuine unexpected error — propagate to runner
      }
    }
    metrics.fkosProduced = fkos.length;
    metrics.stages.factExtraction = { durationMs: Date.now() - stageStart, count: fkos.length };
    logger.info(`Stage 5: ${fkos.length} FKOs produced${providerPaused ? ' (provider paused — partial)' : ''}`);

    // Stage 5b: mark fko_produced so crash-recovery on next run can detect
    // articles that had FKOs generated but no story persisted (e.g. crash between stages).
    if (fkos.length > 0) {
      await Promise.all(fkos.map(fko =>
        markArticleState(fko.allArticleIds || [], 'fko_produced', { fkoId: fko.id })
          .catch(e => logger.warn(`Could not mark fko_produced for "${fko.id}": ${e.message}`))
      ));
    }

    logger.info(`=== Pass 1 COMPLETE [${runId}] ===`);
    return finalise(fkos, metrics, startTime, providerPaused ? pauseError : null);

  } catch (error) {
    logger.error(`Pass 1 FAILED [${runId}]:`, error);
    EventBus.emit('pass1:error', { runId, error: error.message });
    throw error;
  }
}

function finalise(fkos, metrics, startTime, providerPausedError = null) {
  metrics.durationMs       = Date.now() - startTime;
  metrics.completedAt      = new Date().toISOString();
  metrics.providerPaused   = !!providerPausedError;
  metrics.pauseError       = providerPausedError || null;
  EventBus.emit('pass1:complete', metrics);
  return { fkos, metrics };
}
