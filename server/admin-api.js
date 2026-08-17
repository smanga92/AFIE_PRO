/**
 * AFIE Admin API
 *
 * All /api/admin/* routes. Mounted by server/api.js.
 *
 * Authentication: httpOnly session cookie (afie_admin_session).
 * All routes except /login and /logout require a valid session.
 *
 * Endpoints:
 *   POST /api/admin/login
 *   POST /api/admin/logout
 *   GET  /api/admin/config
 *   PUT  /api/admin/config
 *   GET  /api/admin/config/export
 *   POST /api/admin/config/import
 *   GET  /api/admin/versions
 *   POST /api/admin/versions/:n/restore
 *   GET  /api/admin/sources
 *   PUT  /api/admin/sources/:id
 *   POST /api/admin/sources
 *   POST /api/admin/sources/test
 *   GET  /api/admin/providers
 *   PUT  /api/admin/providers/:id
 *   PUT  /api/admin/providers/active
 *   POST /api/admin/providers/test
 *   GET  /api/admin/secrets/meta
 *   POST /api/admin/secrets
 *   GET  /api/admin/audit
 *   POST /api/admin/diagnostics/run
 */

import { Router }     from 'express';
import { createHash, randomBytes, timingSafeEqual, scryptSync } from 'crypto';
import {
  readAdminConfig, writeAdminConfig,
  readSecrets, writeSecret, readSecretsMeta,
  listVersions, restoreVersion, getVersionDetail,
  appendAudit, readAudit,
  factoryReset,
} from './engine/config/AdminConfigReader.js';
import { createRouter, createTestRouter } from './engine/intelligence/IntelligenceRouter.js';
import { getAllProviderStats }            from './engine/core/ProviderStats.js';
import { getAllStats as getAllSourceStats } from './engine/core/SourceStats.js';
import { Logger }                         from './engine/core/Logger.js';
import { testEncryption }                 from './engine/core/Crypto.js';

const logger = new Logger('AdminAPI');

// ─── Session store (in-memory, single session) ────────────────────────────────
// One active session at a time — AFIE is single-operator.
// { token, expires }

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
let   _activeSession = null;

// ─── In-process login rate limiter ───────────────────────────────────────────
// Limits failed login attempts per source IP to prevent brute-force attacks.
// In-process storage is appropriate: AFIE is single-instance; no Redis needed.
// Limitation: resets on process restart. Documented below.
//
// Limits:
//   MAX_FAILED_ATTEMPTS — consecutive failures before lockout
//   LOCKOUT_WINDOW_MS   — lockout duration after limit reached
//
// Note: Because this is in-process, a process restart clears all lockouts.
// This is acceptable for a single-operator tool on a managed platform (Render).
// A restart-resistant solution would require persistent storage (file or DB).
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS   = 15 * 60 * 1000; // 15 minutes

// Map of IP → { failedCount, lockedUntil }
const _loginAttempts = new Map();

function isLoginAllowed(ip) {
  const entry = _loginAttempts.get(ip);
  if (!entry) return true;
  if (entry.lockedUntil && Date.now() < entry.lockedUntil) return false;
  // Lockout has expired — reset
  if (entry.lockedUntil && Date.now() >= entry.lockedUntil) {
    _loginAttempts.delete(ip);
  }
  return true;
}

function recordFailedLogin(ip) {
  const entry = _loginAttempts.get(ip) || { failedCount: 0, lockedUntil: null };
  entry.failedCount++;
  if (entry.failedCount >= MAX_FAILED_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCKOUT_WINDOW_MS;
    logger.warn(`Admin login: IP ${ip} locked out after ${entry.failedCount} failed attempts (${LOCKOUT_WINDOW_MS / 60000} min)`);
  }
  _loginAttempts.set(ip, entry);
}

function recordSuccessfulLogin(ip) {
  _loginAttempts.delete(ip);
}


// ─── Auth helpers ─────────────────────────────────────────────────────────────

