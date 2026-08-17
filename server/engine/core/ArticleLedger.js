/**
 * AFIE ArticleLedger
 *
 * Persistent cross-run article identity and processing state store.
 * Gives the pipeline memory across scheduled runs so it does not
 * re-process articles that are already known and unchanged.
 *
 * Persistence: data/article-ledger.json
 *
 * Core invariant:
 *   "Do not pay AI to rediscover information AFIE already knows,
 *    unless there is a legitimate reason to reconsider it."
 *
 * Article states:
 *   collected          — received from source, not yet through AI
 *   duplicate          — eliminated by DuplicateDetector within this run
 *   unclustered        — passed cleaning but not assigned to a cluster
 *   fko_produced       — cluster produced an FKO
 *   ai_pending         — FKO is in the FKO queue awaiting AI
 *   ai_processed       — Pass 2 succeeded for this article's FKO
 *   ai_failed_permanent — Pass 2 failed with non-retryable error
 *   story_linked       — associated AnalysedStory saved in StoryStore
 *
 * Reconcile logic:
 *   NEW     — article not seen before → enters pipeline
 *   UPDATED — article seen but content hash changed → re-enters pipeline
 *   UNCHANGED — same hash, state is terminal → excluded from AI pipeline
 *   ai_pending — FKO already queued → excluded (handled by FKOQueue)
 *
 * Pruning: entries older than maxArticleAgeHours are removed each run
 * to keep the ledger compact (typically < 500 entries at any time).
 */

import { readFile, writeFile, mkdir, rename } from 'fs/promises';
import { join, dirname }              from 'path';
import { fileURLToPath }              from 'url';
import { Logger }                     from './Logger.js';

const logger = new Logger('ArticleLedger');

const __filename   = fileURLToPath(import.meta.url);
const PROJECT_ROOT = join(dirname(__filename), '..', '..', '..');
const LEDGER_FILE  = join(PROJECT_ROOT, 'data', 'article-ledger.json');
const DATA_DIR     = join(PROJECT_ROOT, 'data');

// ─── In-process corruption latch ─────────────────────────────────────────────
// AFIE-012: Once article-ledger.json corruption is detected during this process
// lifetime, all subsequent readLedger() calls that would return { ledger: {},
// corrupt: false } due to ENOENT (because the file was backed up/renamed) must
// instead return { ledger: {}, corrupt: true } — preventing markArticleState()
// and other callers from silently recreating the ledger as an empty file.
//
// Problem: readLedger() detects corruption, backs up (renames) the file, returns
// { ledger: {}, corrupt: true }. reconcileArticles() correctly halts. But then
// runner.js continues with pending FKO processing → Pass2Runner calls
// markArticleState() → readLedger() sees ENOENT (file was renamed) → returns
// { ledger: {}, corrupt: false } → writeLedger({}) writes an empty ledger,
// silently destroying the corruption record.
//
// Fix: Set this latch on first corruption detection. Once set, readLedger()
// returns { ledger: {}, corrupt: true } for ALL subsequent calls that would
// see ENOENT, preventing any write-through to a new empty ledger file.
//
// Reset path: writeLedger() clears the latch after a successful atomic write
// initiated by reconcileArticles() (which only writes from non-corrupt state).
// This handles the operator recovery path: restore file → next reconciliation
// writes a valid ledger → latch cleared.
let _ledgerFileCorrupted = false;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Resets the in-process corruption latch.
 *
 * FOR TEST USE ONLY — NOT for use in production code.
 *
 * In production the latch is cleared by a successful writeLedger() call
 * (which only happens after reconcileArticles() writes a valid ledger).
 * Tests run in a shared module context and need to reset the latch between
 * test cases that exercise the corruption path.
 *
 * If you find yourself calling this in non-test code, that is a design error.
 */
export function resetLedgerCorruptionLatch() {
  _ledgerFileCorrupted = false;
}

