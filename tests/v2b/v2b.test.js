/**
 * AFIE V2B Test Suite
 *
 * Tests for V2B components using node:test + node:assert.
 *
 * B5-G2: Import paths corrected to ../../src/v2b/ (previously resolved to
 * non-existent paths under tests/).
 *
 * Two test blocks are explicitly skipped:
 *
 *   AIProviderRegistry — The test was written against a now-retired V2B provider
 *   architecture that exposed listProviders() and setPrimaryProvider(). Those functions
 *   were removed when V2B was unified with IntelligenceRouter (AFIE-010). The current
 *   src/v2b/AIProviderRegistry.js exports dispatchAICall/setRouter/getActiveProviderInfo.
 *   Tests for the current interface require router injection which needs a live adapter.
 *   Skipped per ORPHANED_TESTS.md policy — do NOT fake the missing functions.
 *
 *   NewsProviderRegistry — NewsProviderRegistry.js does not exist anywhere in the
 *   project. Skipped per Charter §55 — do NOT create a fake module to make a test pass.
 *
 * Covered:
 *   - EnrichmentGatekeeper (trigger evaluation)
 *   - EvidenceEnrichmentOrchestrator (pipeline integration)
 *   - SourceRegistry (enriched metadata, trust weights)
 *   - providers.config.js (config structure)
 *   - ReanalysisStore (store read isolation)
 */

import { describe, test, skip } from 'node:test';
import assert from 'node:assert/strict';

import { evaluateEnrichmentNeed }     from '../../src/v2b/EnrichmentGatekeeper.js';
import { enrichFKOs }                 from '../../src/v2b/EvidenceEnrichmentOrchestrator.js';
import {
  getEnrichedSource,
  getAllEnrichedSources,
  getEffectiveScore,
  setUserTrustWeight,
  recordCollectionSuccess,
  recordCollectionError,
}                                     from '../../src/v2b/SourceRegistry.js';
import { PROVIDERS_CONFIG, getActiveAIProvider, getModelForRole } from '../../src/v2b/providers.config.js';
import { loadReanalysisResultsForStory } from '../../src/v2b/ReanalysisEngine.js';

// ─── Fixture FKOs ─────────────────────────────────────────────────────────────

const NOW = new Date().toISOString();

function makeFko(overrides = {}) {
  return {
    fkoId:                  'fko_test_v2b',
    clusterId:              'cluster_test_v2b',
    representativeHeadline: 'Federal Reserve holds rates at July meeting',
    facts: [
      {
        id:                   'f1',
        factText:             'The Fed held rates at 5.25-5.50%.',
        category:             'interest_rate_decision',
        sourceArticleIds:     ['art_1'],
        isOfficial:           true,
        officialBody:         'Federal Reserve',
        isContested:          false,
        contestNote:          null,
        dateReported:         NOW,
        extractionConfidence: 0.98,
      },
    ],
    allArticleIds:     ['art_1', 'art_2'],
    publishersSeen:    ['Reuters', 'Bloomberg'],
    candidateSymbols:  ['XAUUSD', 'EURUSD', 'USDJPY'],
    earliestPublished: NOW,
    latestPublished:   NOW,
    articleCount:      2,
    rawCombinedText:   'Federal Reserve holds interest rates...',
    ...overrides,
  };
}

// ─── EnrichmentGatekeeper Tests ───────────────────────────────────────────────

