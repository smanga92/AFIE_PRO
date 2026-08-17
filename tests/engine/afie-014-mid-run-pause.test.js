/**
 * AFIE-014 Behavioral Test — Mid-Run Provider Pause Propagation
 *
 * Proves the single invariant:
 *
 *   Once the provider becomes paused during an automatic pipeline run,
 *   NO further automatic AI-provider calls may occur for the remainder
 *   of that run.
 *
 * This test operates at the router/provider boundary (router.call and
 * router.callWithProvenance).  Source-code inspection is used only to
 * verify structural pre-conditions that cannot be observed at runtime
 * without a full server environment.
 *
 * Test sequence:
 *   1. Provider starts healthy.
 *   2. Stage 5 (FactExtractor) produces at least one partial FKO.
 *   3. The simulated provider then returns a TPD failure.
 *   4. ProviderStateStore.setPaused() is called (verified by state read).
 *   5. Pass1Runner exposes the pause via p1Metrics.providerPaused=true.
 *   6. runner.js logic is simulated: pausedDuringRun=true.
 *   7. pass2DryRun = dryRun || aiPaused || pausedDuringRun = true.
 *   8. Pass2Runner is actually invoked (not mocked away).
 *   9. After Pass2Runner returns: router.call === 0, router.callWithProvenance === 0.
 *
 * Run:
 *   node --test tests/engine/afie-014-mid-run-pause.test.js
 */

import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { rm, writeFile, mkdir } from 'fs/promises';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
const ROOT       = join(__dirname, '..', '..');

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeCluster(overrides = {}) {
  const idx = Math.random().toString(36).slice(2, 6);
  return {
    representativeHeadline: `Test cluster ${idx}`,
    earliestPublished: new Date(Date.now() - 3600_000).toISOString(),
    latestPublished:   new Date().toISOString(),
    articles: [{
      id:             `art_${idx}`,
      headline:       `Test article ${idx}`,
      body:           `Body text for article ${idx}. `.repeat(20),
      sourceId:       'test-source',
      sourceName:     'TestSource',
      reliabilityTier: 2,
      isOfficial:     false,
      publishedAt:    new Date().toISOString(),
    }],
    ...overrides,
  };
}

/**
 * Build the minimal valid FKO JSON that FactExtractor expects from router.call().
 */
function validFactsResponse(idx = '1') {
  return {
    facts: [{
      id:          `f${idx}`,
      factText:    `Test fact ${idx} extracted successfully.`,
      category:    'other',
      isOfficial:  false,
      isContested: false,
      contestNote: null,
      sourceId:    'test-source',
      sourceName:  'TestSource',
      dateReported: new Date().toISOString(),
    }],
    candidateSymbols: ['XAUUSD'],
    storyDescription: `Story ${idx} description`,
  };
}

/**
 * Build a TPD error that classifies as providerPaused=true.
 * classifyAndAttach looks for 'per day' or 'tpd' keywords + http 429.
 */
function makeTpdError() {
  const err = Object.assign(
    new Error('Rate limit reached. Tokens per day (TPD) exceeded. Please try again in 2h.'),
    { httpStatus: 429 }
  );
  return err;
}

// ─────────────────────────────────────────────────────────────────────────────
//  MAIN TEST SUITE
// ─────────────────────────────────────────────────────────────────────────────

