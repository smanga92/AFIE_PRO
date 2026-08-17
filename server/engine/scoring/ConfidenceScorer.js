/**
 * AFIE ConfidenceScorer
 *
 * Computes the overallScore and explanation for a story's confidence.
 *
 * Factors:
 *   - Source reliability (tier-based weighting)
 *   - Official source presence (large boost)
 *   - Number of independent sources
 *   - Presence of contested facts (penalty)
 *   - Contradiction count (penalty)
 *   - Version history (stories confirmed across runs score higher)
 *
 * Score range: 0–100
 * Thresholds (matching frontend):
 *   ≥ 65 = high confidence (green)
 *   45–64 = moderate (amber)
 *   < 45  = low (grey)
 */

import { Logger } from '../core/Logger.js';
const logger = new Logger('ConfidenceScorer');

// Reliability tier → base score contribution per article
const TIER_SCORES = { 1: 1.00, 2: 0.80, 3: 0.60, 4: 0.40, 5: 0.20 };

/**
 * @param {Object} params
 * @param {import('../pass1/FactExtractor.js').FactualKnowledgeObject} params.fko
 * @param {Object|null} params.existingStory
 * @param {Array}       params.contradictions
 * @returns {{ overallScore: number, explanation: string, factors: Object }}
 */
export function scoreConfidence({ fko, existingStory, contradictions = [] }) {
  const facts      = fko.facts || [];
  const articles   = fko.articleCount || 0;
  const publishers = fko.publishersSeen || [];

  // Base: average tier score across articles
  const tierScore = computeTierScore(fko);

  // Source diversity: more independent publishers = higher confidence
  const diversityBonus = Math.min(publishers.length / 5, 1.0) * 15;

  // Official source bonus
  const hasOfficial  = facts.some(f => f.isOfficial);
  const officialBonus = hasOfficial ? 20 : 0;

  // Fact count: more extracted facts = more substance
  const factBonus = Math.min(facts.length / 8, 1.0) * 10;

  // Contested fact penalty
  const contestedCount   = facts.filter(f => f.isContested).length;
  const contestedPenalty = contestedCount * 8;

  // Contradiction penalty
  const contradictionPenalty = contradictions.length * 6;

  // Continuity bonus: story confirmed across multiple versions
  const versionBonus = existingStory
    ? Math.min((existingStory.versionNumber || 0) * 3, 15)
    : 0;

  const raw = (tierScore * 50) + diversityBonus + officialBonus +
              factBonus + versionBonus - contestedPenalty - contradictionPenalty;

  const overallScore = Math.round(Math.max(5, Math.min(98, raw)));

  const explanation = buildExplanation({
    overallScore,
    hasOfficial,
    publishers: publishers.length,
    facts: facts.length,
    contestedCount,
    contradictions: contradictions.length,
    isUpdate: !!existingStory,
    versionNumber: existingStory?.versionNumber,
  });

  logger.debug(`Confidence for "${fko.representativeHeadline}": ${overallScore}/100`);

  return {
    overallScore,
    explanation,
    factors: {
      tierScore:             Math.round(tierScore * 100),
      diversityBonus:        Math.round(diversityBonus),
      officialBonus,
      factBonus:             Math.round(factBonus),
      versionBonus,
      contestedPenalty,
      contradictionPenalty,
    },
  };
}

function computeTierScore(fko) {
  const articles = fko.articleCount || 1;
  // Approximate: use publishers to infer tier distribution
  // (articles themselves don't carry tier in FKO — they were in the cluster)
  const publishers = fko.publishersSeen || [];
  if (publishers.length === 0) return 0.5;

  // Heuristic: assume at least one tier-2 source if multiple publishers
  const baseScore = publishers.length >= 3 ? 0.75
                  : publishers.length >= 2 ? 0.65
                  : 0.55;

  // Boost if any facts are official
  const officialBoost = (fko.facts || []).some(f => f.isOfficial) ? 0.15 : 0;
  return Math.min(1.0, baseScore + officialBoost);
}

function buildExplanation({ overallScore, hasOfficial, publishers, facts,
    contestedCount, contradictions, isUpdate, versionNumber }) {
  const parts = [];

  if (hasOfficial) {
    parts.push('Core facts confirmed by an official source.');
  }
  if (publishers >= 3) {
    parts.push(`${publishers} independent publishers reported this story.`);
  } else if (publishers === 2) {
    parts.push('Two independent publishers reported this story.');
  } else {
    parts.push('Single-source story — treat with additional caution.');
  }
  if (contestedCount > 0) {
    parts.push(`${contestedCount} contested fact${contestedCount > 1 ? 's' : ''} identified — sources disagree on details.`);
  }
  if (contradictions > 0) {
    parts.push(`${contradictions} analytical contradiction${contradictions > 1 ? 's' : ''} detected.`);
  }
  if (isUpdate && versionNumber > 1) {
    parts.push(`Story confirmed across ${versionNumber} pipeline updates.`);
  }

  return parts.join(' ');
}
