/**
 * AFIE FKOQueue
 *
 * Persistent queue for FKOs (Factual Knowledge Objects) that could not be
 * processed by Pass 2 due to provider quota exhaustion.
 *
 * Persistence: data/fko-queue/{fkoId}.json (one file per pending FKO)
 *              data/fko-queue/failed/       (permanently failed FKOs, for audit)
 *
 * Design principles:
 *   - One JSON file per FKO — simple, crash-safe, independently recoverable
 *   - Corrupt/unreadable files are skipped and logged, not fatal
 *   - Queue items expire after STORY_TTL_DAYS (matching StoryStore TTL)
 *   - Pending FKOs are returned oldest-first (FIFO)
 *   - Double-enqueue prevention: if fko._sourceQueueId is set, update in place
 *   - Queued FKOs carry only the FKO data; StoryMatcher is re-run at dequeue time
 *
 * The stored provider/model is historical metadata only.
 * Processing always uses the currently active router.
 */

import { readFile, writeFile, readdir, mkdir, rename, unlink } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Logger }        from './Logger.js';

const logger = new Logger('FKOQueue');

const __filename     = fileURLToPath(import.meta.url);
const PROJECT_ROOT   = join(dirname(__filename), '..', '..', '..');
const QUEUE_DIR      = join(PROJECT_ROOT, 'data', 'fko-queue');
const FAILED_DIR     = join(QUEUE_DIR, 'failed');
const STORY_TTL_DAYS = 14;
const TTL_MS         = STORY_TTL_DAYS * 86_400_000;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Enqueues an array of FKOs as pending work.
 *
 * If an FKO has fko._sourceQueueId set, it originated from the queue
 * and is updated in place (retryCount++, lastAttemptAt, reason updated)
 * rather than creating a new file — prevents duplicate queue entries.
 *
 * @param {Object[]} fkos    - FKO objects from FactExtractor
 * @param {string}   reason  - errorClass from ProviderError
 * @param {string}   provider
 * @param {string}   model
 */
export async function enqueueFKOs(fkos, reason, provider, model) {
  await mkdir(QUEUE_DIR, { recursive: true });
  const now = new Date().toISOString();
  let enqueued = 0;
  let updated  = 0;
  let failed   = 0;  // B2-008-C3: track write failures so callers know what was actually persisted

  for (const fko of fkos) {
    try {
      if (fko._sourceQueueId) {
        // This FKO came from the queue — update in place, don't create a new file
        const existing = await readQueueEntry(fko._sourceQueueId);
        if (existing) {
          existing.retryCount    = (existing.retryCount || 0) + 1;
          existing.lastAttemptAt = now;
          existing.reason        = reason;
          await writeQueueEntry(fko._sourceQueueId, existing);
          updated++;
          continue;
        }
        // Original file not found — fall through to create a new entry
        logger.warn(`Queue entry ${fko._sourceQueueId} not found during re-enqueue — creating new entry`);
      }

      // New FKO from this run
      const entry = {
        fkoId:         fko.id,
        enqueuedAt:    now,
        expiresAt:     new Date(Date.now() + TTL_MS).toISOString(),
        reason,
        provider,
        model,
        retryCount:    0,
        lastAttemptAt: null,
        status:        'pending',
        fko:           sanitiseFKO(fko),
      };

      await writeQueueEntry(fko.id, entry);
      enqueued++;
    } catch (err) {
      // B2-008-C3: count the failure rather than silently swallowing it.
      // The caller must not assume requested === persisted.
      failed++;
      logger.error(`Failed to enqueue FKO "${fko.representativeHeadline}": ${err.message}`);
    }
  }

  if (enqueued > 0) logger.info(`FKOQueue: enqueued ${enqueued} new FKO(s) (reason: ${reason})`);
  if (updated  > 0) logger.info(`FKOQueue: updated ${updated} existing entry(s) (retryCount++)`);
  if (failed   > 0) logger.error(`FKOQueue: ${failed} FKO(s) FAILED to persist — caller must treat these as lost`);

  // B2-008-C3: return counts so callers can detect persistence failures.
  // Previously this function returned void, making it impossible for Pass2Runner
  // to know whether all requested FKOs were actually written to disk.
  return { enqueued, updated, failed };
}

/**
 * Loads all pending FKOs from the queue, sorted oldest-first.
 * Expired entries are pruned automatically.
 * Corrupt files are skipped and logged.
 *
 * At dequeue time, fko._sourceQueueId is set so the caller can
 * update-in-place rather than creating a duplicate entry on re-enqueue.
 *
 * @returns {Promise<Object[]>} Array of FKO objects ready for Pass 2
 */
export async function loadPendingFKOs() {
  await mkdir(QUEUE_DIR, { recursive: true });

  let files;
  try {
    files = await readdir(QUEUE_DIR);
  } catch {
    return [];
  }

  const jsonFiles = files.filter(f => f.endsWith('.json') && !f.startsWith('_'));
  const now       = Date.now();
  const pending   = [];

  for (const file of jsonFiles) {
    const path = join(QUEUE_DIR, file);
    let entry;

    try {
      const raw = await readFile(path, 'utf-8');
      entry = JSON.parse(raw);
    } catch (err) {
      logger.warn(`Skipping corrupt queue file "${file}": ${err.message}`);
      continue;
    }

    if (entry.status !== 'pending') continue;

    // Prune expired entries
    if (entry.expiresAt && new Date(entry.expiresAt).getTime() < now) {
      logger.info(`FKOQueue: expiring "${entry.fko?.representativeHeadline ?? entry.fkoId}" (TTL exceeded)`);
      await markExpired(entry);
      continue;
    }

    // Attach source queue ID so Pass2Runner can update-in-place on re-enqueue
    const fko = { ...entry.fko, _sourceQueueId: entry.fkoId };
    pending.push({ entry, fko, enqueuedAt: new Date(entry.enqueuedAt).getTime() });
  }

  // Oldest first
  pending.sort((a, b) => a.enqueuedAt - b.enqueuedAt);

  if (pending.length > 0) {
    logger.info(`FKOQueue: loaded ${pending.length} pending FKO(s)`);
  }

  return pending.map(p => p.fko);
}