/**
 * Reconciles a fresh collection of articles against the persistent ledger.
 *
 * Returns three categories:
 *   newArticles     — never seen before → full pipeline
 *   updatedArticles — seen but content changed → re-enter pipeline
 *   (unchanged articles are silently excluded)
 *
 * Also counts:
 *   unchangedCount    — same hash, terminal state, excluded
 *   alreadyQueuedCount — state is ai_pending; handled by FKOQueue
 *
 * @param {Object[]} articles   - Raw collected articles from ArticleCollector
 * @param {number}   maxAgeHours - Prune ledger entries older than this
 * @returns {Promise<{
 *   newArticles: Object[],
 *   updatedArticles: Object[],
 *   unchangedCount: number,
 *   alreadyQueuedCount: number,
 *   ledgerCorrupt: boolean   — true when readLedger() returned an empty fallback due to corruption
 * }>}
 */
export async function reconcileArticles(articles, maxAgeHours = 72) {
  const { ledger, corrupt } = await readLedger();

  // AFIE-012: A corrupt ledger must NOT be silently treated as a healthy empty ledger.
  // Returning newArticles=articles here would send every collected article into full
  // AI processing as though all were brand new — wasting quota on duplicates and
  // potentially creating duplicate stories in the brief.
  //
  // Instead we return a corruption-halted result with no articles to process.
  // Pass1Runner must check ledgerCorrupt and halt Stage 1b without continuing to
  // the AI pipeline. The operator must resolve the corruption before normal
  // incremental processing can resume.
  //
  // We do NOT write a new ledger from corrupt state — that would overwrite whatever
  // valid data might be restored from the backup.
  if (corrupt) {
    logger.error(`Ledger: CORRUPT — reconciliation HALTED. No articles will be sent to AI processing.`);
    logger.error(`Ledger: This prevents mass reprocessing of already-seen articles.`);
    logger.error(`Ledger: Check the .corrupt backup file and restore to resume normal operation.`);
    logger.error(`Ledger: Once restored, the next run will resume normal incremental processing.`);
    return {
      newArticles:       [],
      updatedArticles:   [],
      unchangedCount:    0,
      alreadyQueuedCount: 0,
      ledgerCorrupt:     true,
    };
  }

  const now    = new Date().toISOString();

  const newArticles      = [];
  const updatedArticles  = [];
  let   unchangedCount   = 0;
  let   alreadyQueuedCount = 0;

  for (const article of articles) {
    const contentHash = computeHash(article.headline, article.body);
    const existing    = ledger[article.id];

    if (!existing) {
      // Never seen before
      ledger[article.id] = makeEntry(article, contentHash, now, 'collected');
      newArticles.push(article);

    } else if (existing.state === 'ai_pending') {
      // FKO already in the queue — do NOT re-enter the pipeline and do NOT
      // update lastSeen. Touching lastSeen would reset the expiry clock and
      // could keep stale entries alive past their TTL. The FKOQueue owns this
      // article's lifecycle until the provider recovers. (AFIE-004)
      alreadyQueuedCount++;

    } else if (contentHash !== existing.contentHash) {
      // Content changed since last seen — re-enter pipeline
      existing.contentHash = contentHash;
      existing.lastSeen    = now;
      existing.state       = 'collected';  // reset to allow re-processing
      existing.storyId     = existing.storyId || null;  // preserve story link if exists
      updatedArticles.push(article);

    } else if (existing.state === 'fko_produced' && !existing.storyId) {
      // Integrity check: cluster produced an FKO but no story was ever saved
      // (pipeline crashed between FKO creation and story persistence)
      // Re-enter so the cluster is re-derived
      existing.lastSeen = now;
      existing.state    = 'collected';
      updatedArticles.push(article);
      logger.debug(`Re-entering article "${article.headline.slice(0, 60)}" — FKO produced but no story linked`);

    } else {
      // Unchanged and in a terminal or in-progress state — exclude from AI pipeline
      existing.lastSeen = now;
      unchangedCount++;
    }
  }

  // Prune old entries to keep the ledger compact
  const pruned = pruneOldEntries(ledger, maxAgeHours, now);
  if (pruned > 0) logger.debug(`Ledger: pruned ${pruned} expired entries`);

  await writeLedger(ledger);

  logger.info(`Ledger: ${newArticles.length} new, ${updatedArticles.length} updated, ${unchangedCount} unchanged, ${alreadyQueuedCount} already queued`);

  return { newArticles, updatedArticles, unchangedCount, alreadyQueuedCount, ledgerCorrupt: false };
}

