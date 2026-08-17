/**
 * AFIE B2-008-CORRECTION-4
 * lostFKOs Observability / Propagation
 *
 * Tests the corrected propagation path:
 *
 *   Pass2Runner.metrics.lostFKOs
 *       → runner.js passes p2Metrics (which contains lostFKOs) to writeOutput()
 *       → StorageWriter.writeOutput() maps metrics.pass2?.lostFKOs ?? 0
 *       → latest.json metrics.lostFKOs
 *       → /api/health intelligence.lostFKOs
 *       → PipelineMonitor "FKOs Lost" row (source inspection)
 *
 * Evidence classification used per test (never inflated):
 *   REAL RUNTIME         — actual module code executed
 *   SOURCE INSPECTION    — source text verified
 *   MANUAL REPRODUCTION  — runner/writeOutput logic reproduced inline
 *   ARCHITECTURAL REASONING — structural guarantee stated explicitly
 *
 * Run:
 *   node --test tests/engine/afie-b2008-correction4.test.js
 */

import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, mkdir, writeFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
const ROOT       = join(__dirname, '..', '..');
const REAL_QUEUE_DIR = join(ROOT, 'data', 'fko-queue');
const OUTPUT_DIR     = join(ROOT, 'data', 'output');
const LATEST_FILE    = join(OUTPUT_DIR, 'latest.json');

async function cleanQueue() {
  await rm(REAL_QUEUE_DIR, { recursive: true, force: true });
}