/**
 * Marks a queued FKO as successfully processed and removes its queue file.
 *
 * @param {string} fkoId
 */
export async function markSucceeded(fkoId) {
  try {
    await unlink(join(QUEUE_DIR, `${fkoId}.json`));
    logger.debug(`FKOQueue: removed succeeded entry ${fkoId}`);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      logger.warn(`Could not remove queue entry ${fkoId}: ${err.message}`);
    }
  }
}

/**
 * Marks a queued FKO as permanently failed and moves it to the failed/ directory.
 *
 * @param {string}  fkoId
 * @param {string}  errorMessage
 * @param {boolean} permanent
 */
export async function markFailed(fkoId, errorMessage, permanent = false) {
  const src = join(QUEUE_DIR, `${fkoId}.json`);

  try {
    const existing = await readQueueEntry(fkoId);
    if (existing) {
      existing.status        = permanent ? 'failed_permanent' : 'failed';
      existing.lastError     = errorMessage;
      existing.lastAttemptAt = new Date().toISOString();

      if (permanent) {
        await mkdir(FAILED_DIR, { recursive: true });
        await writeFile(join(FAILED_DIR, `${fkoId}.json`),
                        JSON.stringify(existing, null, 2), 'utf-8');
        await unlink(src).catch(() => {});
        logger.warn(`FKOQueue: permanently failed "${existing.fko?.representativeHeadline ?? fkoId}": ${errorMessage}`);
      } else {
        await writeQueueEntry(fkoId, existing);
      }
    }
  } catch (err) {
    logger.warn(`Could not update failed queue entry ${fkoId}: ${err.message}`);
  }
}

/**
 * Returns the count of currently pending FKOs.
 * @returns {Promise<number>}
 */
export async function getPendingCount() {
  try {
    await mkdir(QUEUE_DIR, { recursive: true });
    const files = await readdir(QUEUE_DIR);
    const now   = Date.now();
    let count   = 0;
    for (const file of files) {
      if (!file.endsWith('.json') || file.startsWith('_')) continue;
      try {
        const raw   = await readFile(join(QUEUE_DIR, file), 'utf-8');
        const entry = JSON.parse(raw);
        if (entry.status === 'pending' &&
            (!entry.expiresAt || new Date(entry.expiresAt).getTime() > now)) {
          count++;
        }
      } catch {
        // Skip corrupt files
      }
    }
    return count;
  } catch {
    return 0;
  }
}

/**
 * Removes expired entries from the queue.
 * Called at the start of each run to keep the queue tidy.
 * @returns {Promise<number>} number of entries pruned
 */
export async function pruneExpired() {
  let pruned = 0;
  try {
    await mkdir(QUEUE_DIR, { recursive: true });
    const files = await readdir(QUEUE_DIR);
    const now   = Date.now();

    for (const file of files) {
      if (!file.endsWith('.json') || file.startsWith('_')) continue;
      try {
        const raw   = await readFile(join(QUEUE_DIR, file), 'utf-8');
        const entry = JSON.parse(raw);
        if (entry.expiresAt && new Date(entry.expiresAt).getTime() < now) {
          await markExpired(entry);
          pruned++;
        }
      } catch {
        // Skip corrupt files
      }
    }
  } catch (err) {
    logger.warn(`pruneExpired error: ${err.message}`);
  }
  return pruned;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

async function readQueueEntry(fkoId) {
  try {
    const raw = await readFile(join(QUEUE_DIR, `${fkoId}.json`), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeQueueEntry(fkoId, entry) {
  await mkdir(QUEUE_DIR, { recursive: true });
  const dest = join(QUEUE_DIR, `${fkoId}.json`);
  const tmp  = `${dest}.tmp`;
  // Atomic write: write to a temp file first, then rename.
  // A crash during write leaves the .tmp orphan, not a corrupt .json.
  // rename() is atomic on POSIX (same filesystem). (AFIE-005)
  await writeFile(tmp, JSON.stringify(entry, null, 2), 'utf-8');
  await rename(tmp, dest);
}

async function markExpired(entry) {
  try {
    const expiredEntry = { ...entry, status: 'expired', expiredAt: new Date().toISOString() };
    await mkdir(FAILED_DIR, { recursive: true });
    const dest = join(FAILED_DIR, `${entry.fkoId}.json`);
    const tmp  = `${dest}.tmp`;
    await writeFile(tmp, JSON.stringify(expiredEntry, null, 2), 'utf-8');
    await rename(tmp, dest);
    await unlink(join(QUEUE_DIR, `${entry.fkoId}.json`)).catch(() => {});
  } catch (err) {
    logger.warn(`Could not archive expired entry ${entry.fkoId}: ${err.message}`);
  }
}

/**
 * Strips the _sourceQueueId field before storing so it doesn't
 * contaminate the stored FKO data with dequeue-time metadata.
 */
function sanitiseFKO(fko) {
  const { _sourceQueueId, ...clean } = fko;
  return clean;
}
