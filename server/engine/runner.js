/**
 * AFIE Pipeline Runner
 *
 * Orchestrates one complete pipeline run:
 *   Pass 1 → [V2B Enrichment] → Pass 2 → Morning Brief → Write Output
 *
 * Every run produces a complete structured execution record in the log.
 * Each stage is individually timed and reported.
 * A failed stage never crashes the process — errors are caught,
 * written to status.json, and the last successful output is preserved.
 *
 * Log format per run:
 *   ┌─ Pipeline Run [id] ─────────────────────
 *   │  [stage timings]
 *   └─ Pipeline Complete / FAILED ────────────
 */

import { runPass1 }               from './pass1/Pass1Runner.js';
import { runPass2 }               from './pass2/Pass2Runner.js';
import { generateBrief }          from './MorningBriefGenerator.js';
import { writeOutput, writeStatus, readLatest } from './output/StorageWriter.js';
import { getSettings }            from './config/settings.js';
import { getAdminConfig }         from './config/AdminConfigReader.js';
import { createRouter }           from './intelligence/IntelligenceRouter.js';
import { isProviderPaused, clearPause } from './core/ProviderStateStore.js';
import { loadPendingFKOs, getPendingCount, pruneExpired } from './core/FKOQueue.js';
import { EventBus }               from './core/EventBus.js';
import { Logger }                 from './core/Logger.js';

// V2B — optional enrichment (imported lazily)
let enrichment     = null;
let enrichmentFail = null; // cache the failure so we only log it once

async function getEnrichment() {
  if (enrichment)     return enrichment;
  if (enrichmentFail) return null; // already failed — don't spam logs
  try {
    const mod = await import('../../src/v2b/EvidenceEnrichmentOrchestrator.js');
    enrichment = mod;
    logger.info('V2B enrichment module loaded successfully.');
  } catch (err) {
    enrichmentFail = err;
    logger.warn(`V2B enrichment module failed to load — enrichment will be skipped.`);
    logger.warn(`  Import error: ${err.message}`);
    // Print the exact file and line so it is visible in Render logs
    const stackLine = err.stack?.split('\n').find(l => l.includes('src/v2b/'));
    if (stackLine) logger.warn(`  At: ${stackLine.trim()}`);
  }
  return enrichment;
}

const logger = new Logger('Pipeline');

let isRunning = false;

/**
 * Runs one complete pipeline cycle.
 *
 * @param {Object}  options
 * @param {boolean} [options.dryRun=false]
 * @param {boolean} [options.once=false]
 */