function verifyPassword(candidate) {
  const hashEnv = process.env.ADMIN_PASSWORD_HASH;
  if (!hashEnv) {
    logger.error('ADMIN_PASSWORD_HASH is not set. Cannot authenticate.');
    return false;
  }

  // ── scrypt format (preferred, V8+) ───────────────────────────────────────
  // Format: scrypt:<hex-salt>:<hex-hash>
  // N=32768, r=8, p=1, keylen=64 — OWASP-acceptable minimum.
  // Generate with: node scripts/hash-password.js <password>
  if (hashEnv.startsWith('scrypt:')) {
    const parts = hashEnv.split(':');
    if (parts.length !== 3) return false;
    const [, saltHex, storedHash] = parts;
    try {
      const candidateHash = scryptSync(candidate, Buffer.from(saltHex, 'hex'), 64, {
        N: 32768, r: 8, p: 1,
      }).toString('hex');
      return timingSafeEqual(
        Buffer.from(candidateHash, 'hex'),
        Buffer.from(storedHash,    'hex')
      );
    } catch (err) {
      logger.error('scrypt verification error:', err.message);
      return false;
    }
  }

  // ── sha256 format (legacy migration path) ────────────────────────────────
  // Accepted for backward compatibility so existing deployments are not locked
  // out after upgrading. Operators should re-hash with:
  //   node scripts/hash-password.js <password>
  // and update ADMIN_PASSWORD_HASH to the new scrypt: value.
  if (hashEnv.startsWith('sha256:')) {
    logger.warn('ADMIN_PASSWORD_HASH uses legacy sha256 format. ' +
      'Re-run scripts/hash-password.js and update ADMIN_PASSWORD_HASH to use scrypt.');
    const parts = hashEnv.split(':');
    if (parts.length !== 3) return false;
    const [, saltHex, storedHash] = parts;
    const candidateHash = createHash('sha256')
      .update(saltHex + candidate)
      .digest('hex');
    try {
      return timingSafeEqual(
        Buffer.from(candidateHash, 'hex'),
        Buffer.from(storedHash,    'hex')
      );
    } catch { return false; }
  }

  logger.error('Unsupported ADMIN_PASSWORD_HASH format. Expected scrypt:<salt>:<hash> (or sha256: for legacy).');
  return false;
}

function createSessionToken() {
  return randomBytes(32).toString('hex');
}

function setSession(res) {
  const token   = createSessionToken();
  const expires = Date.now() + SESSION_TTL_MS;
  _activeSession = { token, expires };

  res.cookie('afie_admin_session', token, {
    httpOnly: true,
    sameSite: 'Strict',
    secure:   process.env.NODE_ENV === 'production',
    maxAge:   SESSION_TTL_MS,
  });
  return token;
}

function clearSession(res) {
  _activeSession = null;
  res.clearCookie('afie_admin_session');
}

// ─── Auth middleware ──────────────────────────────────────────────────────────

export function adminAuth(req, res, next) {
  const token = req.cookies?.afie_admin_session;

  if (!token || !_activeSession) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  if (_activeSession.expires < Date.now()) {
    _activeSession = null;
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }

  let tokensMatch = false;
  try {
    tokensMatch = timingSafeEqual(
      Buffer.from(token,                'hex'),
      Buffer.from(_activeSession.token, 'hex')
    );
  } catch { /* buffers different length */ }

  if (!tokensMatch) {
    return res.status(401).json({ error: 'Invalid session' });
  }

  next();
}

// ─── Router ───────────────────────────────────────────────────────────────────

