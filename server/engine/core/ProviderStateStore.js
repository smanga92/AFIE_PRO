/**
 * AFIE ProviderStateStore
 *
 * Persistent cross-restart record of each AI provider's current quota/auth state.
 * Written when a provider is paused. Read at the start of every pipeline run.
 *
 * Persistence: data/output/provider-state.json
 *   — same directory as latest.json and status.json
 *   — created on first use; missing file = all providers available
 *
 * State types:
 *   available            — normal operation
 *   quota_exhausted_tpd  — daily tokens exhausted; auto-resumes at resumeAt
 *   quota_exhausted_monthly — monthly tokens exhausted; auto-resumes at resumeAt
 *   rate_limit_tpm       — per-minute throttle (short-lived; not persisted here)
 *   auth_failed          — invalid credentials; requires operator action; NO resumeAt
 *
 * Design:
 *   - TPD/monthly pauses: auto-clear when resumeAt passes on next run check
 *   - auth_failed: never auto-clears; cleared only by successful testConnectivity()
 *   - Multiple providers are tracked independently in the same file
 */

import { readFile, writeFile, mkdir, rename } from 'fs/promises';
import { join, dirname }              from 'path';
import { fileURLToPath }              from 'url';
import { Logger }                     from './Logger.js';

const logger = new Logger('ProviderStateStore');

const __filename  = fileURLToPath(import.meta.url);
// server/engine/core → server/engine → server → project root
const PROJECT_ROOT = join(dirname(__filename), '..', '..', '..');
const STATE_FILE   = join(PROJECT_ROOT, 'data', 'output', 'provider-state.json');
const OUTPUT_DIR   = join(PROJECT_ROOT, 'data', 'output');

// ─── Sentinel for corrupt state ───────────────────────────────────────────────
// Used internally when provider-state.json cannot be parsed.
// Exported so callers (tests, runner) can detect this specific case.
export const CORRUPT_STATE_SENTINEL = Object.freeze({ _corrupted: true });

/**
 * Resets the in-process corruption latch.
 *
 * FOR TEST USE ONLY — NOT for use in production code.
 *
 * In production the latch is cleared by writeAll() after a successful atomic
 * write, or by readAll() when a valid file is found after corruption was detected.
 * Tests share a module context and must reset the latch between test cases.
 */
export function resetStateCorruptionLatch() {
  _stateFileCorrupted = false;
}

// ─── In-process corruption latch ──────────────────────────────────────────────
// AFIE-006: Once corruption is detected during this process lifetime, all
// subsequent readAll() calls must return CORRUPT_STATE_SENTINEL rather than
// falling through to ENOENT → {} after the corrupt file has been backed up.
//
// Problem: readAll() detects corruption, backs up (renames) the file, returns
// CORRUPT_STATE_SENTINEL. A second readAll() sees ENOENT (file was renamed) and
// returns {} — which is indistinguishable from a clean first-run state, causing
// every paused provider to appear available again.
//
// Fix: Set this latch on first corruption detection. Once set, readAll() returns
// CORRUPT_STATE_SENTINEL for the remainder of the process, regardless of whether
// provider-state.json exists on disk.
//
// Reset path: writeAll() clears the latch — a successful write (from clearPause,
// setPaused, or operator recovery) means the file is now known-good.
let _stateFileCorrupted = false;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns the current persisted state for a provider.
 * Missing file or missing entry → { status: 'available' }
 * CORRUPT file → CORRUPT_STATE_SENTINEL (callers must check for this)
 *
 * @param {string} providerId
 * @returns {Promise<Object>}
 */
export async function getState(providerId) {
  const all = await readAll();
  // Propagate corruption sentinel — do not fabricate a healthy state
  if (all === CORRUPT_STATE_SENTINEL) return CORRUPT_STATE_SENTINEL;
  return all[providerId] || { status: 'available' };
}

/**
 * Returns { paused: boolean, resumeAt: Date|null }
 * for the given provider.
 *
 * TPD/monthly pauses auto-expire: if resumeAt has passed, the provider
 * is treated as available and the stale entry is cleared.
 *
 * auth_failed pauses never expire automatically.
 *
 * @param {string} providerId
 * @returns {Promise<{ paused: boolean, resumeAt: Date|null, reason: string|null }>}
 */
export async function isProviderPaused(providerId) {
  const state = await getState(providerId);

  // CORRUPT STATE — fail closed.
  // A corrupt provider-state.json must NOT be treated as "providers available."
  // Returning paused=true with reason='state_corrupted' halts AI processing
  // until the operator resolves the corruption or the file is rebuilt.
  // This is the only safe behavior: we cannot know whether a previously
  // paused provider is genuinely available or not.
  if (state === CORRUPT_STATE_SENTINEL || state?._corrupted) {
    return { paused: true, resumeAt: null, reason: 'state_corrupted' };
  }

  if (!state || state.status === 'available') {
    return { paused: false, resumeAt: null, reason: null };
  }

  if (state.status === 'auth_failed') {
    // Never auto-clears — requires operator action
    return { paused: true, resumeAt: null, reason: 'auth_failed' };
  }

  // Quota exhaustion: check if resumeAt has passed
  if (state.resumeAt) {
    const resumeTime = new Date(state.resumeAt).getTime();
    if (Date.now() >= resumeTime) {
      // Quota period has reset — clear the pause
      logger.info(`Provider "${providerId}" quota period has passed — clearing pause state`);
      await clearPause(providerId);
      return { paused: false, resumeAt: null, reason: null };
    }
    return { paused: true, resumeAt: new Date(state.resumeAt), reason: state.status };
  }

  // Paused with no resumeAt (should not normally happen except auth_failed)
  return { paused: true, resumeAt: null, reason: state.status };
}

