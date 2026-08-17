/**
 * AFIE AdminConfigReader
 *
 * Single point of access for all admin-managed configuration.
 * Called by the engine at the start of each pipeline run.
 *
 * Responsibilities:
 *   - Read data/admin-config.json (plain JSON, operational config)
 *   - Read and decrypt data/secrets.enc (encrypted API keys)
 *   - Initialise both files from seeds on first boot
 *   - Return a merged runtime config object to the engine
 *   - Never expose decrypted secrets outside this module's runtime context
 *
 * The engine receives decrypted key values only in memory.
 * They are never written to disk, logs, or API responses.
 *
 * Fallback chain for API keys:
 *   1. Encrypted secret store (admin-managed)
 *   2. Environment variable (legacy / local dev)
 *   3. undefined (engine will fail gracefully)
 */

import { readFile, writeFile, mkdir } from 'fs/promises';
import { join, dirname }              from 'path';
import { fileURLToPath }              from 'url';
import { encrypt, decrypt }           from '../core/Crypto.js';
import { Logger }                     from '../core/Logger.js';
import { SEED_PROVIDERS, SEED_SOURCES, SEED_PIPELINE } from './seeds.js';

const logger = new Logger('AdminConfigReader');

// Resolve from project root so paths are stable regardless of cwd
// (important for Render disk mount at /opt/render/project/src/data)
const __filename     = fileURLToPath(import.meta.url);
const PROJECT_ROOT   = join(dirname(__filename), '..', '..', '..'); // config → engine → server → project
const DATA_DIR       = join(PROJECT_ROOT, 'data');
const CONFIG_PATH    = join(DATA_DIR, 'admin-config.json');
const SECRETS_PATH   = join(DATA_DIR, 'secrets.enc');
const VERSIONS_DIR   = join(DATA_DIR, 'admin-versions');
const AUDIT_PATH     = join(DATA_DIR, 'admin-audit.jsonl');

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns the full runtime admin config including decrypted secrets.
 * Called once at the start of each pipeline run.
 *
 * @returns {Promise<AdminRuntimeConfig>}
 */
export async function getAdminConfig() {
  const [config, secrets] = await Promise.all([
    readAdminConfig(),
    readSecrets(),
  ]);

  return { config, secrets };
}

/**
 * Reads admin-config.json. Initialises from seeds if missing.
 * @returns {Promise<Object>}
 */
