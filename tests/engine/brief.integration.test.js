/**
 * AFIE Morning Brief & SchemaValidator Integration Tests
 *
 * B7-G1: Rewritten from the original V2A synthesizer integration test which
 * tested a pipeline (NarrativeClassifier, ContinuityAnalyser, etc.) that was
 * designed but never implemented in the shipped codebase.
 *
 * This suite tests what actually exists:
 *   - MorningBriefGenerator.generateBrief() — the production brief generation path
 *   - SchemaValidator.validateOutput() — story schema validation
 *
 * All tests are deterministic. The AI call inside generateBrief() is exercised
 * with a null router, which causes the function to return a safe fallback/error
 * result rather than making a live AI call. No network, no AI provider required.
 *
 * The original BriefValidator, NarrativeClassifier, and fixture modules did not
 * exist anywhere in the project. Per Charter §55 and ORPHANED_TESTS.md policy,
 * fake implementations were not created.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { generateBrief }  from '../../server/engine/MorningBriefGenerator.js';
import { validateOutput } from '../../server/engine/output/SchemaValidator.js';

// ─── Fixture stories ──────────────────────────────────────────────────────────

const NOW = new Date().toISOString();

function makeStory(overrides = {}) {
  return {
    id:               'story_fed_001',
    slug:             'fed-rate-decision-uncertainty',
    title:            'Federal Reserve rate path uncertainty continues ahead of September meeting',
    status:           'developing',
    confidence:       { overallScore: 0.78, sourceCount: 4, factCount: 3 },
    pass1:            { clusterId: 'cluster_001', articleCount: 4 },
    pass2:            {
      executiveSummary: 'The Fed is expected to hold at 5.25-5.50%.',
      affectedAssets:   [{ symbol: 'XAUUSD', direction: 'potentially_bullish', strength: 'high' }],
      timeline:         [{ event: 'September FOMC meeting', expectedDate: '2026-09-17' }],
      sources:          ['Reuters', 'Bloomberg'],
      contradictions:   [],
      watchPoints:      [{ point: 'August CPI release', expectedDate: '2026-08-12' }],
      pricedInReasoning: '62% probability of September cut priced in.',
      isProbablyPricedIn: false,
      keyFacts:          [{ factText: 'Fed held rates at 5.25-5.50%', isOfficial: true }],
    },
    executiveSummary: 'The Fed is expected to hold at 5.25-5.50% at the September meeting.',
    affectedAssets:   [{ symbol: 'XAUUSD', direction: 'potentially_bullish', strength: 'high' }],
    timeline:         [{ event: 'September FOMC meeting', expectedDate: '2026-09-17' }],
    sources:          ['Reuters', 'Bloomberg'],
    versionNumber:    3,
    createdAt:        NOW,
    updatedAt:        NOW,
    ...overrides,
  };
}

const SETTINGS = {
  watchlist:            ['XAUUSD', 'EURUSD', 'USDJPY'],
  morningBriefEnabled:  true,
  language:             'en',
};

// ─── MorningBriefGenerator Tests ──────────────────────────────────────────────

describe('MorningBriefGenerator', () => {

  test('generateBrief accepts empty story array without throwing', async () => {
    // null router → no AI call; function must handle gracefully
    await assert.doesNotReject(
      () => generateBrief([], SETTINGS, null),
      'generateBrief must not throw for empty story array'
    );
  });

  test('generateBrief returns an object or throws cleanly with null router', async () => {
    try {
      const result = await generateBrief([makeStory()], SETTINGS, null);
      // If it returns without throwing, it must be an object
      assert.equal(typeof result, 'object', 'generateBrief must return an object');
    } catch (err) {
      // Expected: null router causes an error — just confirm it is an Error instance
      assert.ok(err instanceof Error, 'generateBrief must throw an Error, not a non-Error value');
    }
  });

  test('generateBrief signature accepts stories, settings, router', () => {
    assert.equal(typeof generateBrief, 'function',
      'generateBrief must be a function');
    assert.equal(generateBrief.length, 3,
      'generateBrief must accept 3 parameters: stories, settings, router');
  });

  test('generateBrief does not modify the stories array passed in', async () => {
    const stories  = [makeStory(), makeStory({ id: 'story_002', slug: 'story-two' })];
    const snapshot = JSON.stringify(stories);
    try { await generateBrief(stories, SETTINGS, null); } catch (_) { /* expected */ }
    assert.equal(JSON.stringify(stories), snapshot,
      'generateBrief must not mutate the stories input array');
  });

  test('generateBrief does not modify the settings object passed in', async () => {
    const settings  = { ...SETTINGS };
    const snapshot  = JSON.stringify(settings);
    try { await generateBrief([makeStory()], settings, null); } catch (_) { /* expected */ }
    assert.equal(JSON.stringify(settings), snapshot,
      'generateBrief must not mutate the settings input object');
  });

});

