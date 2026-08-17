/**
 * AFIE ContradictionScanner
 *
 * Detects contradictions between facts in an FKO before Pass 2 reasoning.
 * Pure function — no I/O, no AI.
 *
 * Looks for facts marked isContested and groups them into contradiction objects
 * for inclusion in the Pass 2 reasoning prompt.
 */

/**
 * @param {import('../pass1/FactExtractor.js').FactualKnowledgeObject} fko
 * @returns {Object[]} Array of contradiction objects
 */
export function scanContradictions(fko) {
  const facts       = fko.facts || [];
  const contested   = facts.filter(f => f.isContested);
  const contradictions = [];

  for (const fact of contested) {
    contradictions.push({
      id:          `contra_${fact.id}`,
      description: fact.contestNote || 'Sources disagree on this fact.',
      perspectiveA: {
        position:    fact.factText,
        sourceNames: [fact.sourceName],
      },
      perspectiveB: {
        position:    `Alternative account disputed by ${fact.sourceName}`,
        sourceNames: [],
      },
      afieNote: 'AFIE acknowledges this disagreement. Both perspectives are presented without resolution.',
    });
  }

  return contradictions;
}