export async function readAdminConfig() {
  try {
    const raw = await readFile(CONFIG_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch {
    logger.info('No admin-config.json found — initialising from seeds');
    return initFromSeeds();
  }
}

/**
 * Writes a new admin config. Creates a version snapshot of the previous config.
 * @param {Object} newConfig
 * @param {string} [reason]
 * @returns {Promise<{ versionNumber: number }>}
 */
export async function writeAdminConfig(newConfig, reason = '') {
  await ensureDirs();

  // Snapshot previous config before overwriting
  let versionNumber = 1;
  try {
    const existing = JSON.parse(await readFile(CONFIG_PATH, 'utf-8'));
    versionNumber  = await snapshotVersion(existing, reason);
  } catch {
    // First write — no prior version to snapshot
  }

  const toWrite = {
    ...newConfig,
    version:   (newConfig.version || 0) + 1,
    updatedAt: new Date().toISOString(),
  };

  await writeFile(CONFIG_PATH, JSON.stringify(toWrite, null, 2), 'utf-8');
  logger.info(`Admin config saved (version ${toWrite.version})`);

  return { versionNumber };
}

/**
 * Returns decrypted secrets. Never logs or returns key values.
 * @returns {Promise<Object>} { anthropic_api_key, newsapi_key, ... } (plaintext)
 */
export async function readSecrets() {
  const result = {};

  try {
    const raw   = JSON.parse(await readFile(SECRETS_PATH, 'utf-8'));
    const entries = raw.entries || {};

    for (const [key, encrypted] of Object.entries(entries)) {
      try {
        result[key] = decrypt(encrypted);
      } catch (err) {
        logger.error(`Failed to decrypt secret "${key}": ${err.message}`);
      }
    }
  } catch {
    // No secrets file yet — fall back to env vars (handled by callers)
  }

  // Fallback: env vars — checked if secrets.enc has no entry for that key.
  // Set any of these in your Render dashboard (or .env locally) to bootstrap
  // a provider without going through the Admin Panel first.
  result.anthropic_api_key ??= process.env.ANTHROPIC_API_KEY;
  result.openai_api_key    ??= process.env.OPENAI_API_KEY;
  result.gemini_api_key    ??= process.env.GEMINI_API_KEY;
  result.local_api_key     ??= process.env.LOCAL_API_KEY;   // Groq, Ollama, Together, etc.
  result.newsapi_key       ??= process.env.NEWSAPI_KEY;

  return result;
}

/**
 * Encrypts and stores a secret. Reads existing file, merges, writes back.
 * @param {string} key        - e.g. 'anthropic_api_key'
 * @param {string} plaintext  - the secret value
 */
export async function writeSecret(key, plaintext) {
  await ensureDirs();

  let existing = { version: 1, entries: {} };
  try {
    existing = JSON.parse(await readFile(SECRETS_PATH, 'utf-8'));
  } catch { /* first write */ }

  existing.entries[key] = {
    ...encrypt(plaintext),
    updatedAt: new Date().toISOString(),
  };
  existing.updatedAt = new Date().toISOString();

  await writeFile(SECRETS_PATH, JSON.stringify(existing, null, 2), 'utf-8');
  logger.info(`Secret "${key}" updated`);
}

/**
 * Returns the secrets metadata (which keys are set, when updated).
 * Never returns decrypted values.
 * @returns {Promise<Object>}
 */
export async function readSecretsMeta() {
  try {
    const raw     = JSON.parse(await readFile(SECRETS_PATH, 'utf-8'));
    const entries = raw.entries || {};
    const meta    = {};

    for (const [key, entry] of Object.entries(entries)) {
      meta[key] = { set: true, updatedAt: entry.updatedAt };
    }
    return meta;
  } catch {
    return {};
  }
}

// ─── Version history ──────────────────────────────────────────────────────────

/**
 * Returns the list of saved versions (most recent first).
 */
export async function listVersions() {
  try {
    const raw = JSON.parse(await readFile(join(VERSIONS_DIR, 'index.json'), 'utf-8'));
    return (raw.versions || []).reverse();
  } catch {
    return [];
  }
}

/**
 * Restores a specific version as the current admin config.
 * Creates a snapshot of the current config before restoring.
 */
export async function restoreVersion(versionNumber) {
  const versionPath = join(VERSIONS_DIR, `v${versionNumber}.json`);
  const raw         = JSON.parse(await readFile(versionPath, 'utf-8'));

  await writeAdminConfig(raw.config, `Restored from version ${versionNumber}`);
  logger.info(`Restored admin config from version ${versionNumber}`);
}

// ─── Audit log ────────────────────────────────────────────────────────────────

/**
 * Appends one record to the audit log (append-only JSONL).
 */
export async function appendAudit(record) {
  await ensureDirs();
  const line = JSON.stringify({ ts: new Date().toISOString(), ...record }) + '\n';
  const { appendFile } = await import('fs/promises');
  await appendFile(AUDIT_PATH, line, 'utf-8');
}

/**
 * Reads the audit log, most recent entries first.
 * @param {number} [limit=100]
 */
export async function readAudit(limit = 100) {
  try {
    const raw   = await readFile(AUDIT_PATH, 'utf-8');
    const lines = raw.trim().split('\n').filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Performs a factory reset: restores built-in seed configuration.
 *
 * Safety guarantees:
 *   - Creates a snapshot of the current config before wiping
 *   - Never touches data/stories/, data/output/, or data/briefs/
 *   - Only clears secrets if clearSecrets === true (explicit opt-in)
 *   - Intelligence history is always preserved
 *
 * @param {Object}  options
 * @param {boolean} options.clearSecrets  - If true, also wipe secrets.enc
 * @param {string}  options.confirm       - Must equal 'RESET' to proceed
 */
export async function factoryReset({ clearSecrets = false, confirm } = {}) {
  if (confirm !== 'RESET') {
    throw new Error('Factory reset requires confirm: "RESET"');
  }

  await ensureDirs();

  // Snapshot current config before wiping
  try {
    const existing = JSON.parse(await readFile(CONFIG_PATH, 'utf-8'));
    await snapshotVersion(existing, 'Pre-factory-reset snapshot');
  } catch {
    // No existing config — nothing to snapshot
  }

  // Write fresh seed config
  const now    = new Date().toISOString();
  const config = {
    version:   1,
    updatedAt: now,
    providers: SEED_PROVIDERS,
    sources:   addTimestamps(SEED_SOURCES, now),
    pipeline:  SEED_PIPELINE,
  };
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');

  // Optionally clear secrets
  if (clearSecrets) {
    const emptySecrets = { version: 1, updatedAt: now, entries: {} };
    await writeFile(SECRETS_PATH, JSON.stringify(emptySecrets, null, 2), 'utf-8');
  }

  logger.info(`Factory reset complete (clearSecrets: ${clearSecrets})`);

  // Confirm data directories are untouched (log only — no deletion)
  logger.info('Intelligence data preserved: data/stories/, data/output/, data/briefs/ unchanged');

  return { ok: true, clearedSecrets: clearSecrets };
}

/**
 * Returns the full content of a specific version snapshot.
 * @param {number} versionNumber
 */
export async function getVersionDetail(versionNumber) {
  const versionPath = join(VERSIONS_DIR, `v${versionNumber}.json`);
  return JSON.parse(await readFile(versionPath, 'utf-8'));
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

async function initFromSeeds() {
  await ensureDirs();

  const now    = new Date().toISOString();
  const config = {
    version:   1,
    updatedAt: now,
    providers: SEED_PROVIDERS,
    sources:   addTimestamps(SEED_SOURCES, now),
    pipeline:  SEED_PIPELINE,
  };

  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
  logger.info('Admin config initialised from seeds');
  return config;
}

function addTimestamps(sources, now) {
  const result = {};
  for (const [id, src] of Object.entries(sources)) {
    result[id] = { ...src, addedAt: now, updatedAt: now };
  }
  return result;
}

async function snapshotVersion(config, reason) {
  await ensureDirs();

  // Read or create version index
  let index = { nextVersion: 1, versions: [] };
  try {
    index = JSON.parse(await readFile(join(VERSIONS_DIR, 'index.json'), 'utf-8'));
  } catch { /* first snapshot */ }

  const vn   = index.nextVersion;
  const meta = {
    versionNumber: vn,
    savedAt:       new Date().toISOString(),
    reason:        reason || '',
    configVersion: config.version,
  };

  // Write snapshot
  await writeFile(
    join(VERSIONS_DIR, `v${vn}.json`),
    JSON.stringify({ meta, config }, null, 2),
    'utf-8'
  );

  // Update index
  index.versions.push(meta);
  index.nextVersion = vn + 1;
  await writeFile(join(VERSIONS_DIR, 'index.json'), JSON.stringify(index, null, 2), 'utf-8');

  return vn;
}

async function ensureDirs() {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(VERSIONS_DIR, { recursive: true });
}
