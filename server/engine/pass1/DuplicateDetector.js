/**
 * AFIE DuplicateDetector (Pass 1, Stage 3)
 *
 * Removes duplicate articles using URL normalisation and
 * title Jaccard similarity. Pure function — no I/O.
 *
 * Strategy:
 *   1. Exact URL match (after normalisation) → remove duplicate
 *   2. Title token overlap ≥ threshold → remove lower-tier duplicate
 *      (keep the higher reliability tier source)
 */

import { Logger } from '../core/Logger.js';
const logger = new Logger('DuplicateDetector');

const SIMILARITY_THRESHOLD = 0.80;

/**
 * @param {Article[]} articles
 * @returns {Article[]}
 */
export function detectDuplicates(articles) {
  // Stage 1: URL dedup
  const byUrl = new Map();
  for (const article of articles) {
    const key = normaliseUrl(article.url);
    if (key) {
      const existing = byUrl.get(key);
      if (!existing || article.reliabilityTier < existing.reliabilityTier) {
        byUrl.set(key, article);
      }
    }
  }

  // Articles without URLs or that survived URL dedup
  const urlDeduped = [
    ...byUrl.values(),
    ...articles.filter(a => !a.url),
  ];

  // Stage 2: Title similarity dedup
  const unique = [];
  for (const candidate of urlDeduped) {
    const isDup = unique.some(existing =>
      jaccardSimilarity(
        tokenise(candidate.headline),
        tokenise(existing.headline)
      ) >= SIMILARITY_THRESHOLD
    );
    if (!isDup) unique.push(candidate);
  }

  logger.debug(`Dedup: ${articles.length} in → ${unique.length} out`);
  return unique;
}

function normaliseUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    // Remove tracking params, fragments
    u.search = '';
    u.hash   = '';
    return u.toString().replace(/\/+$/, '').toLowerCase();
  } catch {
    return url.toLowerCase().replace(/\/+$/, '');
  }
}

function tokenise(text) {
  return new Set(
    (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2)
  );
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1;
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union        = new Set([...setA, ...setB]);
  return intersection.size / union.size;
}
