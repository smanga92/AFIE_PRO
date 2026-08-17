/**
 * AFIE StoryClusterer (Pass 1, Stage 4)
 *
 * Groups deduplicated articles into story clusters.
 * Each cluster represents one distinct story/event.
 *
 * Algorithm: keyword overlap clustering.
 * Articles with ≥ threshold shared keywords are grouped together.
 * No AI calls — pure text matching.
 *
 * Output: StoryCluster[]
 * Each cluster becomes one FKO after fact extraction.
 */

import { Logger } from '../core/Logger.js';
const logger = new Logger('StoryClusterer');

const OVERLAP_THRESHOLD = 0.30;
const MAX_CLUSTER_SIZE  = 20;

/**
 * @param {Article[]} articles
 * @returns {StoryCluster[]}
 *
 * @typedef {Object} StoryCluster
 * @property {Article[]} articles
 * @property {string}    representativeHeadline
 * @property {string[]}  keyTerms
 * @property {string}    earliestPublished
 * @property {string}    latestPublished
 */
export function clusterArticles(articles) {
  if (articles.length === 0) return [];

  // Extract key terms per article
  const withTerms = articles.map(a => ({
    article: a,
    terms:   extractKeyTerms(a.headline + ' ' + (a.body || '')),
  }));

  const clusters = [];
  const assigned = new Set();

  for (let i = 0; i < withTerms.length; i++) {
    if (assigned.has(i)) continue;

    const cluster = [withTerms[i]];
    assigned.add(i);

    for (let j = i + 1; j < withTerms.length; j++) {
      if (assigned.has(j)) continue;
      if (cluster.length >= MAX_CLUSTER_SIZE) break;

      const overlap = jaccardOverlap(withTerms[i].terms, withTerms[j].terms);
      if (overlap >= OVERLAP_THRESHOLD) {
        cluster.push(withTerms[j]);
        assigned.add(j);
      }
    }

    const clusterArticles = cluster.map(c => c.article);
    const allTerms = new Set(cluster.flatMap(c => [...c.terms]));

    // Sort by reliability tier then date (best source headline is representative)
    const sorted = [...clusterArticles].sort((a, b) =>
      (a.reliabilityTier - b.reliabilityTier) || (new Date(b.publishedAt) - new Date(a.publishedAt))
    );

    const dates = clusterArticles.map(a => a.publishedAt).sort();

    clusters.push({
      articles:              clusterArticles,
      representativeHeadline: sorted[0].headline,
      keyTerms:              [...allTerms].slice(0, 20),
      earliestPublished:     dates[0],
      latestPublished:       dates[dates.length - 1],
    });
  }

  logger.debug(`Clustered: ${articles.length} articles → ${clusters.length} clusters`);
  return clusters;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

// Financial domain stop words — too common to be useful for clustering
const STOP_WORDS = new Set([
  'the','a','an','and','or','but','in','on','at','to','for','of','with',
  'is','are','was','were','be','been','being','have','has','had','do','does',
  'did','will','would','could','should','may','might','shall','can',
  'that','this','these','those','it','its','they','their','them',
  'said','says','according','new','market','markets','financial','says',
  'after','before','over','under','from','about','up','down','more','less',
  'per','cent','percent','rate','year','month','week','day','time','data',
]);

function extractKeyTerms(text) {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w));

  // Build bigrams for named entities (e.g. "federal reserve", "interest rate")
  const terms = new Set(words);
  for (let i = 0; i < words.length - 1; i++) {
    terms.add(`${words[i]} ${words[i + 1]}`);
  }

  return terms;
}

function jaccardOverlap(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  return intersection / Math.min(setA.size, setB.size);
}
