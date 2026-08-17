/**
 * AFIE AIClient — DEPRECATED
 *
 * This file is kept as a tombstone to prevent import errors if any legacy
 * code still references it. It does NOT make any AI calls.
 *
 * All AI calls now go through IntelligenceRouter (Pass1/Pass2/MorningBrief)
 * or AIProviderRegistry/dispatchAICall (V2B enrichment) — both of which
 * read provider config from admin-config.json, support all providers, and
 * respect the user's active provider setting.
 *
 * If you see this error, update your import to use IntelligenceRouter instead.
 */

export function createAIClient() {
  throw new Error(
    'AIClient is deprecated. Use IntelligenceRouter (server/engine/intelligence/) ' +
    'for all AI calls. See runner.js for the canonical usage pattern.'
  );
}

export default { createAIClient };
