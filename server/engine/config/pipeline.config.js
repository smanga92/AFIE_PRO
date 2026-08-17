/**
 * AFIE Pipeline Configuration
 *
 * Static pipeline behaviour constants.
 * Runtime values (intervals, watchlist) come from settings.js.
 *
 * These values control engine behaviour and are not exposed in the
 * Settings UI — they are engineering constants, not user preferences.
 */

export const PIPELINE_CONFIG = {
  collection: {
    intervalMs:          15 * 60_000,   // overridden by settings at runtime
    maxArticleAgeHours:  72,
    maxArticlesPerSource: 50,
    fetchTimeoutMs:      12_000,
    minBodyLengthChars:  100,
  },

  deduplication: {
    urlNormalize:        true,
    titleSimilarityThreshold: 0.85,    // Jaccard similarity
  },

  clustering: {
    minClusterSize:        1,
    keywordOverlapThreshold: 0.35,
    maxClusterAgeHours:    48,
  },

  factExtraction: {
    maxFactsPerCluster:   12,
    minFactConfidence:    0.4,
  },

  reasoning: {
    primaryModel:          'claude-opus-4-6',   // overridden from providers.config at runtime
    maxOutputTokens:       8_000,
    temperature:           0.2,
    maxConcurrentStories:  1,            // sequential to avoid API overload
  },

  output: {
    rejectInvalidOutput:   false,        // warn on schema violations but do not reject
    latestFile:            'data/output/latest.json',
    statusFile:            'data/output/status.json',
  },

  continuity: {
    storyTtlDays:          14,           // stories older than this are archived
    minVersionsForHistory: 2,
  },
};