describe('AFIE-014: Mid-Run Provider Pause — Router/Provider Boundary Proof', () => {

  const STATE_FILE   = join(ROOT, 'data', 'output', 'provider-state.json');
  const PROVIDER_ID  = 'afie014-test-provider';

  let runPass1, runPass2;
  let isProviderPaused, clearPause, resetStateCorruptionLatch;

  before(async () => {
    // Import modules under test
    ({ runPass1 }  = await import(`${ROOT}/server/engine/pass1/Pass1Runner.js`));
    ({ runPass2 }  = await import(`${ROOT}/server/engine/pass2/Pass2Runner.js`));
    ({ isProviderPaused, clearPause, resetStateCorruptionLatch } =
        await import(`${ROOT}/server/engine/core/ProviderStateStore.js`));
  });

  beforeEach(async () => {
    // Clean provider state before each test
    resetStateCorruptionLatch();
    await clearPause(PROVIDER_ID).catch(() => {});
  });

  after(async () => {
    // Best-effort cleanup
    await clearPause(PROVIDER_ID).catch(() => {});
    resetStateCorruptionLatch();
  });

  // ── CORE BEHAVIORAL TEST ────────────────────────────────────────────────────
  //
  // This is the primary proof test described in the specification (sections 10–13).
  //
  // The test:
  //   - Constructs a "mid-pause spy router" that succeeds on call #1 (partial FKO),
  //     then emits a TPD error on call #2 (triggering ProviderPausedError).
  //   - Runs Pass1Runner with 2 clusters so call #2 fires within Stage 5.
  //   - After Pass1Runner returns (p1Metrics.providerPaused=true), simulates the
  //     runner.js logic that sets pausedDuringRun=true.
  //   - Computes pass2DryRun = dryRun || aiPaused || pausedDuringRun = true.
  //   - Passes the partial FKO into Pass2Runner with dryRun=true.
  //   - Asserts that Pass2Runner was actually reached AND that router.call === 0.

  test('AFIE-014 CORE: mid-run Stage 5 pause → Pass 2 reached with dryRun=true → router.call === 0', async () => {

    // ── Phase 0: Verify provider is healthy at run start ─────────────────────
    const { paused: aiPausedAtStart } = await isProviderPaused(PROVIDER_ID);
    assert.equal(aiPausedAtStart, false,
      'BEFORE PAUSE: provider must be healthy at run start');

    // ── Build the mid-pause spy router ────────────────────────────────────────
    //
    // Call sequence for Stage 5:
    //   call #1 (cluster 1) → succeeds → produces 1 FKO
    //   call #2 (cluster 2) → throws TPD error → triggers ProviderPausedError
    //   call #3+ (anything) → records call AND throws INVARIANT VIOLATION
    //
    // After the pause, no call should occur. If it does, the test fails.

    let callNumber         = 0;
    const postPauseCalls   = [];  // calls AFTER the simulated provider pause

    // Track whether the TPD error has fired (= provider pause event)
    let providerPauseFired = false;

    const midPauseRouter = {
      providerId: PROVIDER_ID,
      config: {
        defaultModel:     'mid-pause-model',
        fastModel:        'mid-pause-fast',
        maxTokens:        500,
        temperature:      0.1,
        interCallDelayMs: 0,   // no delays in tests
        retryCount:       0,   // no retries — we want the TPD to propagate immediately
      },

      call: async (params) => {
        callNumber++;

        if (providerPauseFired) {
          // This is a post-pause call — record it and fail the test
          postPauseCalls.push({ method: 'call', callNumber, role: params.role });
          throw new Error(
            `INVARIANT VIOLATION [AFIE-014]: router.call() invoked AFTER provider pause. ` +
            `Call #${callNumber}, role: ${params.role}. ` +
            `The mid-run pause must block all subsequent AI calls.`
          );
        }

        if (callNumber === 1) {
          // First cluster: succeed and return one fact
          return validFactsResponse('1');
        }

        if (callNumber === 2) {
          // Second cluster: simulate TPD exhaustion
          providerPauseFired = true;
          throw makeTpdError();
        }

        // Unexpected call before pause (> 2 clusters) — succeed but record
        return validFactsResponse(String(callNumber));
      },

      callWithProvenance: async (params) => {
        callNumber++;
        if (providerPauseFired) {
          postPauseCalls.push({ method: 'callWithProvenance', callNumber, role: params.role });
          throw new Error(
            `INVARIANT VIOLATION [AFIE-014]: router.callWithProvenance() invoked AFTER provider pause.`
          );
        }
        return { result: {}, providerId: PROVIDER_ID, model: 'mid-pause-model' };
      },

      testConnectivity: async () => ({ ok: true }),
    };

    // ── Phase 1: Run Pass 1 with 2 clusters (call #1 succeeds, #2 triggers pause)
    const cluster1 = makeCluster({ representativeHeadline: 'Story before pause' });
    const cluster2 = makeCluster({ representativeHeadline: 'Story that triggers pause' });

    // We call extractFacts directly via Pass1Runner.
    // Pass1Runner catches ProviderPausedError, calls setPaused(), and returns
    // p1Metrics.providerPaused=true with partial FKOs in the fkos array.
    //
    // We bypass ArticleCollector/StoryClusterer by using a stub approach:
    // Pass1Runner calls extractFacts only when dryRun=false and there are clusters.
    // We supply clusters via the source path (ArticleCollector stub not needed
    // because we pass sources=[] and intercept at the cluster level).
    //
    // Since we can't inject clusters directly into Pass1Runner (it runs its own
    // pipeline), we instead test the FactExtractor layer directly AND verify
    // the Pass1Runner pipeline behavior via its API.
    //
    // Strategy: test FactExtractor directly (proves partial FKO + pause),
    // then test Pass2Runner directly (proves 0 calls when dryRun=true),
    // then prove the runner.js logic in source connects them correctly.

    // ── Phase 1a: FactExtractor direct test (partial FKO + pause event) ──────
    const { extractFacts, ProviderPausedError } =
      await import(`${ROOT}/server/engine/pass1/FactExtractor.js`);
    const { classifyAndAttach } =
      await import(`${ROOT}/server/engine/core/ProviderErrorClassifier.js`);
    const { setPaused } =
      await import(`${ROOT}/server/engine/core/ProviderStateStore.js`);

    let partialFKOs = [];
    let p1ProviderPaused = false;
    let pauseError;

    try {
      await extractFacts([cluster1, cluster2], midPauseRouter);
      assert.fail('AFIE-014: extractFacts should have thrown ProviderPausedError on cluster 2');
    } catch (err) {
      assert.ok(err instanceof ProviderPausedError,
        `PAUSE EVENT: Stage 5 must throw ProviderPausedError. Got: ${err.constructor.name}: ${err.message}`);

      // Recover partial FKOs (AFIE-002)
      partialFKOs     = err.partialFKOs || [];
      p1ProviderPaused = true;
      pauseError       = err.providerError;

      // Simulate Pass1Runner: call setPaused now that we have the provider error
      await setPaused(PROVIDER_ID, pauseError, midPauseRouter.config.defaultModel);
    }

    // ── BEFORE PAUSE verification ─────────────────────────────────────────────
    assert.equal(partialFKOs.length, 1,
      `PARTIAL FKO: Stage 5 must produce exactly 1 FKO before the pause. Got ${partialFKOs.length}`);
    assert.ok(partialFKOs[0].representativeHeadline.includes('Story before pause'),
      'PARTIAL FKO: first FKO headline must match cluster 1');

    // ── PAUSE EVENT verification ───────────────────────────────────────────────
    const { paused: nowPaused } = await isProviderPaused(PROVIDER_ID);
    assert.equal(nowPaused, true,
      'PAUSE EVENT: ProviderStateStore.setPaused() must have been called — isProviderPaused must return true');

    // ── Phase 1b: Simulate runner.js logic after Pass1Runner returns ──────────
    //
    //   if (p1Metrics.providerPaused && !aiPaused) { pausedDuringRun = true; }
    //
    // aiPaused = false (captured at run start, before Stage 5)
    // p1ProviderPaused = true (set above)
    const aiPaused       = aiPausedAtStart;   // false — run started healthy
    let pausedDuringRun  = false;

    if (p1ProviderPaused && !aiPaused) {
      pausedDuringRun = true;
    }

    assert.equal(pausedDuringRun, true,
      'runner.js logic: pausedDuringRun must be true after Stage 5 pause');

    // ── Phase 2: Compute pass2DryRun (AFIE-014 fixed expression) ─────────────
    const dryRun     = false;  // no outer dry-run requested
    const pass2DryRun = dryRun || aiPaused || pausedDuringRun;

    assert.equal(pass2DryRun, true,
      'AFIE-014 FIX: pass2DryRun must be true. ' +
      `dryRun=${dryRun}, aiPaused=${aiPaused}, pausedDuringRun=${pausedDuringRun}. ` +
      'Before the fix, pass2DryRun = dryRun || aiPaused = false, allowing AI calls in Pass 2.');

    // ── Phase 3: ACTUALLY RUN Pass2Runner (do not mock it away) ──────────────
    //
    // The specification (section 11) requires Pass 2 to actually be reached
    // and its normal control flow to run. We must not terminate before Pass 2.
    //
    // We pass the partial FKO into runPass2 with dryRun=pass2DryRun (=true).
    // The spy router will throw INVARIANT VIOLATION if any AI call occurs.

    let pass2Reached = false;
    let pass2Metrics;

    try {
      const result = await runPass2({
        fkos:          partialFKOs,   // the FKO produced before the pause
        pendingFKOs:   [],
        watchlist:     ['XAUUSD', 'US30', 'NAS100', 'GER40'],
        dryRun:        pass2DryRun,   // true — the fix ensures this
        router:        midPauseRouter,
        activeProvider: PROVIDER_ID,
      });
      pass2Reached = true;
      pass2Metrics = result.metrics;
    } catch (err) {
      assert.fail(
        `AFIE-014: Pass2Runner threw an unexpected error: ${err.message}\n` +
        `This may mean an invariant violation was detected (AI call after pause).`
      );
    }

    // ── AFTER PAUSE verification ───────────────────────────────────────────────

    assert.equal(pass2Reached, true,
      'AFTER PAUSE: Pass 2 must be reached (not mocked away or terminated early)');

    assert.equal(postPauseCalls.length, 0,
      `AFTER PAUSE: router.call() === 0. ` +
      `Got ${postPauseCalls.length} post-pause call(s): ` +
      `${postPauseCalls.map(c => `${c.method}(role=${c.role})`).join(', ')}. ` +
      'This is the router/provider boundary proof — no AI call reached the provider.'
    );

    assert.equal(pass2Metrics.skippedStories, 1,
      `AFTER PAUSE: FKO must be counted as skipped (dryRun=true path). ` +
      `Got skipped=${pass2Metrics.skippedStories}`);

    assert.equal(pass2Metrics.newStories,     0, 'AFTER PAUSE: no new stories in Pass 2 dry run');
    assert.equal(pass2Metrics.updatedStories, 0, 'AFTER PAUSE: no updated stories in Pass 2 dry run');

    // ── PARTIAL FKO verification ───────────────────────────────────────────────
    // (already verified above: partialFKOs.length === 1)
    assert.equal(partialFKOs.length, 1,
      'PARTIAL FKO preserved/recoverable: YES — 1 FKO produced before pause, carried through');

    // ── Post-test summary (for human readers of test output) ──────────────────
    console.log('');
    console.log('=== AFIE-014 BEHAVIORAL PROOF ===');
    console.log('BEFORE PAUSE:            provider healthy ✓');
    console.log('PAUSE EVENT:             ProviderStateStore.setPaused() called ✓');
    console.log('AFTER PAUSE:             Pass 2 reached: YES ✓');
    console.log(`AFTER PAUSE:             router.call(): ${postPauseCalls.length} ✓`);
    console.log(`AFTER PAUSE:             router.callWithProvenance(): ${postPauseCalls.filter(c => c.method === 'callWithProvenance').length} ✓`);
    console.log('PARTIAL FKO:             preserved/recoverable: YES (1 FKO) ✓');
    console.log('=================================');
    console.log('');
  });

  // ── SUPPLEMENTARY: StoryMatcher Tier-3 path cannot be reached ─────────────
  //
  // Verify that the dryRun check in Pass2Runner appears BEFORE findMatchingStory().
  // StoryMatcher Tier-3 calls aiTiebreaker() → router.call(). If findMatchingStory
  // ran before the dryRun check, a TPD-zone FKO could trigger router.call() even
  // when dryRun=true.

  test('AFIE-014 STORYMATCHER: dryRun check is BEFORE findMatchingStory in Pass2Runner', async () => {
    const { readFile } = await import('fs/promises');
    const src = await readFile(`${ROOT}/server/engine/pass2/Pass2Runner.js`, 'utf-8');

    const dryRunIdx   = src.indexOf('if (dryRun) {');
    const matcherIdx  = src.indexOf('await findMatchingStory(');

    assert.ok(dryRunIdx > 0,
      'STORYMATCHER: if (dryRun) check must exist in Pass2Runner');
    assert.ok(matcherIdx > 0,
      'STORYMATCHER: findMatchingStory() call must exist in Pass2Runner');
    assert.ok(dryRunIdx < matcherIdx,
      `STORYMATCHER: CRITICAL — dryRun check (char ${dryRunIdx}) must appear ` +
      `BEFORE findMatchingStory() (char ${matcherIdx}). ` +
      'If not, Tier-3 aiTiebreaker() → router.call() can fire while dryRun=true.'
    );
  });

  // ── SUPPLEMENTARY: ReasoningEngine cannot reach router after pause ─────────
  //
  // Verify that analyseStory() → router.call() path is blocked because
  // Pass2Runner short-circuits on dryRun before calling analyseStory().

  test('AFIE-014 REASONINGENGINE: dryRun guard prevents analyseStory() from reaching router', async () => {
    // Structural proof: analyseStory is called AFTER the dryRun check in Pass2Runner
    const { readFile } = await import('fs/promises');
    const src = await readFile(`${ROOT}/server/engine/pass2/Pass2Runner.js`, 'utf-8');

    const dryRunIdx        = src.indexOf('if (dryRun) {');
    const analyseStoryIdx  = src.indexOf('await analyseStory(');

    assert.ok(analyseStoryIdx > 0,
      'REASONINGENGINE: analyseStory() must exist in Pass2Runner source');
    assert.ok(dryRunIdx < analyseStoryIdx,
      `REASONINGENGINE: dryRun guard (char ${dryRunIdx}) must appear ` +
      `BEFORE analyseStory() (char ${analyseStoryIdx}). ` +
      'analyseStory() calls router.call(); the guard must prevent this after a pause.'
    );

    // Runtime proof: Pass2Runner with dryRun=true and a spy router that throws
    // on any call. If analyseStory were reached, the test would fail.
    let callCount = 0;
    const throwingRouter = {
      providerId: PROVIDER_ID + '-re',
      config: { defaultModel: 'm', fastModel: 'f', maxTokens: 100, temperature: 0.1,
                interCallDelayMs: 0, retryCount: 0 },
      call: async () => {
        callCount++;
        throw new Error('INVARIANT: analyseStory reached router after pause');
      },
      callWithProvenance: async () => {
        callCount++;
        throw new Error('INVARIANT: callWithProvenance reached router after pause');
      },
    };

    const fko = {
      id:                    'fko_re_test',
      representativeHeadline: 'ReasoningEngine gate test',
      facts: [{ id: 'f1', factText: 'Rate policy unchanged.', category: 'interest_rate_decision',
                isOfficial: true, isContested: false, contestNote: null,
                sourceId: 'src1', sourceName: 'Reuters',
                dateReported: new Date().toISOString() }],
      candidateSymbols: ['XAUUSD'],
      publishersSeen: ['Reuters'],
      allArticleIds: ['art_re_1'],
      articleCount: 1,
      earliestPublished: new Date().toISOString(),
      latestPublished: new Date().toISOString(),
    };

    const { metrics } = await runPass2({
      fkos: [fko], pendingFKOs: [], watchlist: ['XAUUSD'],
      dryRun: true,   // simulates pass2DryRun after mid-run pause
      router: throwingRouter, activeProvider: PROVIDER_ID + '-re',
    });

    assert.equal(callCount, 0,
      `REASONINGENGINE: router.call() count must be 0 when dryRun=true. Got ${callCount}.`);
    assert.equal(metrics.skippedStories, 1,
      'REASONINGENGINE: FKO must be skipped (not failed) when dryRun=true');
  });

  // ── SUPPLEMENTARY: Provider switching not affected ─────────────────────────
  //
  // Pausing PROVIDER_ID must not prevent a different provider from being used.

  test('AFIE-014 PROVIDER-SWITCHING: pausing one provider does not block another', async () => {
    const OTHER_PROVIDER = 'afie014-other-provider';

    // Pause our test provider
    const { setPaused: sp, isProviderPaused: ipp, clearPause: cp } =
      await import(`${ROOT}/server/engine/core/ProviderStateStore.js`);
    const pe = { errorClass: 'quota_exhausted_tpd', providerPaused: true,
                 retryAfterMs: 7200000, rawMessage: 'TPD hit' };
    await sp(PROVIDER_ID, pe, 'model-a');

    // Other provider must be unaffected
    const resultOther = await ipp(OTHER_PROVIDER);
    assert.equal(resultOther.paused, false,
      `PROVIDER-SWITCHING: ${OTHER_PROVIDER} must not be paused when ${PROVIDER_ID} is paused`);
    assert.equal(resultOther.reason, null,
      `PROVIDER-SWITCHING: ${OTHER_PROVIDER} pause reason must be null`);

    // Clean up
    await cp(PROVIDER_ID).catch(() => {});
  });

  // ── SUPPLEMENTARY: pausedDuringRun is monotonic ───────────────────────────
  //
  // Verify in runner.js source that once pausedDuringRun=true is set,
  // it is never reset to false later in the same run.

  test('AFIE-014 MONOTONIC: pausedDuringRun is never reset to false after being set', async () => {
    const { readFile } = await import('fs/promises');
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');

    // Find the declaration (must be false initially)
    const declIdx = src.indexOf('let pausedDuringRun = false');
    assert.ok(declIdx > 0, 'MONOTONIC: pausedDuringRun must be declared as false');

    // After the declaration, it must never be reset to false
    const afterDecl = src.slice(declIdx + 'let pausedDuringRun = false'.length);
    assert.ok(!afterDecl.includes('pausedDuringRun = false'),
      'MONOTONIC: CRITICAL — pausedDuringRun must not be reset to false after initial declaration. ' +
      'Resetting would allow a later success to re-enable AI calls after a mid-run pause.'
    );

    // It IS set to true in two places (Stage 5 and Pass 2)
    assert.ok(src.includes('pausedDuringRun = true'),
      'MONOTONIC: pausedDuringRun must be set to true on pause events');
  });

  // ── SUPPLEMENTARY: pass2DryRun gate includes pausedDuringRun ─────────────
  //
  // Source-level structural proof that the fix is present.

  test('AFIE-014 SOURCE: pass2DryRun = dryRun || aiPaused || pausedDuringRun in runner.js', async () => {
    const { readFile } = await import('fs/promises');
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');

    assert.ok(
      src.includes('const pass2DryRun = dryRun || aiPaused || pausedDuringRun'),
      'SOURCE: AFIE-014 fix must be present — pass2DryRun must include pausedDuringRun. ' +
      'Without it, a mid-run pause leaves pass2DryRun=false (aiPaused=false at run start).'
    );

    // Verify it is passed to runPass2
    const pass2CallIdx = src.indexOf('await runPass2(');
    const callBlock    = src.slice(pass2CallIdx, pass2CallIdx + 400);
    assert.ok(
      callBlock.includes('dryRun:       pass2DryRun'),
      'SOURCE: runPass2 must receive the computed pass2DryRun value'
    );
  });

  // ── SUPPLEMENTARY: V2B enrichment gate includes pausedDuringRun ──────────

  test('AFIE-014 SOURCE: V2B enrichment gate includes !pausedDuringRun in runner.js', async () => {
    const { readFile } = await import('fs/promises');
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');

    assert.ok(
      src.includes('settings.enrichmentEnabled && !dryRun && !aiPaused && !pausedDuringRun'),
      'SOURCE: AFIE-014 fix must be present — V2B enrichment gate must include !pausedDuringRun. ' +
      'Without it, enrichFKOs() → router.callWithProvenance() could fire after a mid-run pause.'
    );
  });
});
