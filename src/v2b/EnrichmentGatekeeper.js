/**
 * AFIE EnrichmentGatekeeper (V2B)
 *
 * Decides WHETHER evidence enrichment should run for a given FKO.
 *
 * This is the most important module in the Evidence Enrichment Layer.
 * Its purpose is to prevent unnecessary API calls while ensuring enrichment
 * activates when it would materially improve reasoning quality.
 *
 * Enrichment only runs when at least one trigger condition is met.
 * If no trigger fires, the FKO passes through the pipeline unchanged.
 *
 * Each trigger is individually configurable in providers.config.js.
 *
 * Design principle — conservative by default:
 *   A well-evidenced story from multiple reputable sources should not
 *   trigger enrichment. Enrichment is for stories where evidence gaps,
 *   contradictions, or high-stakes claims justify additional investigation.
 */

import { Logger } from '../../server/engine/core/Logger.js';

const logger = new Logger('EnrichmentGatekeeper');

// Enrichment trigger config — these defaults are used when no admin-config
// enrichment settings are present. Conservative thresholds to avoid excessive API calls.
const DEFAULT_ENRICHMENT_CONFIG = {
  enabled: true,
  triggers: {
    lowSourceCount:       { enabled: true,  threshold: 2 },
    hasContestedFacts:    { enabled: true },
    missingOfficialSource:{ enabled: true },
    highImpactAssets:     { enabled: true,  minImpactCount: 2 },
    breakingStatus:       { enabled: true },
  },
};

/**
 * @typedef {Object} GatekeeperDecision
 * @property {boolean}  shouldEnrich   - Whether enrichment should run
 * @property {string[]} firedTriggers  - Internal trigger names that fired
 * @property {string[]} triggerLabels  - Human-readable audit labels for each fired trigger.
 *                                       Preserved in the enrichment record for UI and audit use.
 *                                       Does not influence reasoning or confidence calculations.
 * @property {string}   reasoning      - Plain-language explanation of why enrichment was/was not triggered
 * @property {string}   expectedBenefit - Forward-looking statement describing how additional evidence
 *                                        is expected to improve the intelligence assessment.
 *                                        For transparency only — does not influence reasoning or scoring.
 */

/**
 * Evaluates an FKO against all configured triggers.
 *
 * @param {import('../../pass1/FactExtractor.js').FactualKnowledgeObject} fko
 * @returns {GatekeeperDecision}
 */