export async function runPipeline({ dryRun = false, once = false } = {}) {
  if (isRunning) {
    logger.warn('Pipeline already running — skipping this trigger');
    return;
  }

  isRunning   = true;
  const runId = `run_${Date.now()}`;
  const start = Date.now();

  // ── Execution record header ────────────────────────────────────────────────
  logger.info('┌─────────────────────────────────────────────────────────');
  logger.info(`│ AFIE Pipeline Run  [${runId}]`);
  logger.info(`│ Mode: ${dryRun ? 'DRY RUN (no AI calls)' : once ? 'ONE-SHOT' : 'SCHEDULED'}`);
  logger.info(`│ Started: ${new Date().toISOString()}`);
  logger.info('├─────────────────────────────────────────────────────────');

  // Accumulated stage log for structured summary at end
  const stageLog = [];

  function logStage(name, durationMs, detail, status = 'ok') {
    const icon = status === 'ok' ? '✓' : status === 'warn' ? '⚠' : '✗';
    logger.info(`│  ${icon} ${name.padEnd(26)} ${String(durationMs + 'ms').padStart(7)}  ${detail}`);
    stageLog.push({ name, durationMs, detail, status });
  }

  try {
    // ── Read settings ──────────────────────────────────────────────────────
    const settingsStart = Date.now();
    let settings, adminConfig, secrets;
    try {
      settings  = await getSettings();
      const r   = await getAdminConfig();
      adminConfig = r.config;
      secrets     = r.secrets;
    } catch (err) {
      logger.error(`│  ✗ FATAL: Could not load settings/config: ${err.message}`);
      logger.error(`│    Check that data/ directory is writable and admin-config.json is valid JSON.`);
      throw err;
    }

    const watchlist = settings.watchlist || [];
    logStage('Settings loaded', Date.now() - settingsStart,
      `watchlist: ${watchlist.length} assets, interval: ${settings.collectionIntervalMinutes}m`);

    // Create the Intelligence Router from admin-managed provider config
    let router;
    try {
      router = createRouter(adminConfig, secrets);
    } catch (err) {
      logger.error(`│  ✗ FATAL: Could not create IntelligenceRouter: ${err.message}`);
      logger.error(`│    Active provider: "${adminConfig.providers?.active ?? 'not set'}"`);
      logger.error(`│    Fix: Admin Panel → Intelligence Providers → set active provider + key.`);
      throw err;
    }

    const activeProvider = adminConfig.providers?.active || 'anthropic';
    const providerConf   = adminConfig.providers?.registry?.[activeProvider] || {};
    const secretKey      = { anthropic: 'anthropic_api_key', openai: 'openai_api_key', gemini: 'gemini_api_key', local: 'local_api_key' }[activeProvider];
    const hasKey         = !!(secrets[secretKey] || process.env[{ anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', local: 'LOCAL_API_KEY' }[activeProvider]]);

    logger.info(`│  Provider: ${activeProvider}  |  Model: ${providerConf.defaultModel ?? 'default'}  |  Key: ${hasKey ? '✓ present' : '✗ MISSING'}`);
    logger.info(`│  Enrichment: ${settings.enrichmentEnabled ? 'enabled' : 'disabled'}  |  Brief: ${settings.morningBriefEnabled ? 'enabled' : 'disabled'}  |  Sources: ${(adminConfig.sources ? Object.values(adminConfig.sources).filter(s => s.enabled !== false).length : 0)} active`);

    // Abort early if the active provider has no API key — avoids a flood of
    // 429 / 401 errors from retries that cannot possibly succeed.
    if (!hasKey) {
      logger.error(`│  ✗ Aborting pipeline — active provider "${activeProvider}" has no API key.`);
      logger.error(`│    Fix: Admin Panel → Intelligence Providers → ${activeProvider} → set key.`);
      logger.error(`│    Or set ${activeProvider.toUpperCase()}_API_KEY env var and redeploy.`);
      await writeStatus({ phase: 'error', runId, error: `No API key for active provider "${activeProvider}"` });
      return { success: false, error: 'No API key for active provider' };
    }

    // ── Check provider availability ────────────────────────────────────────
    const maxAgeHours = settings.maxArticleAgeHours || 72;
    const { paused: aiPaused, resumeAt, reason: pauseReason } = await isProviderPaused(activeProvider);

    if (aiPaused && pauseReason === 'state_corrupted') {
      // AFIE-006: provider-state.json is corrupt — we cannot determine whether any
      // provider is paused or available. The only safe action is a controlled halt.
      //
      // We must NOT continue into Pass 1 or Pass 2. Pending FKOs must remain in
      // the queue untouched for recovery on the next run. We must NOT mark any
      // queued work as succeeded or failed.
      //
      // This is NOT the same as a normal provider pause. A normal pause means we
      // know the provider is paused and can skip AI calls. State corruption means
      // we don't know the state at all — the entire AI execution path is unsafe.
      logger.error(`│  ✗ CRITICAL: provider-state.json is CORRUPTED — entire AI execution path is HALTED`);
      logger.error(`│    Cannot determine whether "${activeProvider}" is paused or available.`);
      logger.error(`│    Pending FKOs are preserved in data/fko-queue/ for recovery.`);
      logger.error(`│    Fix: restore data/output/provider-state.json from the .corrupt backup,`);
      logger.error(`│         or delete it to reset all providers to available.`);
      logger.error(`│    DO NOT run the pipeline again until provider state is resolved.`);

      await writeStatus({
        phase:       'error',
        runId,
        error:       'provider-state.json corrupted — AI processing halted for safety',
        pauseReason: 'state_corrupted',
        safetyHalt:  true,
      }).catch(() => {});

      logger.info('└─────────────────────────────────────────────────────────');
      isRunning = false;
      return {
        success:     false,
        safetyHalt:  true,
        reason:      'state_corrupted',
        error:       'provider-state.json corrupted — AI processing halted for safety',
      };
    } else if (aiPaused && pauseReason === 'auth_failed') {
      logger.error(`│  ✗ AI provider authentication failed — AI phase will be skipped`);
      logger.error(`│    Fix: Admin Panel → Intelligence Providers → ${activeProvider} → update API key`);
    } else if (aiPaused) {
      const resumeStr = resumeAt ? resumeAt.toISOString() : 'unknown';
      const minLeft   = resumeAt ? Math.ceil((resumeAt - Date.now()) / 60_000) : '?';
      logger.warn(`│  ⚠ Provider "${activeProvider}" quota paused (${pauseReason})`);
      logger.warn(`│    Resumes at: ${resumeStr} (~${minLeft} min remaining)`);
      logger.warn(`│    AI phases will be skipped — collecting and preserving state only`);
    }

    // ── Phase: Collecting ──────────────────────────────────────────────────
    await writeStatus({ phase: 'collecting', runId });
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info('│  PHASE 1 — Collection & Fact Extraction');

    const adminSources    = adminConfig.sources ? Object.values(adminConfig.sources) : null;
    const enabledSources  = adminSources?.filter(s => s.enabled !== false) ?? [];
    logger.info(`│    Sources to collect: ${enabledSources.length}`);
    enabledSources.forEach(s => logger.info(`│      · ${s.name || s.id} (${s.type ?? 'rss'})`));

    if (enabledSources.length === 0) {
      logger.warn(`│  ⚠ No enabled sources — nothing to collect. Enable sources in Admin Panel → Sources.`);
    }

    const since = getCollectionWindow(settings);
    logger.info(`│    Collection window: last ${maxAgeHours}h (since ${since.toISOString()})`);

    let fkos, p1Metrics, rawArticles = [];
    try {
      // When the AI provider is paused, force dryRun=true for Pass 1 so Stage 5
      // (fact extraction, which calls the AI provider) is skipped entirely.
      // Article collection (Stages 1–4) still runs — articles are reconciled,
      // clustered, and counted so the operator can see source activity.
      // Stage 5 is the only stage that calls router.call(); the dryRun flag in
      // Pass1Runner gates it explicitly (see FactExtractor / Pass1Runner Stage 5).
      const pass1DryRun = dryRun || aiPaused;
      ({ fkos, metrics: p1Metrics } = await runPass1({
        since,
        dryRun:             pass1DryRun,
        newsSourceSettings: settings.newsSources,
        sources:            adminSources,
        newsApiKey:         secrets.newsapi_key,
        router,
        maxAgeHours,
      }));
    } catch (err) {
      logger.error(`│  ✗ FATAL: Pass 1 threw an uncaught error: ${err.message}`);
      logger.error(err.stack);
      throw err;
    }

    // Track whether a NEW provider pause was created during this run.
    // This flag prevents clearPause from erasing a pause that was just set —
    // only an explicitly valid recovery event (test-current, admin manual clear)
    // should clear an auth_failed or TPD pause.  (AFIE-003)
    let pausedDuringRun = false;

    // If Stage 5 was halted by provider pause, p1Metrics.providerPaused is true.
    // Pass1Runner already called setPaused(), so the state is persisted.
    if (p1Metrics.providerPaused && !aiPaused) {
      pausedDuringRun = true;
      const { paused: nowPaused, resumeAt: newResumeAt } = await isProviderPaused(activeProvider);
      if (nowPaused) {
        const minLeft = newResumeAt ? Math.ceil((newResumeAt - Date.now()) / 60_000) : '?';
        logger.warn(`│  ⚠ Stage 5 paused provider "${activeProvider}" — ${fkos.length} FKO(s) recovered`);
        logger.warn(`│    Provider resumes in ~${minLeft} min`);
      }
    }

    logStage('Articles collected',    p1Metrics.stages?.collection?.durationMs    || 0, `${p1Metrics.articlesCollected} articles from ${enabledSources.length} sources`);
    if (p1Metrics.stages?.reconciliation) {
      const r = p1Metrics.stages.reconciliation;
      logStage('Ledger reconciliation', r.durationMs || 0,
        r.corrupt
          ? `CORRUPT — Pass 1 HALTED, pending FKOs preserved for recovery`
          : `${r.new || 0} new, ${r.updated || 0} updated, ${r.unchanged || 0} unchanged, ${r.queued || 0} queued`
      );
    }
    logStage('Articles cleaned',      p1Metrics.stages?.cleaning?.durationMs      || 0, `${p1Metrics.articlesCleaned} after cleaning`);
    logStage('Duplicates removed',    p1Metrics.stages?.deduplication?.durationMs || 0, `${p1Metrics.articlesAfterDedup} unique (${(p1Metrics.articlesCollected - p1Metrics.articlesAfterDedup) || 0} removed)`);
    logStage('Story clusters formed', p1Metrics.stages?.clustering?.durationMs    || 0, `${p1Metrics.storyClusters} clusters`);
    logStage('Facts extracted (AI)',  p1Metrics.stages?.factExtraction?.durationMs || 0,
      dryRun ? 'skipped (dry run)' : `${p1Metrics.fkosProduced} FKOs produced${p1Metrics.providerPaused ? ' (partial — provider paused)' : ''}`);

    // AFIE-012: Check whether Pass1Runner halted due to ledger corruption.
    // If so, we must NOT load pending FKOs and route them to Pass 2.
    // Pass 2 calls markArticleState() which writes to the ledger — with the
    // corrupt file backed up (ENOENT), that would silently recreate the ledger
    // as {}, destroying the article history.
    //
    // The correct behavior is a controlled halt: pending FKOs remain in the queue
    // untouched for recovery after the operator restores the ledger.
    if (p1Metrics.ledgerCorrupt) {
      logger.error(`│  ✗ CRITICAL: article-ledger.json is CORRUPTED — ledger-dependent processing HALTED`);
      logger.error(`│    Pass 1 was halted. Pending FKOs will NOT be sent to Pass 2.`);
      logger.error(`│    Pending FKOs remain in data/fko-queue/ for recovery.`);
      logger.error(`│    article-ledger.json will NOT be recreated or overwritten.`);
      logger.error(`│    Fix: restore article-ledger.json from the .corrupt backup file,`);
      logger.error(`│         then run the pipeline again to resume normal processing.`);

      await writeStatus({
        phase:       'error',
        runId,
        error:       'article-ledger.json corrupted — ledger-dependent processing halted for safety',
        safetyHalt:  true,
        ledgerCorrupt: true,
        pass1:       p1Metrics,
      }).catch(() => {});

      logger.info('└─────────────────────────────────────────────────────────');
      isRunning = false;
      return {
        success:      false,
        safetyHalt:   true,
        reason:       'ledger_corrupted',
        error:        'article-ledger.json corrupted — ledger-dependent processing halted for safety',
      };
    }

    // Load pending FKOs from previous runs (processed oldest-first before new FKOs)
    const pendingFKOs = dryRun ? [] : await loadPendingFKOs().catch(() => []);
    const pendingCount = pendingFKOs.length;
    await pruneExpired().catch(() => {}); // clean up expired queue entries

    // If AI is paused AND there are no pending FKOs and no new FKOs, finish quickly
    if (aiPaused && fkos.length === 0 && pendingCount === 0) {
      logger.info('│  ⚠ No AI work available — provider paused, no pending FKOs, no new FKOs');
      logger.info('│    Preserving existing output unchanged');
      logger.info('└─────────────────────────────────────────────────────────');

      const existingOutput = await readLatest().catch(() => null);
      const resumeAt2 = resumeAt ? resumeAt.toISOString() : null;
      await writeStatus({
        phase: 'completed', runId,
        aiPaused: true, pauseReason, providerResumeAt: resumeAt2,
        pass1: p1Metrics,
      });
      // Write output preserving existing stories/brief
      if (existingOutput?.stories) {
        await writeOutput({
          stories: existingOutput.stories,
          brief:   existingOutput.brief,
          watchlist,
          metrics: {
            pass1: p1Metrics, pass2: { newStories: 0, updatedStories: 0, failedStories: 0, enqueuedFKOs: 0 },
            totalDurationMs: Date.now() - start, briefSource: existingOutput.metrics?.briefSource ?? 'carried-forward',
            aiPaused: true, pauseReason, providerResumeAt: resumeAt2,
            pendingFKOs: pendingCount,
          },
        });
      }
      isRunning = false;
      return;
    }

    if (fkos.length === 0 && pendingCount === 0 && !dryRun) {
      logger.warn('│  ⚠ No FKOs produced and no pending work — pipeline exiting early with no output.');
      logger.warn(`│    Possible causes:`);
      logger.warn(`│      1. All sources returned 0 articles (check network + source URLs above)`);
      logger.warn(`│      2. All articles were filtered as duplicates (try widening collection window)`);
      logger.warn(`│      3. AI fact extraction failed silently (check key is valid for "${activeProvider}")`);
      logger.warn(`│      4. Collection window too narrow (currently ${maxAgeHours}h)`);
      logger.info('└─────────────────────────────────────────────────────────');
      await writeStatus({ phase: 'completed', runId, warning: 'No new intelligence collected.', pass1: p1Metrics });
      isRunning = false;
      return;
    }

    // ── Phase: Enriching (V2B) ─────────────────────────────────────────────
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info('│  PHASE 2 — Evidence Enrichment (V2B)');
    let enrichedFkos = fkos;

    // When the AI provider is paused, skip V2B enrichment — it calls router.call()
    // via enrichFKOs(). Enrichment without AI cannot produce meaningful results.
    // AFIE-014: use pausedDuringRun in addition to aiPaused so that a provider
    // pause detected during Stage 5 also blocks V2B enrichment.  aiPaused alone
    // captures only the start-of-run state; a mid-run pause sets pausedDuringRun=true
    // but leaves aiPaused=false, so the old guard would have allowed enrichFKOs()
    // to proceed and reach router.callWithProvenance().
    if (settings.enrichmentEnabled && !dryRun && !aiPaused && !pausedDuringRun) {
      await writeStatus({ phase: 'enriching', runId });
      const enrichStart = Date.now();
      logger.info(`│    Loading V2B enrichment module...`);
      const enrich = await getEnrichment();
      if (enrich) {
        logger.info(`│    Module loaded — enriching ${fkos.length} FKOs via ${activeProvider}...`);
        try {
          enrichedFkos = await enrich.enrichFKOs(fkos, { router });
          logStage('Evidence enrichment', Date.now() - enrichStart, `${enrichedFkos.length} FKOs after enrichment`);
        } catch (err) {
          logStage('Evidence enrichment', Date.now() - enrichStart, `FAILED: ${err.message} — continuing without enrichment`, 'warn');
          logger.warn(`│    Stack: ${err.stack?.split('\n')[1]?.trim() ?? 'no trace'}`);
          enrichedFkos = fkos;
        }
      } else {
        logStage('Evidence enrichment', 0, 'module failed to load — see import errors in diagnostics', 'warn');
      }
    } else {
      logStage('Evidence enrichment', 0,
        dryRun          ? 'skipped (dry run)' :
        aiPaused        ? `skipped — provider "${activeProvider}" is paused` :
        pausedDuringRun ? `skipped — provider "${activeProvider}" paused during Stage 5` :
                          'disabled in settings');
    }

    logger.info('├─────────────────────────────────────────────────────────');

    // ── Phase: Analysing (Pass 2) ──────────────────────────────────────────
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info('│  PHASE 3 — Story Reasoning (Pass 2)');
    logger.info(`│    Running Pass 2 on ${enrichedFkos.length} FKOs → watchlist: ${watchlist.length} assets...`);
    await writeStatus({ phase: 'analysing', runId });

    let stories, p2Metrics;
    try {
      // When the AI provider is paused, force dryRun=true for Pass 2.
      // Pass2Runner skips all AI reasoning calls when dryRun=true — FKOs are
      // counted as skipped, pending FKOs remain in the queue untouched.
      // No router.call() is made.
      //
      // AFIE-014: include pausedDuringRun so that a provider pause detected
      // during Stage 5 (which sets pausedDuringRun=true but leaves aiPaused=false
      // because aiPaused was read before Pass 1) also forces Pass 2 into dry-run
      // mode.  Without this, pass2DryRun would be false even after a mid-run pause,
      // allowing Pass 2 to reach router.call() and router.callWithProvenance().
      const pass2DryRun = dryRun || aiPaused || pausedDuringRun;
      ({ stories, metrics: p2Metrics } = await runPass2({
        fkos:         enrichedFkos,
        pendingFKOs,
        watchlist,
        dryRun:       pass2DryRun,
        router,
        activeProvider,
      }));
    } catch (err) {
      logger.error(`│  ✗ FATAL: Pass 2 threw an uncaught error: ${err.message}`);
      logger.error(err.stack);
      throw err;
    }

    logStage('Story matching',        0,                    `${p2Metrics.newStories} new, ${p2Metrics.updatedStories} updated`);
    logStage('AI reasoning (Pass 2)', p2Metrics.durationMs, `${stories.length} active stories total`);
    if (p2Metrics.failedStories > 0) {
      logStage('Reasoning failures',  0, `${p2Metrics.failedStories} FKOs failed — check AI key + quota`, 'warn');
    }
    if (p2Metrics.enqueuedFKOs > 0) {
      logStage('FKOs queued', 0, `${p2Metrics.enqueuedFKOs} FKOs persisted for next run`, 'warn');
    }
    // B2-008 partial FKO persistence failure: one or more FKOs failed to write to disk.
    // This is distinct from a provider pause — the AI work completed but the queue write failed.
    // The operator must investigate disk/permissions. These FKOs cannot be recovered automatically.
    const enqResult = { failed: p2Metrics.lostFKOs ?? 0 };
    if (enqResult.failed > 0) {
      logStage('FKOs lost (disk error)', 0, `${enqResult.failed} FKOs failed to persist — operator action required`, 'error');
      logger.error(`│  ✗ B2-008 partial FKO persistence failure: ${enqResult.failed} FKO(s) could not be written to data/fko-queue/`);
      logger.error(`│    These FKOs are permanently lost from the queue. Check disk space and permissions.`);
    }
    // Propagate Pass 2 pause to the run-level flag.
    if (p2Metrics.providerHalted) pausedDuringRun = true;

    // Clear a pre-existing provider pause ONLY when:
    //   (a) actual AI work succeeded this run, AND
    //   (b) no NEW pause was created during this run.
    // If setPaused() was called at any point this run, clearPause must NOT run —
    // only an explicit recovery event (test-current, admin manual clear) may do so.
    // (AFIE-003)
    if ((p2Metrics.newStories + p2Metrics.updatedStories) > 0 && !pausedDuringRun) {
      await clearPause(activeProvider).catch(() => {});
    }
    if (stories.length === 0) {
      logger.warn(`│  ⚠ Zero stories produced — feed will be empty`);
      logger.warn(`│    Possible causes: all FKOs failed reasoning, AI returned invalid JSON, or quota exhausted`);
    }

    logger.info('├─────────────────────────────────────────────────────────');

    // ── Phase: Generating Brief (V2A) ──────────────────────────────────────
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info('│  PHASE 4 — Morning Brief (V2A Narrative Intelligence)');
    let brief      = null;
    let briefSource = 'none'; // 'ai-generated' | 'carried-forward' | 'none'

    // Read the previous brief before attempting generation so we can carry
    // it forward if the current attempt fails (e.g. provider rate-limited).
    const previousLatest = await readLatest().catch(() => null);
    const previousBrief  = previousLatest?.brief?.storyCount > 0 ? previousLatest.brief : null;

    // AFIE-014/B4-G2: also block brief generation if provider paused mid-run.
    // isProviderPaused() below catches this too (setPaused() is always called first),
    // but checking pausedDuringRun here is architecturally consistent with how
    // V2B and Pass 2 are guarded — explicit, readable, and not dependent on disk state.
    if (settings.morningBriefEnabled && !dryRun && !pausedDuringRun) {
      await writeStatus({ phase: 'generating_brief', runId });
      const briefStart = Date.now();

      // Check provider pause before attempting brief generation
      const { paused: briefProviderPaused } = await isProviderPaused(activeProvider);
      if (briefProviderPaused) {
        logger.info(`│    Skipping Brief generation — provider "${activeProvider}" is paused`);
        if (previousBrief) {
          brief       = previousBrief;
          briefSource = 'carried-forward';
          logStage('Morning Brief', Date.now() - briefStart, 'provider paused — previous brief carried forward', 'warn');
        } else {
          briefSource = 'none';
          logStage('Morning Brief', Date.now() - briefStart, 'provider paused — no previous brief available', 'warn');
        }
      } else {
      logger.info(`│    Generating brief from ${stories.length} stories via ${activeProvider}...`);
      try {
        brief = await generateBrief(stories, settings, router);
        if (brief && brief.storyCount > 0) {
          briefSource = 'ai-generated';
          logStage('Morning Brief generated', Date.now() - briefStart,
            `sentiment: ${brief.sentimentLabel}, ${brief.storyCount} stories`);
          logger.info(`│    Brief headline: "${brief.executiveSummary?.headline?.slice(0,80) ?? '(none)'}"`);
        } else {
          // generateBrief returned emptyBrief() — no stories met threshold
          briefSource = 'none';
          logStage('Morning Brief', Date.now() - briefStart, 'returned empty — no stories met threshold', 'warn');
        }
      } catch (err) {
        logStage('Morning Brief', Date.now() - briefStart, `FAILED: ${err.message}`, 'error');
        logger.error(`│    Brief error detail: ${err.stack?.split('\n')[1]?.trim() ?? ''}`);
        // Carry forward the previous brief rather than destroying it
        if (previousBrief) {
          brief       = previousBrief;
          briefSource = 'carried-forward';
          logger.info(`│    Morning Brief unavailable — previous brief carried forward`);
        } else {
          briefSource = 'none';
          logger.warn(`│    Morning Brief unavailable — no previous brief to carry forward`);
        }
      }
      } // end else (provider not paused)
    } else {
      logStage('Morning Brief', 0, dryRun ? 'skipped (dry run)' : 'disabled in settings');
    }

    logger.info('├─────────────────────────────────────────────────────────');

    // ── Phase: Writing Output ──────────────────────────────────────────────
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info('│  PHASE 5 — Writing Output');
    logger.info(`│    Writing ${stories.length} stories + brief to data/output/latest.json...`);
    const writeStart = Date.now();
    const totalMs    = Date.now() - start;

    try {
      await writeOutput({
        stories,
        brief,
        watchlist,
        metrics: {
          pass1: p1Metrics, pass2: p2Metrics, totalDurationMs: totalMs, briefSource,
          aiPaused: !!p2Metrics.enqueuedFKOs,
          pendingFKOs: await getPendingCount().catch(() => 0),
          briefGeneratedAt: briefSource === 'ai-generated' ? new Date().toISOString() : (previousLatest?.metrics?.briefGeneratedAt || null),
        },
      });
    } catch (err) {
      logger.error(`│  ✗ FATAL: Could not write output: ${err.message}`);
      logger.error(`│    Check that the data/output/ directory is writable (Render: persistent disk must be mounted)`);
      throw err;
    }

    await writeStatus({
      phase:   'completed',
      runId,
      pass1:   p1Metrics,
      pass2:   p2Metrics,
      totalDurationMs: totalMs,
      briefSource,
    });

    logStage('Output written', Date.now() - writeStart,
      `${stories.length} stories → data/output/latest.json`);

    // ── Execution summary ──────────────────────────────────────────────────
    logger.info('├─────────────────────────────────────────────────────────');
    logger.info(`│  COMPLETED in ${(totalMs / 1000).toFixed(1)}s`);
    logger.info(`│  Articles: ${p1Metrics.articlesCollected}  →  Clusters: ${p1Metrics.storyClusters}  →  FKOs: ${p1Metrics.fkosProduced}  →  Stories: ${stories.length}`);
    logger.info(`│  New: ${p2Metrics.newStories}  Updated: ${p2Metrics.updatedStories}  Failed: ${p2Metrics.failedStories}${p2Metrics.failedStories > 0 ? ' ← check AI key + quota' : ''}`);
    logger.info(`│  Brief: ${briefSource === 'ai-generated' ? brief.sentimentLabel : briefSource}`);
    logger.info('└─────────────────────────────────────────────────────────');

    EventBus.emit('pipeline:complete', { runId, stories: stories.length, totalMs });

  } catch (err) {
    const totalMs = Date.now() - start;
    logger.error('│');
    logger.error(`│  ✗ Pipeline FAILED after ${(totalMs / 1000).toFixed(1)}s`);
    logger.error(`│  Error: ${err.message}`);
    logger.error('└─────────────────────────────────────────────────────────');
    logger.error(err.stack);

    await writeStatus({
      phase:    'error',
      runId,
      error:    err.message,
      failedAt: new Date().toISOString(),
    }).catch(() => {});

    EventBus.emit('pipeline:error', { runId, error: err.message });

  } finally {
    isRunning = false;
  }
}

function getCollectionWindow(settings) {
  const maxAgeHours = settings.maxArticleAgeHours || 72;
  return new Date(Date.now() - maxAgeHours * 3_600_000);
}