/**
 * Updates the processing state for one or more articles in the ledger.
 *
 * @param {string|string[]} articleIds
 * @param {string}          state      - New state value
 * @param {Object}          [meta={}]  - Extra fields to merge (e.g. { storyId, fkoId })
 */
export async function markArticleState(articleIds, state, meta = {}) {
  const ids    = Array.isArray(articleIds) ? articleIds : [articleIds];
  const { ledger } = await readLedger(); // corrupt flag ignored here — best effort
  const now    = new Date().toISOString();

  for (const id of ids) {
    if (ledger[id]) {
      ledger[id].state   = state;
      ledger[id].lastSeen = now;
      Object.assign(ledger[id], meta);
    }
    // Silently ignore IDs not in the ledger (article may have been pruned)
  }

  await writeLedger(ledger);
}

/**
 * Returns ledger statistics for monitoring/logging.
 * @returns {Promise<Object>}
 */
export async function getLedgerStats() {
  const { ledger } = await readLedger();
  const counts = {};
  for (const entry of Object.values(ledger)) {
    counts[entry.state] = (counts[entry.state] || 0) + 1;
  }
  return { total: Object.keys(ledger).length, byState: counts };
}

// ─── Internal ─────────────────────────────────────────────────────────────────

function makeEntry(article, contentHash, now, state) {
  return {
    id:          article.id,
    contentHash,
    firstSeen:   now,
    lastSeen:    now,
    publishedAt: article.publishedAt,
    sourceId:    article.sourceId,
    state,
    fkoId:       null,
    storyId:     null,
  };
}

/**
 * Deterministic content hash: djb2 on (headline + body.slice(0,500)).
 * Returns a hex string. Same inputs always produce the same hash.
 *
 * AFIE-011 — Hash scope decision (intentional design, do not change without review):
 *
 *   Scope: headline + first 500 chars of body
 *
 *   Rationale:
 *     - The headline is always present and is the primary article identifier.
 *     - The first 500 body chars capture the lede and key facts — the part most
 *       likely to change when a story is corrected or updated.
 *     - Hashing the full body would be more precise but is deliberately avoided:
 *       minor whitespace normalisation, byline changes, or footer boilerplate
 *       added by RSS scrapers would cause spurious "content changed" detections,
 *       re-entering articles into the AI pipeline unnecessarily.
 *     - djb2 is used rather than crypto.createHash() to avoid async overhead in
 *       a hot loop (hundreds of articles per run); collision risk at this scale
 *       is negligible given that IDs are also URL-derived and deterministic.
 *
 *   Consequence: a change beyond the 500-char window is not detected.
 *   This is an accepted trade-off. If the system is used with sources that
 *   routinely update only article footers/corrections, the threshold may need
 *   increasing — but that is a configuration decision, not a bug.
 */
function computeHash(headline, body) {
  const content = (headline || '') + (body || '').slice(0, 500);
  let hash = 5381;
  for (let i = 0; i < content.length; i++) {
    hash = ((hash << 5) + hash) ^ content.charCodeAt(i);
    hash |= 0; // force 32-bit
  }
  return (hash >>> 0).toString(16); // unsigned hex
}

function pruneOldEntries(ledger, maxAgeHours, now) {
  const cutoff = Date.now() - maxAgeHours * 3_600_000;
  let pruned = 0;
  for (const [id, entry] of Object.entries(ledger)) {
    const lastSeen = entry.lastSeen ? new Date(entry.lastSeen).getTime() : 0;
    if (lastSeen < cutoff) {
      delete ledger[id];
      pruned++;
    }
  }
  return pruned;
}