export function createAdminRouter() {
  const router = Router();

  // ── Auth ───────────────────────────────────────────────────────────────────

  router.post('/login', (req, res) => {
    const { password } = req.body || {};
    if (!password) return res.status(400).json({ error: 'Password required' });

    // Server-side rate limiting — enforced regardless of frontend attempt counter
    const ip = req.ip || 'unknown';
    if (!isLoginAllowed(ip)) {
      logger.warn(`Admin login: rate-limited request from ${ip}`);
      return res.status(429).json({
        error: 'Too many failed login attempts. Try again later.',
        retryAfterMs: LOCKOUT_WINDOW_MS,
      });
    }

    if (!verifyPassword(password)) {
      recordFailedLogin(ip);
      logger.warn(`Failed admin login attempt from ${ip}`);
      return res.status(403).json({ error: 'Invalid password' });
    }

    recordSuccessfulLogin(ip);
    setSession(res);
    logger.info(`Admin login from ${ip}`);
    res.json({ ok: true, expiresIn: SESSION_TTL_MS });
  });

  router.post('/logout', adminAuth, (req, res) => {
    clearSession(res);
    logger.info('Admin logout');
    res.json({ ok: true });
  });

  // Probe endpoint — used by frontend to check if session cookie is still valid
  router.get('/session', adminAuth, (req, res) => {
    res.json({ ok: true, expiresAt: new Date(_activeSession.expires).toISOString() });
  });

  // ── Config ─────────────────────────────────────────────────────────────────

  router.get('/config', adminAuth, async (req, res) => {
    try {
      const config = await readAdminConfig();
      res.json(config);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/config', adminAuth, async (req, res) => {
    try {
      const { config, reason } = req.body || {};
      if (!config) return res.status(400).json({ error: 'Config body required' });

      const { versionNumber } = await writeAdminConfig(config, reason || '');
      await appendAudit({ action: 'config.updated', reason: reason || '', versionNumber });
      logger.info(`Admin config updated (snapshot v${versionNumber})`);
      res.json({ ok: true, versionNumber });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Config Export / Import ─────────────────────────────────────────────────

  router.get('/config/export', adminAuth, async (req, res) => {
    try {
      const config = await readAdminConfig();

      // Strip secrets and internal metadata — export is operational config only
      const exportable = {
        afie_config_export: true,
        exportedAt:         new Date().toISOString(),
        exportVersion:      1,
        providers:          sanitiseProviders(config.providers),
        sources:            config.sources,
        pipeline:           config.pipeline,
      };

      res.setHeader('Content-Disposition', `attachment; filename="afie-config-${new Date().toISOString().slice(0,10)}.json"`);
      res.json(exportable);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/config/import', adminAuth, async (req, res) => {
    try {
      const imported = req.body;
      if (!imported?.afie_config_export) {
        return res.status(400).json({ error: 'Invalid AFIE config export file. Missing afie_config_export marker.' });
      }

      const config = await readAdminConfig();
      const merged = {
        ...config,
        providers: imported.providers || config.providers,
        sources:   imported.sources   || config.sources,
        pipeline:  imported.pipeline  || config.pipeline,
      };

      const { versionNumber } = await writeAdminConfig(merged, 'Imported from config export');
      await appendAudit({ action: 'config.imported', exportedAt: imported.exportedAt, versionNumber });
      res.json({ ok: true, versionNumber });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Version history ────────────────────────────────────────────────────────

  router.get('/versions', adminAuth, async (req, res) => {
    try {
      const versions = await listVersions();
      res.json({ versions });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/versions/:n', adminAuth, async (req, res) => {
    try {
      const n      = parseInt(req.params.n, 10);
      const detail = await getVersionDetail(n);
      res.json(detail);
    } catch (err) {
      res.status(404).json({ error: `Version ${req.params.n} not found` });
    }
  });

  router.post('/versions/:n/restore', adminAuth, async (req, res) => {
    try {
      const n = parseInt(req.params.n, 10);
      await restoreVersion(n);
      await appendAudit({ action: 'config.restored', restoredVersion: n });
      logger.info(`Admin config restored to version ${n}`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Factory Reset ──────────────────────────────────────────────────────────
  // Restores built-in seed configuration.
  // NEVER touches data/stories/, data/output/, or data/briefs/.
  // Requires double-confirm body to prevent accidental invocation.
  router.post('/config/reset', adminAuth, async (req, res) => {
    try {
      const { confirm, clearSecrets = false } = req.body || {};
      if (confirm !== 'RESET') {
        return res.status(400).json({
          error: 'Factory reset requires { confirm: "RESET" } in the request body',
        });
      }

      const result = await factoryReset({ clearSecrets, confirm });
      await appendAudit({
        action:        'config.factory_reset',
        clearSecrets,
        note:          'Intelligence data (stories, briefs, output) was NOT affected',
      });
      logger.warn(`Factory reset performed (clearSecrets: ${clearSecrets})`);
      res.json({ ...result, note: 'Intelligence data preserved. Only operational config was reset.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Sources ────────────────────────────────────────────────────────────────

  router.get('/sources', adminAuth, async (req, res) => {
    try {
      const config  = await readAdminConfig();
      const stats   = getAllSourceStats();
      const byId    = Object.fromEntries(stats.map(s => [s.sourceId, s]));
      const sources = Object.values(config.sources || {}).map(src => ({
        ...src,
        runtime: byId[src.id] || null,
      }));
      res.json({ sources });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/sources/:id', adminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const update  = req.body;
      const config  = await readAdminConfig();

      if (!config.sources[id]) {
        return res.status(404).json({ error: `Source "${id}" not found` });
      }

      const prev    = { ...config.sources[id] };
      config.sources[id] = {
        ...prev,
        ...update,
        id,           // id is immutable
        isBuiltin: prev.isBuiltin,  // builtin flag is immutable
        updatedAt: new Date().toISOString(),
      };

      await writeAdminConfig(config, `Source "${id}" updated`);
      await appendAudit({
        action:   'source.updated',
        sourceId: id,
        changes:  diffObjects(prev, config.sources[id]),
      });

      res.json({ ok: true, source: config.sources[id] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/sources', adminAuth, async (req, res) => {
    try {
      const source = req.body;
      if (!source.id || !source.name || !source.url) {
        return res.status(400).json({ error: 'id, name, and url are required' });
      }

      const config = await readAdminConfig();
      if (config.sources[source.id]) {
        return res.status(409).json({ error: `Source "${source.id}" already exists` });
      }

      const now = new Date().toISOString();
      config.sources[source.id] = {
        type: 'rss', category: 'financial_media', reliabilityTier: 3,
        trustWeight: 0.7, priority: 5, enabled: true, status: 'testing',
        backupUrls: [], topics: [], notes: '', params: {},
        isBuiltin: false,
        ...source,
        addedAt:   now,
        updatedAt: now,
      };

      await writeAdminConfig(config, `New source "${source.id}" added`);
      await appendAudit({ action: 'source.added', sourceId: source.id, name: source.name });

      res.status(201).json({ ok: true, source: config.sources[source.id] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Test a source URL before saving
  router.post('/sources/test', adminAuth, async (req, res) => {
    try {
      const { url, type = 'rss', backupUrls = [] } = req.body || {};
      if (!url) return res.status(400).json({ error: 'url required' });

      if (type === 'rss') {
        const result = await testRSSFeed(url, backupUrls);
        res.json(result);
      } else if (type === 'newsapi') {
        const secrets = await readSecrets();
        const result  = await testNewsAPI(secrets.newsapi_key);
        res.json(result);
      } else {
        res.json({ ok: true, message: `Type "${type}" — manual verification required` });
      }
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Providers ──────────────────────────────────────────────────────────────

  router.get('/providers', adminAuth, async (req, res) => {
    try {
      const [config, secretsMeta, providerStats] = await Promise.all([
        readAdminConfig(),
        readSecretsMeta(),
        Promise.resolve(getAllProviderStats()),
      ]);

      const registry  = config.providers?.registry || {};
      const providers = Object.values(registry).map(p => ({
        ...p,
        secretStatus: secretsMeta[`${p.id}_api_key`] || { set: false },
        runtime:      providerStats.find(s => s.providerId === p.id) || null,
      }));

      res.json({
        active:    config.providers?.active,
        providers,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/providers/active', adminAuth, async (req, res) => {
    try {
      const { providerId } = req.body || {};
      const config = await readAdminConfig();

      if (!config.providers.registry[providerId]) {
        return res.status(404).json({ error: `Provider "${providerId}" not found` });
      }

      const prev = config.providers.active;
      config.providers.active = providerId;

      await writeAdminConfig(config, `Active provider changed to "${providerId}"`);
      await appendAudit({ action: 'provider.active.changed', prev, next: providerId });

      logger.info(`Active AI provider changed: ${prev} → ${providerId}`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // In-memory record of recent test results (cleared on restart — intentional)
  // Keyed by providerId, value = { ok, ts } where ts is Date.now()
  const _recentProviderTests = new Map();
  const TEST_FRESHNESS_MS    = 5 * 60 * 1000; // 5 minutes

  router.put('/providers/:id', adminAuth, async (req, res) => {
    try {
      const { id }   = req.params;
      const update   = req.body;
      const config   = await readAdminConfig();

      if (!config.providers.registry[id]) {
        return res.status(404).json({ error: `Provider "${id}" not found` });
      }

      // All fields freely editable — no connectivity test required before saving
      const prev = { ...config.providers.registry[id] };

      config.providers.registry[id] = { ...prev, ...update, id };
      await writeAdminConfig(config, `Provider "${id}" updated`);
      await appendAudit({
        action:     'provider.updated',
        providerId: id,
        changes:    diffObjects(prev, config.providers.registry[id]),
      });
      _recentProviderTests.delete(id); // consumed — require re-test for next change

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Test a provider using the currently STORED key (for config-only changes)
  router.post('/providers/test-current', adminAuth, async (req, res) => {
    try {
      const { providerId } = req.body || {};
      if (!providerId) return res.status(400).json({ error: 'providerId required' });

      const [config, secrets] = await Promise.all([readAdminConfig(), readSecrets()]);
      const provConfig = config.providers?.registry?.[providerId];
      if (!provConfig) return res.status(404).json({ error: `Provider "${providerId}" not found` });

      const apiKey = secrets[`${providerId}_api_key`];
      if (!apiKey) return res.status(400).json({ ok: false, error: `No API key stored for "${providerId}". Set a key first.` });

      const testRouter = createTestRouter(providerId, provConfig, apiKey);
      const result     = await testRouter.testConnectivity();
      if (result.ok) {
        _recentProviderTests.set(providerId, { ok: true, ts: Date.now() });
        // Clear any auth_failed or quota pause — the provider is now reachable
        const { clearPause } = await import('./engine/core/ProviderStateStore.js');
        await clearPause(providerId).catch(() => {});
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Test-before-commit for provider keys (new key being entered)
  router.post('/providers/test', adminAuth, async (req, res) => {
    try {
      const { providerId, apiKey } = req.body || {};
      if (!providerId || !apiKey) {
        return res.status(400).json({ error: 'providerId and apiKey required' });
      }

      const config     = await readAdminConfig();
      const provConfig = config.providers?.registry?.[providerId];
      if (!provConfig) {
        return res.status(404).json({ error: `Provider "${providerId}" not found` });
      }

      const testRouter = createTestRouter(providerId, provConfig, apiKey);
      const result     = await testRouter.testConnectivity();
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Secrets ────────────────────────────────────────────────────────────────

  router.get('/secrets/meta', adminAuth, async (req, res) => {
    try {
      const meta = await readSecretsMeta();
      res.json(meta);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Write a secret (after test-before-commit on the frontend)
  router.post('/secrets', adminAuth, async (req, res) => {
    try {
      const { key, value } = req.body || {};
      if (!key || !value) return res.status(400).json({ error: 'key and value required' });

      // Validate key name
      const ALLOWED_KEYS = ['anthropic_api_key', 'newsapi_key', 'openai_api_key', 'gemini_api_key', 'local_api_key'];
      if (!ALLOWED_KEYS.includes(key)) {
        return res.status(400).json({ error: `Unknown secret key "${key}". Allowed: ${ALLOWED_KEYS.join(', ')}` });
      }

      await writeSecret(key, value);
      await appendAudit({ action: 'secret.rotated', secretKey: key, note: 'value not logged' });
      logger.info(`Secret "${key}" rotated`);
      res.json({ ok: true, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Audit log ──────────────────────────────────────────────────────────────

  router.get('/audit', adminAuth, async (req, res) => {
    try {
      const limit   = parseInt(req.query.limit || '100', 10);
      const entries = await readAudit(limit);
      res.json({ entries, count: entries.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── System Diagnostics ────────────────────────────────────────────────────

  router.post('/diagnostics/run', adminAuth, async (req, res) => {
    try {
      const report = await runDiagnostics();
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

// ─── Diagnostics runner ───────────────────────────────────────────────────────

async function runDiagnostics() {
  const startMs = Date.now();
  const checks  = [];

  function check(name, category) {
    return async (fn) => {
      const t0 = Date.now();
      try {
        const result = await fn();
        checks.push({ name, category, status: result.ok ? 'healthy' : result.warning ? 'warning' : 'failed', latencyMs: Date.now() - t0, ...result });
      } catch (err) {
        checks.push({ name, category, status: 'failed', latencyMs: Date.now() - t0, error: err.message });
      }
    };
  }

  await Promise.all([

    // Encryption
    check('Encryption', 'security')(async () => {
      const r = testEncryption();
      return { ok: r.ok, message: r.ok ? 'AES-256-GCM round-trip successful' : r.error };
    }),

    // Admin config readable
    check('Admin Config', 'storage')(async () => {
      const config = await readAdminConfig();
      return { ok: !!config, message: config ? `v${config.version}, ${Object.keys(config.sources || {}).length} sources` : 'Could not read admin config' };
    }),

    // Secret store readable
    check('Secret Store', 'security')(async () => {
      const meta = await readSecretsMeta();
      const keys = Object.keys(meta);
      return { ok: true, warning: keys.length === 0, message: keys.length > 0 ? `${keys.length} secret(s) stored` : 'No secrets stored yet' };
    }),

    // Storage writable
    check('Storage Writable', 'storage')(async () => {
      const { access } = await import('fs/promises');
      try { await access('data'); return { ok: true, message: 'data/ directory accessible' }; }
      catch { return { ok: false, message: 'data/ directory not writable' }; }
    }),

    // Active AI provider connectivity
    check('AI Provider', 'providers')(async () => {
      const [config, secrets] = await Promise.all([readAdminConfig(), readSecrets()]);
      const activeId   = config.providers?.active || 'anthropic';
      const provConfig = config.providers?.registry?.[activeId];
      if (!provConfig) return { ok: false, message: `Provider "${activeId}" not found in config` };

      const apiKey = secrets[`${activeId}_api_key`];
      if (!apiKey) return { ok: false, message: `No API key set for "${activeId}"` };

      const testRouter = createTestRouter(activeId, provConfig, apiKey);
      const result     = await testRouter.testConnectivity();
      return {
        ok:      result.ok,
        message: result.ok ? `${activeId} reachable (${result.latencyMs}ms)` : result.error,
        latencyMs: result.latencyMs,
      };
    }),

    // Scheduler running
    check('Scheduler', 'engine')(async () => {
      const { serverState } = await import('./api.js');
      return { ok: serverState.schedulerRunning, message: serverState.schedulerRunning ? 'Running' : 'Not running' };
    }),

    // RSS feed sample check (first 3 active RSS sources)
    check('RSS Feeds', 'sources')(async () => {
      const config = await readAdminConfig();
      const rssSources = Object.values(config.sources || {})
        .filter(s => s.type === 'rss' && s.enabled && s.status === 'active')
        .slice(0, 3);

      const results = await Promise.allSettled(rssSources.map(s => testRSSFeed(s.url, s.backupUrls || [])));
      const failures = results.filter(r => r.status === 'rejected' || !r.value?.ok);
      const passing  = results.length - failures.length;

      return {
        ok:      failures.length === 0,
        warning: failures.length > 0 && passing > 0,
        message: `${passing}/${results.length} sampled RSS feeds reachable`,
      };
    }),

    // NewsAPI connectivity
    check('NewsAPI', 'sources')(async () => {
      const secrets = await readSecrets();
      if (!secrets.newsapi_key) {
        return { ok: true, warning: true, message: 'No NewsAPI key set (RSS-only mode)' };
      }
      const result = await testNewsAPI(secrets.newsapi_key);
      return result;
    }),

  ]);

  const healthy = checks.filter(c => c.status === 'healthy').length;
  const warnings = checks.filter(c => c.status === 'warning').length;
  const failed  = checks.filter(c => c.status === 'failed').length;
  const overall = failed > 0 ? 'failed' : warnings > 0 ? 'warning' : 'healthy';

  return {
    overall,
    runAt:     new Date().toISOString(),
    durationMs: Date.now() - startMs,
    summary:   { healthy, warnings, failed, total: checks.length },
    checks,
  };
}

// ─── Test helpers ─────────────────────────────────────────────────────────────

async function testRSSFeed(url, backupUrls = []) {
  const urls = [url, ...backupUrls].filter(Boolean);

  for (const testUrl of urls) {
    try {
      const controller = new AbortController();
      const timer      = setTimeout(() => controller.abort(), 12_000);

      const response = await fetch(testUrl, {
        signal:  controller.signal,
        headers: { 'User-Agent': 'AFIE-Admin-Test/1.0' },
      });
      clearTimeout(timer);

      if (!response.ok) {
        continue; // try next URL
      }

      const text  = await response.text();
      const valid = text.includes('<rss') || text.includes('<feed') || text.includes('<?xml');
      const count = (text.match(/<item|<entry/g) || []).length;

      return {
        ok:           valid,
        reachable:    true,
        feedValid:    valid,
        articleCount: count,
        urlUsed:      testUrl,
        message:      valid
          ? `Feed valid, ${count} items found (${testUrl === url ? 'primary' : 'backup'} URL)`
          : 'URL reachable but does not appear to be a valid RSS/Atom feed',
      };
    } catch {
      // try next URL
    }
  }

  return { ok: false, reachable: false, feedValid: false, articleCount: 0, message: 'All URLs unreachable' };
}

async function testNewsAPI(apiKey) {
  if (!apiKey) return { ok: false, message: 'No NewsAPI key configured' };
  try {
    const controller = new AbortController();
    const timer      = setTimeout(() => controller.abort(), 10_000);

    const response = await fetch(
      `https://newsapi.org/v2/top-headlines?country=us&pageSize=1&apiKey=${apiKey}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);

    const data = await response.json();
    if (data.status === 'ok') {
      return { ok: true, message: `NewsAPI reachable (${data.totalResults} articles available)` };
    }
    return { ok: false, message: data.message || 'NewsAPI returned error' };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function sanitiseProviders(providers) {
  if (!providers) return providers;
  const safe = { active: providers.active, registry: {} };
  for (const [id, p] of Object.entries(providers.registry || {})) {
    // Never export API keys (they're in secrets.enc anyway)
    const { ...rest } = p;
    safe.registry[id] = rest;
  }
  return safe;
}

function diffObjects(prev, next) {
  const changes = {};
  const keys    = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) {
      changes[k] = { prev: prev[k], next: next[k] };
    }
  }
  return changes;
}