export function evaluateEnrichmentNeed(fko, enrichmentConfig) {
  const enrichCfg = enrichmentConfig ?? DEFAULT_ENRICHMENT_CONFIG;

  if (!enrichCfg.enabled) {
    return {
      shouldEnrich:    false,
      firedTriggers:   [],
      triggerLabels:   [],
      reasoning:       'Evidence enrichment is globally disabled.',
      expectedBenefit: 'No additional evidence gathering was initiated. Evidence enrichment is globally disabled.',
    };
  }

  const triggers = enrichCfg.triggers;
  const firedTriggers  = [];
  const triggerLabels  = []; // Refinement 2: human-readable audit labels
  const reasons        = [];
  const benefits       = []; // Refinement 1: per-trigger expected benefit statements

  // ── Trigger 1: Low source count ───────────────────────────────────
  if (triggers.lowSourceCount?.enabled) {
    const threshold = triggers.lowSourceCount.threshold ?? 2;
    if ((fko.articleCount ?? 0) < threshold) {
      firedTriggers.push('lowSourceCount');
      triggerLabels.push('Low Source Count');
      reasons.push(
        `Story has only ${fko.articleCount} source article${fko.articleCount !== 1 ? 's' : ''} ` +
        `(threshold: ${threshold}). Additional corroboration would strengthen confidence.`
      );
      benefits.push(
        `Expected to moderately improve confidence because only ` +
        `${fko.articleCount === 1 ? 'one source currently supports' : 'a limited number of sources currently support'} ` +
        `this story. Additional independent coverage would verify whether this is an isolated ` +
        `report or an emerging narrative.`
      );
    }
  }

  // ── Trigger 2: Contested facts ────────────────────────────────────
  if (triggers.hasContestedFacts?.enabled) {
    const contestedCount = (fko.facts ?? []).filter(f => f.isContested).length;
    if (contestedCount > 0) {
      firedTriggers.push('hasContestedFacts');
      triggerLabels.push('Conflicting Reporting');
      reasons.push(
        `${contestedCount} contested fact${contestedCount !== 1 ? 's' : ''} detected. ` +
        `Enrichment can search for evidence that resolves or confirms the disagreement.`
      );
      benefits.push(
        `Expected to reduce uncertainty because reputable sources currently disagree on ` +
        `${contestedCount === 1 ? 'a key fact' : `${contestedCount} key facts`}. ` +
        `Additional evidence may clarify which account is better supported, improving ` +
        `the reliability of the final analysis.`
      );
    }
  }

  // ── Trigger 3: Missing official source ────────────────────────────
  if (triggers.missingOfficialSource?.enabled) {
    const hasOfficial        = (fko.facts ?? []).some(f => f.isOfficial);
    const storyIsSignificant = (fko.articleCount ?? 0) >= 2;

    if (!hasOfficial && storyIsSignificant) {
      firedTriggers.push('missingOfficialSource');
      triggerLabels.push('No Official Confirmation');
      reasons.push(
        `No official source (government, central bank, or regulatory body) has confirmed ` +
        `information in this story. Enrichment can search for official statements or releases.`
      );
      benefits.push(
        `Expected to confirm whether official sources have responded to this story. ` +
        `If an official statement is located, story confidence and analytical reliability ` +
        `would materially improve. If no official source is found, that absence is itself ` +
        `a transparency signal preserved in the enrichment record.`
      );
    }
  }

  // ── Trigger 4: High-impact assets ────────────────────────────────
  if (triggers.highImpactAssets?.enabled) {
    const minCount = triggers.highImpactAssets.minImpactCount ?? 2;
    const highImpactSymbols = (fko.candidateSymbols ?? []).filter(sym =>
      HIGH_IMPACT_SYMBOLS.has(sym)
    );
    if (highImpactSymbols.length >= minCount) {
      firedTriggers.push('highImpactAssets');
      triggerLabels.push('High Market Impact');
      reasons.push(
        `Story is flagged as potentially affecting ${highImpactSymbols.length} high-impact assets ` +
        `(${highImpactSymbols.join(', ')}). Additional evidence would improve the quality of ` +
        `impact assessments for these assets.`
      );
      benefits.push(
        `Expected to improve the quality of market impact assessments for ` +
        `${highImpactSymbols.join(', ')}. Because these assets carry significant analytical ` +
        `weight, stronger evidence directly improves the reliability of the directional and ` +
        `confidence assessments the Reasoning Engine will produce.`
      );
    }
  }

  // ── Trigger 5: Breaking status ────────────────────────────────────
  if (triggers.breakingStatus?.enabled) {
    const isVeryRecent       = isWithinHours(fko.latestPublished, 2);
    const hasMultipleSources = (fko.publishersSeen ?? []).length >= 3;
    if (isVeryRecent && hasMultipleSources) {
      firedTriggers.push('breakingStatus');
      triggerLabels.push('Breaking News');
      reasons.push(
        `Story appears to be breaking — first articles published within the last 2 hours ` +
        `from multiple sources. Enrichment can gather early official confirmation.`
      );
      benefits.push(
        `Expected to verify whether this is an isolated early report or a confirmed ` +
        `developing narrative. Early-stage breaking stories carry high uncertainty; ` +
        `locating official confirmation or additional independent sources at this stage ` +
        `materially improves the robustness of the initial analysis.`
      );
    }
  }

  const shouldEnrich = firedTriggers.length > 0;

  if (shouldEnrich) {
    logger.info(
      `Enrichment APPROVED for "${fko.representativeHeadline}". ` +
      `Triggers: [${triggerLabels.join(', ')}]`
    );
  } else {
    logger.debug(
      `Enrichment skipped for "${fko.representativeHeadline}". ` +
      `No triggers met. Story appears well-evidenced.`
    );
  }

  return {
    shouldEnrich,
    firedTriggers,
    triggerLabels,
    reasoning: shouldEnrich
      ? reasons.join(' ')
      : 'No enrichment triggers were met. The story has sufficient evidence for standard reasoning.',
    expectedBenefit: shouldEnrich
      ? benefits.join(' ')
      : 'No additional evidence gathering was initiated. The existing evidence is assessed as sufficient.',
  };
}

// ─── Internal ─────────────────────────────────────────────────────────────────

// Symbols where high-quality evidence is especially important due to
// the significance of the assets or the complexity of their macro relationships
const HIGH_IMPACT_SYMBOLS = new Set([
  'XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'USDJPY', 'GBPUSD',
  'NAS100', 'SPX500', 'US30', 'OIL', 'NATGAS', 'GBPJPY',
]);

function isWithinHours(isoTimestamp, hours) {
  if (!isoTimestamp) return false;
  const ms = Date.now() - new Date(isoTimestamp).getTime();
  return ms <= hours * 3_600_000;
}