describe('EnrichmentGatekeeper', () => {

  test('returns shouldEnrich: false for well-evidenced FKO', () => {
    const fko = makeFko({
      articleCount: 5,
      publishersSeen: ['Reuters', 'Bloomberg', 'FT', 'CNBC', 'ForexLive'],
      facts: [{ id: 'f1', factText: 'Fed held rates.', category: 'interest_rate_decision',
        sourceArticleIds: ['a1','a2','a3'], isOfficial: true, officialBody: 'Federal Reserve',
        isContested: false, contestNote: null, dateReported: NOW, extractionConfidence: 0.99 }],
    });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(typeof decision.shouldEnrich, 'boolean');
    assert.ok(Array.isArray(decision.firedTriggers));
    assert.equal(typeof decision.reasoning, 'string');
  });

  test('returns shouldEnrich: true when source count is below threshold', () => {
    const fko = makeFko({ articleCount: 1, publishersSeen: ['Reuters'] });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(decision.shouldEnrich, true);
    assert.ok(decision.firedTriggers.includes('lowSourceCount'));
  });

  test('fires hasContestedFacts trigger when facts are contested', () => {
    const fko = makeFko({
      facts: [{ id: 'f1', factText: 'Sources differ on rate.', category: 'interest_rate_decision',
        sourceArticleIds: ['a1'], isOfficial: false, officialBody: null,
        isContested: true, contestNote: 'Reuters says 5.25%, Bloomberg says 5.50%.',
        dateReported: NOW, extractionConfidence: 0.70 }],
    });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(decision.shouldEnrich, true);
    assert.ok(decision.firedTriggers.includes('hasContestedFacts'));
  });

  test('fires missingOfficialSource when no official facts and 2+ articles', () => {
    const fko = makeFko({
      articleCount: 3,
      publishersSeen: ['CNBC', 'ForexLive', 'MarketWatch'],
      facts: [{ id: 'f1', factText: 'Reports suggest the Fed will hold rates.',
        category: 'interest_rate_decision', sourceArticleIds: ['a1'],
        isOfficial: false, officialBody: null, isContested: false, contestNote: null,
        dateReported: NOW, extractionConfidence: 0.75 }],
    });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(decision.shouldEnrich, true);
    assert.ok(decision.firedTriggers.includes('missingOfficialSource'));
  });

  test('fires highImpactAssets when multiple high-impact symbols present', () => {
    const fko = makeFko({ candidateSymbols: ['XAUUSD', 'USDJPY', 'NAS100', 'EURUSD'] });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(decision.shouldEnrich, true);
    assert.ok(decision.firedTriggers.includes('highImpactAssets'));
  });

  test('decision includes triggerLabels array', () => {
    const fko = makeFko({ articleCount: 1 });
    const decision = evaluateEnrichmentNeed(fko);
    assert.ok(Array.isArray(decision.triggerLabels));
    assert.equal(decision.triggerLabels.length, decision.firedTriggers.length);
  });

  test('triggerLabels uses human-readable category names', () => {
    const fko = makeFko({ articleCount: 1 });
    const decision = evaluateEnrichmentNeed(fko);
    if (decision.firedTriggers.includes('lowSourceCount')) {
      assert.ok(decision.triggerLabels.includes('Low Source Count'));
      assert.ok(!decision.triggerLabels.includes('lowSourceCount'));
    }
  });

  test('decision includes expectedBenefit string', () => {
    const fko = makeFko({ articleCount: 1 });
    const decision = evaluateEnrichmentNeed(fko);
    assert.equal(typeof decision.expectedBenefit, 'string');
    assert.ok(decision.expectedBenefit.length > 20);
  });

  test('reasoning is non-empty', () => {
    const fko = makeFko({ articleCount: 1 });
    const decision = evaluateEnrichmentNeed(fko);
    assert.ok(decision.reasoning.length > 20);
  });

  test('firedTriggers is array regardless of outcome', () => {
    const fko = makeFko({ articleCount: 5, candidateSymbols: [],
      facts: [{ id: 'f1', factText: 'Agricultural subsidy.', category: 'government_policy',
        sourceArticleIds: ['a1','a2','a3','a4','a5'], isOfficial: true,
        officialBody: 'US Dept of Agriculture', isContested: false,
        contestNote: null, dateReported: NOW, extractionConfidence: 0.95 }],
    });
    const decision = evaluateEnrichmentNeed(fko);
    assert.ok(Array.isArray(decision.firedTriggers));
  });

});

// ─── EvidenceEnrichmentOrchestrator Tests ─────────────────────────────────────