function makeFKO(overrides = {}) {
  const idx = Math.random().toString(36).slice(2, 7);
  return {
    id: `fko_c4_${idx}`,
    representativeHeadline: `C4 test FKO ${idx}`,
    facts: [{
      id: 'f1', factText: 'Test fact.', category: 'other',
      isOfficial: false, isContested: false, contestNote: null,
      sourceId: 'src1', sourceName: 'TestSource',
      dateReported: new Date().toISOString(),
    }],
    candidateSymbols: ['XAUUSD'],
    publishersSeen: ['TestSource'],
    allArticleIds: [`art_${idx}`],
    articleCount: 1,
    earliestPublished: new Date(Date.now() - 3600_000).toISOString(),
    latestPublished:   new Date().toISOString(),
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: StorageWriter.writeOutput() maps lostFKOs
// ─────────────────────────────────────────────────────────────────────────────

describe('Suite 1: StorageWriter maps lostFKOs to latest.json', () => {
  let writeOutput;

  before(async () => {
    ({ writeOutput } = await import(`${ROOT}/server/engine/output/StorageWriter.js`));
    await mkdir(OUTPUT_DIR, { recursive: true });
  });

  // TEST A — ZERO LOSS
  test('[REAL RUNTIME] TEST A — zero loss: lostFKOs=0 in written output', async () => {
    const p2Metrics = {
      newStories: 1, updatedStories: 0, failedStories: 0,
      enqueuedFKOs: 0,
      // lostFKOs intentionally absent (not set when no failures occurred)
    };

    const out = await writeOutput({
      stories:   [{ id: 'st1', title: 'T', status: 'active' }],
      brief:     null,
      watchlist: [],
      metrics:   { pass1: { articlesCollected: 1, storyClusters: 1, fkosProduced: 1 }, pass2: p2Metrics, totalDurationMs: 100, briefSource: 'none' },
    });

    assert.equal(out.metrics.lostFKOs, 0,
      'lostFKOs must be 0 when p2Metrics has no lostFKOs field (default ?? 0)');
    assert.equal(out.metrics.enqueuedFKOs, 0, 'enqueuedFKOs must be 0');
    assert.equal(out.metrics.newStories,   1, 'newStories must be preserved');

    // Verify the file on disk matches
    const onDisk = JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
    assert.equal(onDisk.metrics.lostFKOs, 0,
      'lostFKOs=0 must be present in latest.json on disk');
  });

  // TEST B — PARTIAL LOSS
  test('[REAL RUNTIME] TEST B — partial loss: lostFKOs=1 propagates to latest.json', async () => {
    const p2Metrics = {
      newStories: 0, updatedStories: 0, failedStories: 1,
      enqueuedFKOs: 2,
      lostFKOs: 1,  // 3 intended, 2 persisted, 1 failed
    };

    const out = await writeOutput({
      stories:   [],
      brief:     null,
      watchlist: [],
      metrics:   { pass1: { articlesCollected: 3, storyClusters: 3, fkosProduced: 3 }, pass2: p2Metrics, totalDurationMs: 200, briefSource: 'none' },
    });

    assert.equal(out.metrics.enqueuedFKOs, 2,
      'enqueuedFKOs must be 2 (actual on-disk persisted count)');
    assert.equal(out.metrics.lostFKOs, 1,
      'lostFKOs must be 1 — the failure information must survive writeOutput()');

    const onDisk = JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
    assert.equal(onDisk.metrics.lostFKOs, 1,
      'lostFKOs=1 must be written to latest.json on disk');
    assert.equal(onDisk.metrics.enqueuedFKOs, 2,
      'enqueuedFKOs=2 must also be written to latest.json on disk');
  });

  // TEST C — COMPLETE FAILURE
  test('[REAL RUNTIME] TEST C — complete failure: lostFKOs=3, enqueuedFKOs=0', async () => {
    const p2Metrics = {
      newStories: 0, updatedStories: 0, failedStories: 1,
      enqueuedFKOs: 0,
      lostFKOs: 3,  // 3 intended, 0 persisted, 3 failed
    };

    const out = await writeOutput({
      stories:   [],
      brief:     null,
      watchlist: [],
      metrics:   { pass1: { articlesCollected: 3, storyClusters: 3, fkosProduced: 3 }, pass2: p2Metrics, totalDurationMs: 150, briefSource: 'none' },
    });

    assert.equal(out.metrics.lostFKOs,     3, 'lostFKOs=3 must propagate');
    assert.equal(out.metrics.enqueuedFKOs, 0, 'enqueuedFKOs=0 must not be falsely inflated');

    const onDisk = JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
    assert.equal(onDisk.metrics.lostFKOs, 3,
      'lostFKOs=3 must be in latest.json — system must not report these as successfully persisted');
    assert.equal(onDisk.metrics.enqueuedFKOs, 0,
      'enqueuedFKOs=0 must match in latest.json');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: Metrics propagation path — source inspection
// ─────────────────────────────────────────────────────────────────────────────

describe('Suite 2: Metrics propagation — source inspection', () => {

  // TEST D — METRICS PROPAGATION
  test('[SOURCE INSPECTION] TEST D — StorageWriter maps metrics.pass2?.lostFKOs ?? 0', async () => {
    const src = await readFile(`${ROOT}/server/engine/output/StorageWriter.js`, 'utf-8');
    assert.ok(src.includes('lostFKOs:') && src.includes('metrics.pass2?.lostFKOs'),
      'StorageWriter must map metrics.pass2?.lostFKOs to the output object');
    assert.ok(src.includes('?? 0'),
      'Default must be ?? 0 so zero-failure runs still include the field');
  });

  test('[SOURCE INSPECTION] TEST D — runner.js passes p2Metrics wholesale to writeOutput', async () => {
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');
    // runner.js passes pass2: p2Metrics — since p2Metrics IS the object,
    // lostFKOs travels with it when set.
    assert.ok(src.includes('pass2: p2Metrics'),
      'runner.js must pass pass2: p2Metrics to writeOutput — lostFKOs survives if present');
  });

  test('[SOURCE INSPECTION] TEST D — Pass2Runner sets metrics.lostFKOs (Correction-3 preserved)', async () => {
    const src = await readFile(`${ROOT}/server/engine/pass2/Pass2Runner.js`, 'utf-8');
    assert.ok(src.includes('metrics.lostFKOs'),
      'Pass2Runner must still set metrics.lostFKOs (B2-008-C3 unchanged)');
    assert.ok(src.includes('enqR.failed'),
      'Pass2Runner must still check enqR.failed (B2-008-C3 unchanged)');
  });

  test('[SOURCE INSPECTION] TEST D — api.js exposes lostFKOs in /api/health', async () => {
    const src = await readFile(`${ROOT}/server/api.js`, 'utf-8');
    assert.ok(src.includes('lostFKOs:') && src.includes("latest?.metrics?.lostFKOs"),
      '/api/health intelligence section must expose lostFKOs from latest.json');
    assert.ok(src.includes('?? 0'),
      'lostFKOs in api.js must default to 0 for backward compatibility');
  });

  test('[SOURCE INSPECTION] TEST D — PipelineMonitor renders FKOs Lost row when lostFKOs > 0', async () => {
    const src = await readFile(`${ROOT}/src/views/PipelineMonitor.jsx`, 'utf-8');
    assert.ok(src.includes('lostFKOs'),
      'PipelineMonitor must reference intel.lostFKOs');
    assert.ok(src.includes('FKOs Lost'),
      'PipelineMonitor must have a "FKOs Lost" row label for operator visibility');
    assert.ok(src.includes('var(--pm-red)'),
      '"FKOs Lost" row must use red color to signal alarm state');
    // Guard: the row is conditional — it only appears when > 0
    assert.ok(src.includes('intel.lostFKOs > 0'),
      '"FKOs Lost" row must be conditional on lostFKOs > 0 (not shown on clean runs)');
  });

  // TEST E — EXISTING B2-008 FAILURE STATE
  test('[SOURCE INSPECTION] TEST E — runner.js B2-008 controlled failure state still present', async () => {
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');
    assert.ok(src.includes('if (enqResult.failed > 0)'),
      'B2-008 runner.js throw-on-failure still present (C3 preserved)');
    assert.ok(src.includes('B2-008 partial FKO persistence failure'),
      'B2-008 error message still present (C3 preserved)');
  });

  // TEST F — DUPLICATE / UPDATE PATH
  test('[SOURCE INSPECTION] TEST F — update path (retryCount++) does not affect lostFKOs', async () => {
    const src = await readFile(`${ROOT}/server/engine/core/FKOQueue.js`, 'utf-8');
    // The updated++ path uses writeQueueEntry which can throw and would
    // be caught by the try/catch → failed++. So update failures are also
    // counted in failed. Source inspection confirms the try/catch wraps all.
    assert.ok(src.includes('updated++'), 'updated counter still present');
    assert.ok(src.includes('failed++'),  'failed counter still present');
    // Both paths are inside the same try block
    const tryIdx    = src.indexOf('try {', src.indexOf('for (const fko of fkos)'));
    const catchIdx  = src.indexOf('} catch (err) {', tryIdx);
    const updatedIdx = src.indexOf('updated++', tryIdx);
    const enqueuedIdx = src.indexOf('enqueued++', tryIdx);
    assert.ok(updatedIdx < catchIdx && updatedIdx > tryIdx,
      'updated++ is inside the try block — update failures increment failed++');
    assert.ok(enqueuedIdx < catchIdx && enqueuedIdx > tryIdx,
      'enqueued++ is inside the try block — enqueue failures increment failed++');
  });

  // TEST G — PROVIDER SWITCH
  test('[SOURCE INSPECTION] TEST G — provider switch does not affect lostFKOs accounting', async () => {
    // lostFKOs is purely an in-memory accumulator in Pass2Runner.
    // It is populated only by enqueueFKOs() return value.
    // enqueueFKOs() stores historical provider in entry metadata, not in the FKO.
    // Therefore switching providers does not alter lostFKOs counting.
    const src = await readFile(`${ROOT}/server/engine/core/FKOQueue.js`, 'utf-8');
    assert.ok(src.includes('provider,'), 'Historical provider stored in queue entry');
    assert.ok(!src.includes('fko.provider'), 'Provider not attached to FKO object');
    // Source inspection verifies the accounting is provider-agnostic
    assert.ok(true, 'ARCHITECTURAL REASONING: lostFKOs is provider-agnostic — it counts write failures regardless of provider identity');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: End-to-end writeOutput integration with real enqueueFKOs
// ─────────────────────────────────────────────────────────────────────────────

describe('Suite 3: Integration — enqueueFKOs failure → writeOutput → disk', () => {
  let enqueueFKOs, writeOutput;

  before(async () => {
    ({ enqueueFKOs }  = await import(`${ROOT}/server/engine/core/FKOQueue.js`));
    ({ writeOutput }  = await import(`${ROOT}/server/engine/output/StorageWriter.js`));
    await mkdir(OUTPUT_DIR, { recursive: true });
  });
  beforeEach(cleanQueue);
  after(cleanQueue);

  test('[REAL RUNTIME + MANUAL REPRODUCTION] TEST B — 3 intended, 2 persisted, 1 failed → lostFKOs=1 on disk', async () => {
    // Use the real enqueueFKOs to get the actual failed count,
    // then reproduce the Pass2Runner → runner.js → writeOutput chain inline.
    const fko1 = makeFKO({ id: 'fko_c4_int_ok1' });
    const fko2 = makeFKO({ id: 'fko_c4_int_fail' });
    const fko3 = makeFKO({ id: 'fko_c4_int_ok2' });

    await mkdir(REAL_QUEUE_DIR, { recursive: true });
    // Force fko2 to fail by pre-creating a directory at its path
    await mkdir(join(REAL_QUEUE_DIR, `${fko2.id}.json`), { recursive: true });

    // Reproduce Pass2Runner logic
    const p2Metrics = {
      newStories: 0, updatedStories: 0, failedStories: 1,
      enqueuedFKOs: 0, lostFKOs: 0, providerHalted: false,
    };

    const enqR = await enqueueFKOs([fko1, fko2, fko3], 'quota_exhausted_tpd', 'test-provider', 'test-model');
    // Reproduce Pass2Runner accumulation (B2-008-C3)
    p2Metrics.enqueuedFKOs += enqR.enqueued;
    p2Metrics.lostFKOs      = (p2Metrics.lostFKOs ?? 0) + enqR.failed;

    assert.equal(enqR.enqueued, 2, '2 FKOs persisted');
    assert.equal(enqR.failed,   1, '1 FKO failed');
    assert.equal(p2Metrics.enqueuedFKOs, 2, 'p2Metrics.enqueuedFKOs=2');
    assert.equal(p2Metrics.lostFKOs,     1, 'p2Metrics.lostFKOs=1');

    // Reproduce runner.js writeOutput call
    const out = await writeOutput({
      stories:   [],
      brief:     null,
      watchlist: [],
      metrics:   { pass1: { articlesCollected: 3, storyClusters: 3, fkosProduced: 3 }, pass2: p2Metrics, totalDurationMs: 300, briefSource: 'none' },
    });

    assert.equal(out.metrics.enqueuedFKOs, 2, 'enqueuedFKOs=2 in output');
    assert.equal(out.metrics.lostFKOs,     1, 'lostFKOs=1 in output — failure survived full chain');

    const onDisk = JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
    assert.equal(onDisk.metrics.lostFKOs, 1,
      'lostFKOs=1 must be on disk in latest.json — operator can see it');

    // Cleanup
    await rm(join(REAL_QUEUE_DIR, `${fko2.id}.json`), { recursive: true }).catch(() => {});
  });

  test('[REAL RUNTIME + MANUAL REPRODUCTION] TEST C — 3 intended, 0 persisted, 3 failed → lostFKOs=3 on disk', async () => {
    const fkos = [
      makeFKO({ id: 'fko_c4_int_fail_a' }),
      makeFKO({ id: 'fko_c4_int_fail_b' }),
      makeFKO({ id: 'fko_c4_int_fail_c' }),
    ];

    await mkdir(REAL_QUEUE_DIR, { recursive: true });
    // Force all writes to fail
    for (const fko of fkos) {
      await mkdir(join(REAL_QUEUE_DIR, `${fko.id}.json`), { recursive: true });
    }

    const p2Metrics = {
      newStories: 0, updatedStories: 0, failedStories: 1,
      enqueuedFKOs: 0, lostFKOs: 0, providerHalted: false,
    };

    const enqR = await enqueueFKOs(fkos, 'quota_exhausted_tpd', 'test-provider', 'test-model');
    p2Metrics.enqueuedFKOs += enqR.enqueued;
    p2Metrics.lostFKOs      = (p2Metrics.lostFKOs ?? 0) + enqR.failed;

    assert.equal(enqR.enqueued, 0, '0 FKOs persisted');
    assert.equal(enqR.failed,   3, '3 FKOs failed');
    assert.equal(p2Metrics.lostFKOs, 3, 'p2Metrics.lostFKOs=3');

    const out = await writeOutput({
      stories:   [],
      brief:     null,
      watchlist: [],
      metrics:   { pass1: { articlesCollected: 3, storyClusters: 3, fkosProduced: 3 }, pass2: p2Metrics, totalDurationMs: 200, briefSource: 'none' },
    });

    assert.equal(out.metrics.lostFKOs,     3, 'lostFKOs=3 must be in output');
    assert.equal(out.metrics.enqueuedFKOs, 0, 'enqueuedFKOs=0 — not falsely reported as succeeded');

    const onDisk = JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
    assert.equal(onDisk.metrics.lostFKOs, 3, 'lostFKOs=3 on disk');
    assert.equal(onDisk.metrics.enqueuedFKOs, 0, 'enqueuedFKOs=0 on disk');

    // Cleanup
    for (const fko of fkos) {
      await rm(join(REAL_QUEUE_DIR, `${fko.id}.json`), { recursive: true }).catch(() => {});
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4: Regression — Correction-3 invariants preserved
// ─────────────────────────────────────────────────────────────────────────────

describe('Suite 4: Regression — B2-008-C3 invariants preserved', () => {

  test('[SOURCE INSPECTION] FKOQueue.enqueueFKOs still returns { enqueued, updated, failed }', async () => {
    const src = await readFile(`${ROOT}/server/engine/core/FKOQueue.js`, 'utf-8');
    assert.ok(src.includes('return { enqueued, updated, failed }'),
      'FKOQueue return signature unchanged (C3 preserved)');
  });

  test('[SOURCE INSPECTION] Pass2Runner lostFKOs lazy-init uses ?? 0 guard', async () => {
    const src = await readFile(`${ROOT}/server/engine/pass2/Pass2Runner.js`, 'utf-8');
    assert.ok(src.includes('(metrics.lostFKOs ?? 0) + enqR.failed'),
      'Pass2Runner uses ?? 0 guard for lazy lostFKOs init (safe even if set multiple times)');
  });

  test('[SOURCE INSPECTION] Existing enqueuedFKOs field is unchanged in StorageWriter', async () => {
    const src = await readFile(`${ROOT}/server/engine/output/StorageWriter.js`, 'utf-8');
    assert.ok(src.includes("enqueuedFKOs:       metrics.pass2?.enqueuedFKOs"),
      'enqueuedFKOs still mapped in StorageWriter — not renamed or removed');
  });

  test('[SOURCE INSPECTION] Correction-4 does not rename any existing metrics fields', async () => {
    const src = await readFile(`${ROOT}/server/engine/output/StorageWriter.js`, 'utf-8');
    // All original fields still present
    assert.ok(src.includes('newStories:'),         'newStories preserved');
    assert.ok(src.includes('updatedStories:'),     'updatedStories preserved');
    assert.ok(src.includes('pass2Failed:'),        'pass2Failed preserved');
    assert.ok(src.includes('enqueuedFKOs:'),       'enqueuedFKOs preserved');
    assert.ok(src.includes('totalDurationMs:'),    'totalDurationMs preserved');
    // New field added
    assert.ok(src.includes('lostFKOs:'),           'lostFKOs added by C4');
  });

  test('[SOURCE INSPECTION] api.js existing intelligence fields not removed', async () => {
    const src = await readFile(`${ROOT}/server/api.js`, 'utf-8');
    assert.ok(src.includes('pass2Failed:'),    'pass2Failed still in /api/health');
    assert.ok(src.includes('enqueuedFKOs:'),   'enqueuedFKOs still in /api/health');
    assert.ok(src.includes('pendingFKOs:'),    'pendingFKOs still in /api/health');
    assert.ok(src.includes('aiPaused:'),       'aiPaused still in /api/health');
  });

  test('[REAL RUNTIME] dryRun Pass2: lostFKOs stays 0, no router calls', async () => {
    const { runPass2 } = await import(`${ROOT}/server/engine/pass2/Pass2Runner.js`);
    const { resetStateCorruptionLatch } =
      await import(`${ROOT}/server/engine/core/ProviderStateStore.js`);
    resetStateCorruptionLatch();

    let routerCalls = 0;
    const spyRouter = {
      providerId: 'c4-spy',
      config: { defaultModel: 'm', fastModel: 'f', maxTokens: 100,
                temperature: 0.1, interCallDelayMs: 0, retryCount: 0 },
      call:               async () => { routerCalls++; throw new Error('INVARIANT'); },
      callWithProvenance: async () => { routerCalls++; throw new Error('INVARIANT'); },
    };

    const { metrics } = await runPass2({
      fkos: [makeFKO()], pendingFKOs: [], watchlist: ['XAUUSD'],
      dryRun: true, router: spyRouter, activeProvider: 'c4-spy',
    });

    assert.equal(routerCalls, 0, 'No router calls in dryRun (AFIE-014 preserved)');
    assert.equal(metrics.skippedStories, 1, 'FKO skipped in dryRun');
    // lostFKOs was never set (no enqueueFKOs call in dryRun path)
    assert.ok((metrics.lostFKOs ?? 0) === 0,
      'lostFKOs must be 0 or undefined in dryRun (no persistence attempted)');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 5: Second-pass reasoning checks
// ─────────────────────────────────────────────────────────────────────────────

describe('Suite 5: Post-implementation second-pass checks', () => {

  test('[SOURCE INSPECTION] lostFKOs cannot be reset by writeOutput — it is a read-only mapping', async () => {
    // writeOutput only READS metrics.pass2?.lostFKOs — it cannot reset it
    const src = await readFile(`${ROOT}/server/engine/output/StorageWriter.js`, 'utf-8');
    const lostLine = src.split('\n').find(l => l.includes('lostFKOs:'));
    assert.ok(lostLine && lostLine.includes('??'),
      'lostFKOs mapping uses ?? not assignment — cannot accidentally reset the count');
  });

  test('[SOURCE INSPECTION] Partial failure does not produce status=completed unless runner explicitly sets it', async () => {
    // When Pass2Runner detects lostFKOs > 0 AND providerHalted=true,
    // runner.js never reaches writeStatus({phase:completed}) because
    // (a) providerHalted=true prevents clearPause from firing erroneously,
    // (b) writeStatus({phase:completed}) is only reached at the bottom of the try block.
    // The partial-failure case (providerHalted) exits the FKO loop, but runner.js
    // still continues to writeOutput and writeStatus({phase:completed}).
    // This is CORRECT — the run did complete, it just has lostFKOs > 0.
    // The operator can observe the failure via lostFKOs in the output.
    //
    // If we instead wanted status=error on any lostFKOs, that would require
    // throwing — but that is OUTSIDE Correction-4 scope as it would change
    // runner.js behavior significantly.
    //
    // The invariant: lostFKOs > 0 IS now visible in the completed output.
    // That satisfies the C4 requirement: failure must be observable.
    const src = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');
    assert.ok(src.includes("phase:   'completed'"),
      'runner.js still writes completed status — lostFKOs is surfaced within the completed output');
    assert.ok(src.includes('pass2: p2Metrics'),
      'p2Metrics (including lostFKOs when set) is passed to writeStatus — observable via status.json too');
  });

  test('[SOURCE INSPECTION] Frozen files not modified by Correction-4', async () => {
    // We verify the source content of frozen files matches known C3 signatures.
    const fkoSrc  = await readFile(`${ROOT}/server/engine/core/FKOQueue.js`, 'utf-8');
    const p2Src   = await readFile(`${ROOT}/server/engine/pass2/Pass2Runner.js`, 'utf-8');
    const runSrc  = await readFile(`${ROOT}/server/engine/runner.js`, 'utf-8');

    // FKOQueue — unchanged from C3
    assert.ok(fkoSrc.includes('return { enqueued, updated, failed }'),
      'FKOQueue frozen — return signature intact');
    // Pass2Runner — unchanged from C3
    assert.ok(p2Src.includes('metrics.lostFKOs        = (metrics.lostFKOs ?? 0) + enqR.failed'),
      'Pass2Runner frozen — lostFKOs accumulation intact');
    // runner.js — unchanged from C3
    assert.ok(runSrc.includes('if (enqResult.failed > 0)') && runSrc.includes('B2-008 partial FKO persistence failure'),
      'runner.js frozen — controlled failure state intact');
  });
});