// ─── SchemaValidator Tests ────────────────────────────────────────────────────

describe('SchemaValidator — validateOutput', () => {

  // ── Happy path ──────────────────────────────────────────────────────────────

  test('valid story passes validation', () => {
    const result = validateOutput(makeStory());
    assert.equal(result.valid,    true,  'Valid story must pass validation');
    assert.equal(result.critical, false, 'Valid story must have critical: false');
    assert.equal(result.errors.length, 0, 'Valid story must have 0 errors');
  });

  test('result always has valid, critical, and errors fields', () => {
    const result = validateOutput(makeStory());
    assert.equal(typeof result.valid,    'boolean');
    assert.equal(typeof result.critical, 'boolean');
    assert.ok(Array.isArray(result.errors));
  });

  // ── Critical field failures ─────────────────────────────────────────────────

  for (const field of ['id', 'slug', 'title', 'status', 'confidence', 'pass1', 'pass2']) {
    test(`missing critical field "${field}" → valid: false, critical: true`, () => {
      const story = makeStory();
      delete story[field];
      const result = validateOutput(story);
      assert.equal(result.valid,    false, `Missing "${field}" must fail validation`);
      assert.equal(result.critical, true,  `Missing "${field}" must set critical: true`);
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `Error message must mention "${field}"`
      );
    });
  }

  // ── Warning field failures ──────────────────────────────────────────────────

  for (const field of ['executiveSummary', 'affectedAssets', 'timeline', 'sources']) {
    test(`missing optional field "${field}" → valid: false, critical: false`, () => {
      const story = makeStory();
      delete story[field];
      const result = validateOutput(story);
      assert.equal(result.valid,    false, `Missing "${field}" must fail validation`);
      assert.equal(result.critical, false, `Missing optional "${field}" must not set critical: true`);
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `Error message must mention "${field}"`
      );
    });
  }

  // ── confidence.overallScore ─────────────────────────────────────────────────

  test('confidence.overallScore not a number → valid: false, critical: true', () => {
    const story = makeStory({ confidence: { overallScore: 'high' } });
    const result = validateOutput(story);
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
    assert.ok(result.errors.some(e => e.includes('overallScore')));
  });

  test('confidence.overallScore is a number → passes that check', () => {
    const story = makeStory({ confidence: { overallScore: 0.85 } });
    const result = validateOutput(story);
    assert.ok(
      !result.errors.some(e => e.includes('overallScore')),
      'Numeric overallScore must not produce an overallScore error'
    );
  });

  // ── Multiple missing fields ─────────────────────────────────────────────────

  test('multiple missing fields produce multiple errors', () => {
    const story = makeStory();
    delete story.id;
    delete story.slug;
    delete story.executiveSummary;
    const result = validateOutput(story);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length >= 3,
      `Expected at least 3 errors, got ${result.errors.length}`);
  });

  test('errors array is never null or undefined', () => {
    const result = validateOutput({});
    assert.ok(result.errors !== null && result.errors !== undefined);
    assert.ok(Array.isArray(result.errors));
  });

  // ── Edge cases ──────────────────────────────────────────────────────────────

  test('empty object fails with critical: true', () => {
    const result = validateOutput({});
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
    assert.ok(result.errors.length > 0);
  });

  test('null confidence field → valid: false, critical: true', () => {
    const story = makeStory({ confidence: null });
    const result = validateOutput(story);
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
  });

  test('valid story with numeric overallScore 0 still passes overallScore check', () => {
    const story = makeStory({ confidence: { overallScore: 0 } });
    const result = validateOutput(story);
    // overallScore: 0 is a valid number — must not add an overallScore error
    assert.ok(
      !result.errors.some(e => e.includes('overallScore')),
      'overallScore: 0 is a valid number and must not produce an overallScore error'
    );
  });

});