async function readLedger() {
  // AFIE-012: If corruption was detected earlier in this process lifetime, check
  // whether a valid file has since been restored before returning corrupt state.
  // This mirrors the ProviderStateStore latch pattern.
  if (_ledgerFileCorrupted) {
    try {
      const raw = await readFile(LEDGER_FILE, 'utf-8');
      const ledger = JSON.parse(raw);
      // Valid file found — operator has restored the ledger. Clear the latch.
      _ledgerFileCorrupted = false;
      logger.info(`article-ledger.json has been restored — resuming normal ledger reads.`);
      return { ledger, corrupt: false };
    } catch (err) {
      if (err.code === 'ENOENT') {
        // File still absent (was renamed away during backup). Keep latch active.
        // CRITICAL: do NOT return corrupt: false here — that would allow writeLedger
        // to recreate the ledger as {}, silently destroying the backup's record.
        return { ledger: {}, corrupt: true };
      }
      // File exists but still corrupt. Keep latch active.
      return { ledger: {}, corrupt: true };
    }
  }

  try {
    const raw = await readFile(LEDGER_FILE, 'utf-8');
    return { ledger: JSON.parse(raw), corrupt: false };
  } catch (err) {
    if (err.code === 'ENOENT') return { ledger: {}, corrupt: false }; // First run — expected

    // AFIE-012: Malformed ledger is not silently discarded.
    // Returning {} causes ALL previously-seen articles to re-enter the AI pipeline
    // as "new", wasting quota on duplicates. We log loudly, back up the corrupt
    // file for diagnosis, and return { corrupt: true } so reconcileArticles
    // can propagate the ledgerCorrupt flag to the caller (Pass1Runner / runner).
    _ledgerFileCorrupted = true; // Set latch BEFORE backup so subsequent reads stay safe
    logger.error(`article-ledger.json is malformed (${err.message})`);
    logger.error(`SAFETY: ledger integrity lost — reconciliation will be HALTED this run. No AI processing will occur.`);
    logger.error(`ACTION REQUIRED: inspect ${LEDGER_FILE} and restore from backup if available.`);

    try {
      const backup = `${LEDGER_FILE}.corrupt-${Date.now()}`;
      await rename(LEDGER_FILE, backup);
      logger.warn(`Corrupt ledger backed up to: ${backup}`);
    } catch (_) { /* best-effort backup — disk may be full or path unavailable */ }

    return { ledger: {}, corrupt: true };
  }
}

async function writeLedger(ledger) {
  // AFIE-012: Refuse to write if the corruption latch is active.
  // This prevents markArticleState() and other callers from recreating the ledger
  // as {} after the corrupt file was backed up (renamed away, causing ENOENT).
  // A write from corrupt state would silently destroy the ledger history.
  //
  // The only legitimate write path during corrupt state is from reconcileArticles()
  // when the operator has restored a valid ledger file — but reconcileArticles()
  // checks ledgerCorrupt before calling writeLedger, so it won't reach here
  // during corruption. markArticleState() and getLedgerStats() call writeLedger()
  // without checking — this guard covers those callers.
  if (_ledgerFileCorrupted) {
    logger.warn(`writeLedger: BLOCKED — ledger corruption latch is active. Write suppressed to protect backup.`);
    logger.warn(`writeLedger: Restore article-ledger.json from the .corrupt backup to resume normal operation.`);
    return; // silently suppress the write — do NOT create {}
  }

  try {
    await mkdir(DATA_DIR, { recursive: true });
    // AFIE-012: atomic write — crash during write leaves a .tmp orphan, not a
    // corrupt ledger. rename() is atomic on POSIX same-filesystem paths.
    const tmp = `${LEDGER_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(ledger, null, 2), 'utf-8');
    await rename(tmp, LEDGER_FILE);
    // Successful write means the file is now known-good — clear the latch.
    // This handles the recovery path: operator restores file → reconcileArticles
    // writes a valid ledger → latch cleared for subsequent reads.
    _ledgerFileCorrupted = false;
  } catch (err) {
    logger.error(`Could not write article-ledger.json: ${err.message}`);
    logger.error(`Incremental deduplication will not persist across this run.`);
  }
}
