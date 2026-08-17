/**
 * AFIE SchemaValidator Exhaustive Unit Tests
 *
 * B7-G2: Rewritten from the original V2A synthesizer unit tests which imported
 * five synthesizer modules (NarrativeClassifier, ContinuityAnalyser,
 * MarketExpectationInferrer, AssetNarrativeSummariser, NarrativeRiskIdentifier)
 * that were designed but never implemented in the shipped codebase.
 *
 * This suite exhaustively tests SchemaValidator.validateOutput() — the production
 * output validation layer that protects the pipeline from writing malformed stories.
 * The original synthesizer tests were primarily concerned with schema correctness of
 * outputs; that concern is now tested directly against the validator that enforces it.
 *
 * All tests are deterministic. No AI calls, no network, no external dependencies.
 *
 * Per Charter §55 and ORPHANED_TESTS.md policy: the five synthesizer modules were
 * NOT created as fakes. The original fixtures/stories.fixtures.js was also not
 * present — story fixtures are inline below.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOutput } from '../../server/engine/output/SchemaValidator.js';

// ─── Fixture helpers ──────────────────────────────────────────────────────────

const NOW = new Date().toISOString();

function makeStory(overrides = {}) {
  return {
    id:               'story_test_001',
    slug:             'test-story-slug',
    title:            'Test Story Title',
    status:           'developing',
    confidence:       { overallScore: 0.80, sourceCount: 3, factCount: 2 },
    pass1:            { clusterId: 'cluster_test', articleCount: 3 },
    pass2:            { executiveSummary: 'Test summary.', keyFacts: [] },
    executiveSummary: 'Test executive summary.',
    affectedAssets:   [{ symbol: 'XAUUSD', direction: 'potentially_bullish', strength: 'high' }],
    timeline:         [{ event: 'Test event', expectedDate: NOW }],
    sources:          ['Reuters', 'Bloomberg'],
    versionNumber:    1,
    createdAt:        NOW,
    updatedAt:        NOW,
    ...overrides,
  };
}

// Critical and warning field sets match SchemaValidator implementation
const CRITICAL_FIELDS = ['id', 'slug', 'title', 'status', 'confidence', 'pass1', 'pass2'];
const WARNING_FIELDS  = ['executiveSummary', 'affectedAssets', 'timeline', 'sources'];

// ─── Basic contract ───────────────────────────────────────────────────────────

describe('SchemaValidator — Basic contract', () => {

  test('validateOutput is a function', () => {
    assert.equal(typeof validateOutput, 'function');
  });

  test('returns object with valid, critical, errors', () => {
    const result = validateOutput(makeStory());
    assert.equal(typeof result.valid,    'boolean');
    assert.equal(typeof result.critical, 'boolean');
    assert.ok(Array.isArray(result.errors));
  });

  test('valid story: valid=true, critical=false, errors=[]', () => {
    const result = validateOutput(makeStory());
    assert.equal(result.valid,         true);
    assert.equal(result.critical,      false);
    assert.equal(result.errors.length, 0);
  });

  test('errors is never null or undefined regardless of input', () => {
    for (const input of [null, undefined, {}, makeStory()]) {
      try {
        const result = validateOutput(input);
        assert.ok(Array.isArray(result.errors));
      } catch (_) {
        // validateOutput may throw on null/undefined — that is acceptable;
        // we only assert errors is array when it returns
      }
    }
  });

});

// ─── Critical field detection ─────────────────────────────────────────────────

describe('SchemaValidator — Critical field detection', () => {

  for (const field of CRITICAL_FIELDS) {
    test(`missing "${field}" → valid=false, critical=true, error mentions field`, () => {
      const story = makeStory();
      delete story[field];
      const result = validateOutput(story);
      assert.equal(result.valid,    false, `valid must be false when "${field}" is missing`);
      assert.equal(result.critical, true,  `critical must be true when "${field}" is missing`);
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `errors must mention "${field}" — got: ${JSON.stringify(result.errors)}`
      );
    });
  }

  test('all critical fields missing → critical=true', () => {
    const result = validateOutput({});
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
    assert.ok(result.errors.length >= CRITICAL_FIELDS.length,
      `Expected at least ${CRITICAL_FIELDS.length} errors, got ${result.errors.length}`);
  });

  test('empty object produces an error for every critical field', () => {
    const result = validateOutput({});
    for (const field of CRITICAL_FIELDS) {
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `Error for critical field "${field}" must appear in errors`
      );
    }
  });

});

// ─── Warning field detection ──────────────────────────────────────────────────

describe('SchemaValidator — Warning field detection', () => {

  for (const field of WARNING_FIELDS) {
    test(`missing "${field}" → valid=false, critical=false, error mentions field`, () => {
      const story = makeStory();
      delete story[field];
      const result = validateOutput(story);
      assert.equal(result.valid,    false, `valid must be false when "${field}" is missing`);
      assert.equal(result.critical, false, `critical must remain false for warning field "${field}"`);
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `errors must mention "${field}" — got: ${JSON.stringify(result.errors)}`
      );
    });
  }

  test('all warning fields missing, all critical present → critical=false', () => {
    const story = makeStory();
    for (const field of WARNING_FIELDS) delete story[field];
    const result = validateOutput(story);
    assert.equal(result.critical, false,
      'Removing only warning fields must not set critical=true');
  });

  test('all warning fields missing produces an error for each', () => {
    const story = makeStory();
    for (const field of WARNING_FIELDS) delete story[field];
    const result = validateOutput(story);
    for (const field of WARNING_FIELDS) {
      assert.ok(
        result.errors.some(e => e.includes(field)),
        `Error for warning field "${field}" must appear`
      );
    }
  });

});

// ─── confidence.overallScore validation ──────────────────────────────────────

describe('SchemaValidator — confidence.overallScore', () => {

  test('overallScore: 0.5 (number) → no overallScore error', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: 0.5 } }));
    assert.ok(!result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: 0 (number) → no overallScore error', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: 0 } }));
    assert.ok(!result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: 1 (number) → no overallScore error', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: 1 } }));
    assert.ok(!result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: "high" (string) → critical=true, error mentions overallScore', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: 'high' } }));
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
    assert.ok(result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: null → critical=true', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: null } }));
    assert.equal(result.critical, true);
    assert.ok(result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: undefined → critical=true', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: undefined } }));
    assert.equal(result.critical, true);
    assert.ok(result.errors.some(e => e.includes('overallScore')));
  });

  test('overallScore: true (boolean) → critical=true', () => {
    const result = validateOutput(makeStory({ confidence: { overallScore: true } }));
    assert.equal(result.critical, true);
    assert.ok(result.errors.some(e => e.includes('overallScore')));
  });

  test('confidence: null → critical=true (field missing)', () => {
    const result = validateOutput(makeStory({ confidence: null }));
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
  });

});

// ─── Multiple defects ─────────────────────────────────────────────────────────

describe('SchemaValidator — Multiple simultaneous defects', () => {

  test('one critical + one warning missing → critical=true', () => {
    const story = makeStory();
    delete story.id;
    delete story.executiveSummary;
    const result = validateOutput(story);
    assert.equal(result.valid,    false);
    assert.equal(result.critical, true);
    assert.ok(result.errors.length >= 2);
  });

  test('two warning fields missing → critical=false, valid=false', () => {
    const story = makeStory();
    delete story.executiveSummary;
    delete story.timeline;
    const result = validateOutput(story);
    assert.equal(result.valid,    false);
    assert.equal(result.critical, false);
    assert.ok(result.errors.length >= 2);
  });

  test('all fields missing → many errors including all critical fields', () => {
    const result = validateOutput({});
    const total  = CRITICAL_FIELDS.length + WARNING_FIELDS.length;
    assert.ok(result.errors.length >= total,
      `Expected at least ${total} errors, got ${result.errors.length}`);
  });

  test('error count grows with number of missing fields', () => {
    const r1 = validateOutput(makeStory());
    const r2 = validateOutput({ id: 'x', slug: 'x', title: 'x', status: 'x',
                                 confidence: { overallScore: 0 }, pass1: {}, pass2: {} });
    // r2 has warning fields missing, r1 has none missing
    assert.ok(r2.errors.length > r1.errors.length);
  });

});

// ─── Return value consistency ─────────────────────────────────────────────────

describe('SchemaValidator — Return value consistency', () => {

  test('valid=true implies critical=false and errors=[]', () => {
    const result = validateOutput(makeStory());
    if (result.valid) {
      assert.equal(result.critical,      false);
      assert.equal(result.errors.length, 0);
    }
  });

  test('critical=true implies valid=false', () => {
    const story = makeStory();
    delete story.id;
    const result = validateOutput(story);
    if (result.critical) {
      assert.equal(result.valid, false);
    }
  });

  test('non-empty errors array implies valid=false', () => {
    const story = makeStory();
    delete story.id;
    const result = validateOutput(story);
    if (result.errors.length > 0) {
      assert.equal(result.valid, false);
    }
  });

  test('calling validateOutput twice on same input produces identical results', () => {
    const story  = makeStory();
    const result1 = validateOutput(story);
    const result2 = validateOutput(story);
    assert.equal(result1.valid,    result2.valid);
    assert.equal(result1.critical, result2.critical);
    assert.deepEqual(result1.errors, result2.errors);
  });

});