/**
 * Persists a provider pause caused by a quota exhaustion or auth error.
 *
 * @param {string} providerId
 * @param {import('./ProviderErrorClassifier.js').ProviderError} providerError
 * @param {string} model   - Model that produced the error
 */
export async function setPaused(providerId, providerError, model = 'unknown') {
  const all  = await readAll();
  const now  = new Date().toISOString();

  const entry = {
    provider:    providerId,
    model,
    lastError:   providerError.rawMessage,
    lastErrorAt: now,
    pausedAt:    now,
  };

  if (providerError.errorClass === 'auth_failed') {
    // Auth failures have no automatic resume
    entry.status    = 'auth_failed';
    entry.resumeAt  = null;
    entry.retryAfterMs = null;
    entry.quotaType = null;
    entry.quotaLimit = null;
    entry.quotaUsed  = null;
    logger.error(`Provider "${providerId}" authentication failed — paused until credentials are fixed`);
    logger.error(`Fix: Admin Panel → Intelligence Providers → ${providerId} → update API key`);
  } else {
    // Quota exhaustion — has a resumeAt
    const retryMs  = providerError.retryAfterMs ?? 0;
    const resumeAt = retryMs > 0
      ? new Date(Date.now() + retryMs).toISOString()
      : null;

    entry.status      = providerError.errorClass;
    entry.resumeAt    = resumeAt;
    entry.retryAfterMs = retryMs;
    entry.quotaType   = providerError.quotaType;
    entry.quotaLimit  = providerError.quotaLimit;
    entry.quotaUsed   = providerError.quotaUsed;

    const minutesLeft = retryMs > 0 ? Math.ceil(retryMs / 60_000) : '?';
    logger.warn(`Provider "${providerId}" paused: ${providerError.errorClass}`);
    logger.warn(`  Quota: ${providerError.quotaType ?? 'unknown'} | Resumes: ${resumeAt ?? 'unknown'} (~${minutesLeft} min)`);
  }

  all[providerId] = entry;
  await writeAll(all);
}

/**
 * Clears the pause state for a provider (called after successful AI call,
 * or after a successful testConnectivity() following an auth_failed).
 *
 * @param {string} providerId
 */
export async function clearPause(providerId) {
  const all = await readAll();
  if (all[providerId] && all[providerId].status !== 'available') {
    logger.info(`Provider "${providerId}" pause cleared — resuming normal operation`);
    all[providerId] = { status: 'available' };
    await writeAll(all);
  }
}

// ─── Internal ─────────────────────────────────────────────────────────────────

async function readAll() {
  // AFIE-006: If corruption was detected earlier in this process lifetime, check
  // whether a valid file has since been restored before returning CORRUPT_STATE_SENTINEL.
  // If the latch is set but a valid file now exists (operator manually restored it),
  // clear the latch and return the valid data.
  // If the latch is set AND the file is still missing/corrupt, keep failing closed.
  if (_stateFileCorrupted) {
    try {
      const raw = await readFile(STATE_FILE, 'utf-8');
      const data = JSON.parse(raw);
      // Valid file found — operator has restored the state. Clear the latch.
      _stateFileCorrupted = false;
      logger.info(`provider-state.json has been restored — resuming normal provider state reads.`);
      return data;
    } catch (err) {
      if (err.code === 'ENOENT') {
        // File still absent (was renamed away during backup). Keep latch active.
        return CORRUPT_STATE_SENTINEL;
      }
      // File exists but is still corrupt. Keep latch active.
      return CORRUPT_STATE_SENTINEL;
    }
  }

  try {
    const raw = await readFile(STATE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return {}; // File does not exist yet — normal first run

    // AFIE-006: Malformed JSON is safety-critical. We must NOT return {} because
    // that silently converts every paused provider into an available one.
    // Set the in-process latch so all subsequent reads also return CORRUPT_STATE_SENTINEL.
    // Return CORRUPT_STATE_SENTINEL — it propagates through getState() →
    // isProviderPaused() → runner as paused=true / reason='state_corrupted',
    // halting AI processing until the operator resolves the corruption.
    _stateFileCorrupted = true;
    logger.error(`provider-state.json is malformed (${err.message})`);
    logger.error(`SAFETY: provider pause state cannot be read — AI processing will be HALTED this run.`);
    logger.error(`All providers treated as UNAVAILABLE until state is resolved.`);
    logger.error(`ACTION REQUIRED: inspect ${STATE_FILE} and verify provider states manually.`);
    try {
      const backup = `${STATE_FILE}.corrupt-${Date.now()}`;
      await rename(STATE_FILE, backup);
      logger.warn(`Corrupt file backed up to: ${backup}`);
      logger.warn(`To recover: restore a valid provider-state.json or delete it (resets all providers to available).`);
    } catch (_) { /* best-effort backup */ }

    return CORRUPT_STATE_SENTINEL;
  }
}

async function writeAll(data) {
  try {
    await mkdir(OUTPUT_DIR, { recursive: true });
    // AFIE-006: atomic write — crash mid-write leaves a .tmp orphan, not a
    // corrupt .json. rename() is atomic on POSIX same-filesystem paths.
    const tmp = `${STATE_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
    await rename(tmp, STATE_FILE);
    // AFIE-006: Successful write means the file is now known-good.
    // Clear the in-process corruption latch so subsequent reads use the file.
    _stateFileCorrupted = false;
  } catch (err) {
    logger.error(`Could not write provider-state.json: ${err.message}`);
    logger.error(`SAFETY: provider pause state may not be persisted — check disk/permissions.`);
  }
}
