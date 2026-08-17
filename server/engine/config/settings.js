/**
 * AFIE Settings Reader
 *
 * Single source of truth for runtime configuration.
 *
 * Priority (highest to lowest):
 *   1. data/settings.json  — written by API server when user saves Settings UI
 *   2. Built-in defaults   — mirrors ENGINE_DEFAULTS in Settings.jsx
 *
 * The engine reads settings fresh on each pipeline run so changes
 * take effect without a process restart.
 *
 * No module imports config directly — they all call getSettings().
 * This keeps the settings backend swappable (file → DB) in one place.
 */

import { readFile }        from 'fs/promises';
import { join, dirname }   from 'path';
import { fileURLToPath }   from 'url';
import { Logger }          from '../core/Logger.js';

const logger = new Logger('Settings');

const __filename    = fileURLToPath(import.meta.url);
const PROJECT_ROOT  = join(dirname(__filename), '..', '..', '..'); // config → engine → server → project
const SETTINGS_PATH = join(PROJECT_ROOT, 'data', 'settings.json');

// Mirrors ENGINE_DEFAULTS in Settings.jsx exactly.
// When Settings.jsx adds a new field, add it here too.
const DEFAULTS = {
  // V1 Engine
  collectionIntervalMinutes:  15,
  maxArticleAgeHours:         72,
  storeDirectory:             './data/stories',
  outputDirectory:            './data/output',

  // V2A Narrative Intelligence
  morningBriefEnabled:        true,
  morningBriefTime:           '06:00',
  morningBriefDays:           ['Mon','Tue','Wed','Thu','Fri'],
  minStoryConfidence:         30,
  recentStoryWindowDays:      7,
  maxMonitoringItems:         8,
  maxNarrativeRisks:          6,

  // V2B — AI Providers
  primaryAIProvider:          'anthropic',
  fallbackAIProvider:         '',
  autoFallback:               false,

  // V2B — Evidence Enrichment
  enrichmentEnabled:          true,
  enrichmentTriggers: {
    lowSourceCount:           true,
    hasContestedFacts:        true,
    missingOfficialSource:    true,
    highImpactAssets:         true,
    breakingStatus:           true,
  },
  lowSourceCountThreshold:    2,
  searchProvider:             'internal',

  // V2B — News Sources
  newsSources: {
    federal_reserve:   { enabled: true,  trustWeight: 1.0 },
    ecb:               { enabled: true,  trustWeight: 1.0 },
    bank_of_england:   { enabled: true,  trustWeight: 1.0 },
    bank_of_japan:     { enabled: true,  trustWeight: 1.0 },
    bls_gov:           { enabled: true,  trustWeight: 1.0 },
    reuters_markets:   { enabled: true,  trustWeight: 1.0 },
    bloomberg_markets: { enabled: true,  trustWeight: 1.0 },
    financial_times:   { enabled: true,  trustWeight: 1.0 },
    newsapi_financial: { enabled: true,  trustWeight: 1.0 },
    cnbc_markets:      { enabled: true,  trustWeight: 1.0 },
    marketwatch:       { enabled: true,  trustWeight: 1.0 },
    forexlive:         { enabled: true,  trustWeight: 1.0 },
    coindesk:          { enabled: true,  trustWeight: 1.0 },
    kitco_news:        { enabled: true,  trustWeight: 1.0 },
    investing_com:     { enabled: true,  trustWeight: 1.0 },
  },

  // V2C Workspace
  defaultSection: 'feed',
  watchlist: ['BTCUSD','ETHUSD','XAUUSD','XAGUSD','EURUSD','GBPUSD',
              'GBPJPY','USDJPY','AUDUSD','NAS100','US30','SPX500','OIL','NATGAS'],
};

/**
 * Returns the current effective settings, merging saved settings over defaults.
 * Called at the start of each pipeline run — always fresh.
 *
 * @returns {Promise<Object>}
 */
export async function getSettings() {
  try {
    const raw  = await readFile(SETTINGS_PATH, 'utf-8');
    const saved = JSON.parse(raw);
    // Deep merge: saved values override defaults; missing fields fall back to defaults
    return deepMerge(DEFAULTS, saved);
  } catch {
    // First run or settings not yet saved — use defaults silently
    return { ...DEFAULTS };
  }
}

/**
 * Returns the collection interval in milliseconds.
 */
export async function getIntervalMs() {
  const s = await getSettings();
  return (s.collectionIntervalMinutes || 15) * 60_000;
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function deepMerge(base, override) {
  const result = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (val !== null && typeof val === 'object' && !Array.isArray(val) &&
        typeof base[key] === 'object' && !Array.isArray(base[key])) {
      result[key] = deepMerge(base[key], val);
    } else {
      result[key] = val;
    }
  }
  return result;
}