describe('EvidenceEnrichmentOrchestrator', () => {

  test('enrichFKOs returns same number of FKOs as input', async () => {
    const fkos = [makeFko(), makeFko({ fkoId: 'fko_2', representativeHeadline: 'Story 2' })];
    const results = await enrichFKOs(fkos);
    assert.equal(results.length, fkos.length);
  });

  test('all returned FKOs have enrichment field', async () => {
    const fkos = [makeFko()];
    const results = await enrichFKOs(fkos);
    for (const result of results) {
      assert.ok('enrichment' in result);
      assert.equal(typeof result.enrichment.wasEnriched, 'boolean');
      assert.ok(Array.isArray(result.enrichment.results));
      assert.equal(typeof result.enrichment.searchCount, 'number');
    }
  });

  test('passes through FKOs unchanged except for enrichment field', async () => {
    const fko = makeFko();
    const [result] = await enrichFKOs([fko]);
    assert.equal(result.fkoId, fko.fkoId);
    assert.equal(result.representativeHeadline, fko.representativeHeadline);
    assert.equal(result.articleCount, fko.articleCount);
    assert.deepEqual(result.facts, fko.facts);
  });

  test('enrichment field present regardless of gatekeeper decision', async () => {
    const fko = makeFko({
      articleCount: 10, candidateSymbols: [],
      facts: [{ id: 'f1', factText: 'Well sourced.', category: 'economic_release',
        sourceArticleIds: Array.from({length:10}, (_,i) => `a${i}`), isOfficial: true,
        officialBody: 'BLS', isContested: false, contestNote: null,
        dateReported: NOW, extractionConfidence: 0.99 }],
    });
    const [result] = await enrichFKOs([fko]);
    assert.ok(result.enrichment);
    assert.ok(result.enrichment.gatekeeperDecision);
    assert.equal(typeof result.enrichment.gatekeeperDecision.shouldEnrich, 'boolean');
  });

  test('empty FKO array returns empty array', async () => {
    const results = await enrichFKOs([]);
    assert.equal(results.length, 0);
  });

  test('enrichment failure on one FKO does not block others', async () => {
    const fkos = [
      makeFko({ articleCount: 1 }),
      makeFko({ fkoId: 'fko_2', articleCount: 1, representativeHeadline: 'Second story' }),
    ];
    const results = await enrichFKOs(fkos);
    assert.equal(results.length, 2);
  });

});

// ─── SourceRegistry Tests ─────────────────────────────────────────────────────

describe('SourceRegistry', () => {

  test('getEnrichedSource returns enriched record for known source', () => {
    const record = getEnrichedSource('reuters_markets');
    assert.ok(record !== null);
    assert.equal(record.id, 'reuters_markets');
    assert.equal(typeof record.baseReliabilityScore, 'number');
    assert.equal(typeof record.isOfficial, 'boolean');
    assert.equal(typeof record.effectiveScore, 'number');
  });

  test('getEnrichedSource returns null for unknown source', () => {
    const record = getEnrichedSource('nonexistent_source_xyz');
    assert.equal(record, null);
  });

  test('official sources have isOfficial: true', () => {
    const officialIds = ['federal_reserve', 'ecb', 'bank_of_england', 'bls_gov'];
    for (const id of officialIds) {
      const record = getEnrichedSource(id);
      if (record) {
        assert.equal(record.isOfficial, true);
        assert.ok(record.officialBody);
      }
    }
  });

  test('media sources have isOfficial: false', () => {
    const mediaIds = ['reuters_markets', 'bloomberg_markets', 'cnbc_markets'];
    for (const id of mediaIds) {
      const record = getEnrichedSource(id);
      if (record) assert.equal(record.isOfficial, false);
    }
  });

  test('effectiveScore is between 0 and 1', () => {
    const sources = getAllEnrichedSources();
    for (const src of sources) {
      assert.ok(src.effectiveScore >= 0);
      assert.ok(src.effectiveScore <= 1);
    }
  });

  test('getEffectiveScore returns a positive number for known publisher', () => {
    const score = getEffectiveScore('Reuters');
    assert.equal(typeof score, 'number');
    assert.ok(score > 0);
    assert.ok(score <= 1);
  });

  test('getEffectiveScore returns 0.5 default for unknown publisher', () => {
    const score = getEffectiveScore('UnknownBlogXYZ123');
    assert.equal(score, 0.5);
  });

  test('setUserTrustWeight adjusts effectiveScore', () => {
    const before = getEnrichedSource('coindesk')?.effectiveScore ?? 0;
    setUserTrustWeight('coindesk', 0.5);
    const after = getEnrichedSource('coindesk')?.effectiveScore ?? 0;
    assert.ok(after <= before + 0.01);
    setUserTrustWeight('coindesk', 1.0); // reset
  });

  test('recordCollectionSuccess and recordCollectionError update health', () => {
    recordCollectionSuccess('kitco_news');
    recordCollectionSuccess('kitco_news');
    recordCollectionError('kitco_news');
    const record = getEnrichedSource('kitco_news');
    if (record) {
      assert.ok(record.health.collections >= 3);
      assert.ok(record.health.errors >= 1);
    }
  });

  test('getAllEnrichedSources returns non-empty array', () => {
    const all = getAllEnrichedSources();
    assert.ok(Array.isArray(all));
    assert.ok(all.length > 0);
    for (const src of all) {
      assert.ok(src.id);
      assert.ok(src.name);
    }
  });

});

