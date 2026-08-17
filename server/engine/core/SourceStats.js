/**
 * AFIE SourceStats
 *
 * Maintains lightweight runtime statistics for every news source.
 * Stats are in-memory only — they reset on server restart.
 * They do not need persistence: they reflect the current session's behaviour.
 *
 * Used by:
 *   - ArticleCollector: records outcomes after each source fetch
 *   - /api/health: includes source stats in diagnostic response
 *   - PipelineMonitor: displays per-source health in the frontend
 *
 * Design: a single shared Map keyed by sourceId.
 * All writes happen in ArticleCollector. All reads happen in the API.
 */

// In-memory store — single instance for the process lifetime
const _stats = new Map();

/**
 * Records a successful fetch for a source.
 *
 * @param {string} sourceId
 * @param {number} articleCount   - Articles retrieved in this fetch
 * @param {number} durationMs     - Fetch duration
 */
export function recordSuccess(sourceId, articleCount, durationMs) {
  const existing = _stats.get(sourceId) || defaultStats(sourceId);
  const totalFetches = existing.successfulFetches + 1;
  const prevAvg      = existing.avgResponseMs || 0;

  _stats.set(sourceId, {
    ...existing,
    lastSuccessAt:    new Date().toISOString(),
    lastErrorAt:      existing.lastErrorAt,
    lastError:        existing.lastError,
    successfulFetches: totalFetches,
    failedFetches:    existing.failedFetches,
    lastArticleCount: articleCount,
    totalArticles:    existing.totalArticles + articleCount,
    // Rolling average: weighted toward recent values
    avgResponseMs:    Math.round((prevAvg * (totalFetches - 1) + durationMs) / totalFetches),
    lastDurationMs:   durationMs,
    reachable:        true,
  });
}

/**
 * Records a failed fetch for a source.
 *
 * @param {string} sourceId
 * @param {string} errorMessage
 * @param {number} durationMs
 */
export function recordFailure(sourceId, errorMessage, durationMs) {
  const existing = _stats.get(sourceId) || defaultStats(sourceId);

  _stats.set(sourceId, {
    ...existing,
    lastErrorAt:      new Date().toISOString(),
    lastError:        errorMessage,
    failedFetches:    existing.failedFetches + 1,
    lastArticleCount: 0,
    lastDurationMs:   durationMs,
    reachable:        false,
  });
}

/**
 * Returns stats for a single source. Returns defaultStats if not yet fetched.
 *
 * @param {string} sourceId
 * @returns {Object}
 */
export function getStats(sourceId) {
  return _stats.get(sourceId) || defaultStats(sourceId);
}

/**
 * Returns stats for all sources that have been fetched at least once.
 *
 * @returns {Object[]}
 */
export function getAllStats() {
  return [..._stats.values()];
}

/**
 * Returns a stats object for a source that has never been fetched.
 */
function defaultStats(sourceId) {
  return {
    sourceId,
    lastSuccessAt:    null,
    lastErrorAt:      null,
    lastError:        null,
    successfulFetches: 0,
    failedFetches:    0,
    lastArticleCount: 0,
    totalArticles:    0,
    avgResponseMs:    0,
    lastDurationMs:   0,
    reachable:        null,  // null = not yet attempted
  };
}
