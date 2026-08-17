/**
 * AFIE Narrative Configuration (V2A)
 *
 * Configuration for Morning Intelligence Brief generation.
 * Runtime values come from settings.js — this file holds
 * engineering constants only.
 */

export const NARRATIVE_CONFIG = {
  ai: {
    synthesisModel:  'claude-opus-4-6',
    maxOutputTokens: 4_000,
    temperature:     0.3,
  },

  brief: {
    maxMonitoringItems: 8,
    maxNarrativeRisks:  6,
    minStoryConfidence: 30,
    recentWindowDays:   7,
  },

  sentiment: {
    riskOnThreshold:                  0.65,
    riskOffThreshold:                 0.35,
    highUncertaintyMinContradictions: 3,
  },

  continuity: {
    minVersionsForContinuity:     2,
    newStoryWindowHours:          24,
    trajectoryStrengthThreshold:  8,
    trajectoryWeakenThreshold:   -8,
  },

  storage: {
    briefStoreDir: 'data/briefs',
  },
};