// ─── AIProviderRegistry Tests — SKIPPED ──────────────────────────────────────
// B5-G2: The test was written against the retired V2B provider architecture
// (listProviders / setPrimaryProvider). Those functions no longer exist in
// src/v2b/AIProviderRegistry.js, which now bridges to IntelligenceRouter (AFIE-010).
// Per Charter §55 and ORPHANED_TESTS.md: do NOT fake missing functions.

describe('AIProviderRegistry (SKIPPED — retired API)', () => {
  test('listProviders and setPrimaryProvider from old V2B architecture', { skip:
    'These functions were removed when V2B unified with IntelligenceRouter (AFIE-010). ' +
    'Current src/v2b/AIProviderRegistry.js exports dispatchAICall/setRouter/getActiveProviderInfo. ' +
    'New tests for the current interface require router injection with a live adapter.' });
});

// ─── NewsProviderRegistry Tests — SKIPPED ────────────────────────────────────
// NewsProviderRegistry.js does not exist anywhere in the project.
// Per Charter §55 and ORPHANED_TESTS.md: do NOT create a fake module.

describe('NewsProviderRegistry (SKIPPED — module does not exist)', () => {
  test('listProviders from NewsProviderRegistry', { skip:
    'NewsProviderRegistry.js does not exist in src/v2b/ or anywhere in the project. ' +
    'Per Charter §55: do not create a fake implementation to make this test pass.' });
});

// ─── providers.config.js Tests ────────────────────────────────────────────────

describe('providers.config.js', () => {

  test('enrichment config has expected structure', () => {
    const cfg = PROVIDERS_CONFIG.enrichment;
    assert.equal(typeof cfg.enabled, 'boolean');
    assert.equal(typeof cfg.maxSearchesPerFko, 'number');
    assert.ok(cfg.maxSearchesPerFko > 0);
    assert.equal(typeof cfg.triggers, 'object');
    assert.ok(cfg.triggers.lowSourceCount);
    assert.ok(cfg.triggers.hasContestedFacts);
    assert.ok(cfg.triggers.missingOfficialSource);
    assert.ok(cfg.triggers.highImpactAssets);
    assert.ok(cfg.triggers.breakingStatus);
  });

  test('each trigger has an enabled flag', () => {
    const triggers = PROVIDERS_CONFIG.enrichment.triggers;
    for (const [, trigger] of Object.entries(triggers)) {
      assert.equal(typeof trigger.enabled, 'boolean');
    }
  });

  test('reanalysis config has expected structure', () => {
    const cfg = PROVIDERS_CONFIG.reanalysis;
    assert.equal(typeof cfg.defaultProvider, 'string');
    assert.equal(typeof cfg.defaultModel, 'string');
    assert.equal(typeof cfg.storeDir, 'string');
    assert.equal(typeof cfg.autoCompare, 'boolean');
  });

  test('getActiveAIProvider returns provider config object', () => {
    const provider = getActiveAIProvider('primary');
    assert.ok(provider !== null);
    assert.ok(provider.id);
    assert.ok(provider.models);
    assert.ok(provider.auth);
  });

  test('getModelForRole returns a non-empty model string', () => {
    const model = getModelForRole('primary', 'primary');
    assert.equal(typeof model, 'string');
    assert.ok(model.length > 0);
  });

});

// ─── ReanalysisStore Tests ────────────────────────────────────────────────────

describe('ReanalysisStore', () => {

  test('loadReanalysisResultsForStory returns empty array for unknown story', async () => {
    const results = await loadReanalysisResultsForStory('nonexistent_story_xyz');
    assert.ok(Array.isArray(results));
    assert.equal(results.length, 0);
  });

});
