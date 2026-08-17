/**
 * AFIE StorageWriter
 *
 * Final stage of the pipeline.
 * Writes the complete intelligence output to the output directory.
 *
 * Files written:
 *   data/output/latest.json  — full intelligence output (stories + brief + watchlist + metrics)
 *   data/output/status.json  — pipeline status (phase, timestamps, counts)
 *
 * The API server reads these files and serves them to the frontend.
 * The storage backend is isolated here — swap to a DB by replacing this file.
 */

import { writeFile, mkdir, readFile } from 'fs/promises';
import { join, dirname }              from 'path';
import { fileURLToPath }              from 'url';
import { Logger }                     from '../core/Logger.js';

const logger = new Logger('StorageWriter');

// Resolve paths relative to the project root (two levels up from server/engine/output/)
// This ensures paths match the Render disk mount at /opt/render/project/src/data
// regardless of what process.cwd() is at runtime.
const __filename   = fileURLToPath(import.meta.url);
const PROJECT_ROOT = join(dirname(__filename), '..', '..', '..'); // server/engine/output → project root
const OUTPUT_DIR   = join(PROJECT_ROOT, 'data', 'output');
const LATEST_FILE  = join(OUTPUT_DIR, 'latest.json');
const STATUS_FILE  = join(OUTPUT_DIR, 'status.json');

/**
 * Writes complete pipeline output. Called once per pipeline run after all stages complete.
 *
 * @param {Object} params
 * @param {Object[]} params.stories     - All active AnalysedStory objects
 * @param {Object}   params.brief       - MorningBrief
 * @param {string[]} params.watchlist   - Active watchlist
 * @param {Object}   params.metrics     - Combined run metrics
 */
export async function writeOutput({ stories, brief, watchlist, metrics }) {
  await mkdir(OUTPUT_DIR, { recursive: true });

  const now = new Date().toISOString();

  const output = {
    generatedAt: now,
    stories,
    brief,
    watchlist,
    metrics: {
      lastSuccessfulRun:  now,
      articlesCollected:  metrics.pass1?.articlesCollected  ?? 0,
      storyClusters:      metrics.pass1?.storyClusters      ?? 0,
      fkosProduced:       metrics.pass1?.fkosProduced       ?? 0,
      newStories:         metrics.pass2?.newStories         ?? 0,
      updatedStories:     metrics.pass2?.updatedStories     ?? 0,
      pass2Failed:        metrics.pass2?.failedStories      ?? 0,
      enqueuedFKOs:       metrics.pass2?.enqueuedFKOs       ?? 0,
      lostFKOs:           metrics.pass2?.lostFKOs           ?? 0,  // B2-008-C4: FKOs that failed to persist in queue
      totalActiveStories: stories.length,
      totalDurationMs:    metrics.totalDurationMs           ?? 0,
      briefSource:        metrics.briefSource               ?? 'none',
      briefGeneratedAt:   metrics.briefGeneratedAt          ?? null,
      aiPaused:           metrics.aiPaused                  ?? false,
      pendingFKOs:        metrics.pendingFKOs               ?? 0,
    },
  };

  await writeFile(LATEST_FILE, JSON.stringify(output, null, 2), 'utf-8');
  logger.info(`Output written: ${stories.length} stories, ${now}`);

  return output;
}

/**
 * Writes live pipeline status. Called at each pipeline phase transition.
 *
 * @param {Object} status
 * @param {string} status.phase         - 'idle'|'collecting'|'analysing'|'enriching'|'generating_brief'|'completed'|'error'
 * @param {string} [status.error]       - Error message if phase === 'error'
 * @param {Object} [status.details]     - Phase-specific details
 */
export async function writeStatus(status) {
  await mkdir(OUTPUT_DIR, { recursive: true });

  let existing = {};
  try {
    existing = JSON.parse(await readFile(STATUS_FILE, 'utf-8'));
  } catch {
    // First write
  }

  const updated = {
    ...existing,
    ...status,
    updatedAt: new Date().toISOString(),
    lastSuccessfulRun: status.phase === 'completed'
      ? new Date().toISOString()
      : (existing.lastSuccessfulRun || null),
  };

  await writeFile(STATUS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
}

/**
 * Reads the current status file. Returns null if not found.
 */
export async function readStatus() {
  try {
    return JSON.parse(await readFile(STATUS_FILE, 'utf-8'));
  } catch {
    return null;
  }
}

/**
 * Reads the latest output file. Returns null if not found.
 */
export async function readLatest() {
  try {
    return JSON.parse(await readFile(LATEST_FILE, 'utf-8'));
  } catch {
    return null;
  }
}
