/**
 * AFIE Startup Diagnostics
 *
 * Runs a full system health check on every server start.
 * Prints a clear, structured log so you can see in Render logs exactly
 * what is configured, what is missing, and where things will fail
 * before the first pipeline run begins.
 *
 * Output format:
 *   ╔══ AFIE SYSTEM DIAGNOSTICS ════════════════════
 *   ║  [CHECK] item ............. ✓ OK / ✗ FAIL / ⚠ WARN
 *   ╚══ READY / DEGRADED / BLOCKED ══════════════════
 */

import { readFile, access, stat } from 'fs/promises';
import { join, dirname }          from 'path';
import { fileURLToPath }          from 'url';
import { Logger }                 from './core/Logger.js';

const logger = new Logger('Diagnostics');

const __filename    = fileURLToPath(import.meta.url);
const PROJECT_ROOT  = join(dirname(__filename), '..', '..');
const DATA_DIR      = join(PROJECT_ROOT, 'data');
const CONFIG_PATH   = join(DATA_DIR, 'admin-config.json');
const SECRETS_PATH  = join(DATA_DIR, 'secrets.enc');
const OUTPUT_PATH   = join(DATA_DIR, 'output', 'latest.json');
const STATUS_PATH   = join(DATA_DIR, 'output', 'status.json');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function line(label, value, status, note = '') {
  const icon    = status === 'ok'   ? '✓' :
                  status === 'warn' ? '⚠' :
                  status === 'fail' ? '✗' : '·';
  const padded  = label.padEnd(36, '.');
  const val     = String(value).padEnd(28);
  const noteStr = note ? `  ← ${note}` : '';
  logger.info(`║  ${icon} ${padded} ${val}${noteStr}`);
}

async function fileExists(path) {
  try { await access(path); return true; } catch { return false; }
}

async function fileSize(path) {
  try { const s = await stat(path); return s.size; } catch { return 0; }
}

async function readJSON(path) {
  try { return JSON.parse(await readFile(path, 'utf-8')); } catch { return null; }
}

function maskKey(key) {
  if (!key || key.length < 12) return key ? '(set, too short)' : '(not set)';
  return key.slice(0, 6) + '••••••••••••' + key.slice(-4);
}

// ─── Check groups ─────────────────────────────────────────────────────────────

async function checkFilesystem() {
  logger.info('║');
  logger.info('║  ── File System & Persistence ──────────────────────────');

  // Data directory
  const dataDirExists = await fileExists(DATA_DIR);
  line('data/ directory', DATA_DIR, dataDirExists ? 'ok' : 'fail',
    dataDirExists ? '' : 'will be created on first run');

  // admin-config.json
  const configExists = await fileExists(CONFIG_PATH);
  if (configExists) {
    const sz = await fileSize(CONFIG_PATH);
    line('admin-config.json', `${sz} bytes`, 'ok');
  } else {
    line('admin-config.json', 'missing', 'warn', 'seeds will be written on first run');
  }

  // secrets.enc
  const secretsExists = await fileExists(SECRETS_PATH);
  if (secretsExists) {
    const sz = await fileSize(SECRETS_PATH);
    line('secrets.enc', `${sz} bytes`, 'ok', 'encrypted API keys present');
  } else {
    line('secrets.enc', 'missing', 'warn', 'no keys saved via Admin panel yet');
  }

  // latest.json (pipeline output)
  const outputExists = await fileExists(OUTPUT_PATH);
  if (outputExists) {
    const out = await readJSON(OUTPUT_PATH);
    const storyCount = out?.stories?.length ?? 0;
    const ts  = out?.generatedAt ? new Date(out.generatedAt).toLocaleString() : 'unknown';
    line('data/output/latest.json', `${storyCount} stories`, 'ok', `last written: ${ts}`);
  } else {
    line('data/output/latest.json', 'missing', 'warn', 'no pipeline run has completed yet');
  }

  // status.json
  const statusExists = await fileExists(STATUS_PATH);
  if (statusExists) {
    const st = await readJSON(STATUS_PATH);
    const phase = st?.phase ?? 'unknown';
    const ts    = st?.updatedAt ? new Date(st.updatedAt).toLocaleString() : '?';
    const icon  = phase === 'completed' ? 'ok' : phase === 'error' ? 'fail' : 'warn';
    line('data/output/status.json', phase, icon, `last updated: ${ts}`);
    if (phase === 'error') {
      logger.info(`║     ✗ Last error: ${st.error ?? 'unknown'}`);
    }
  } else {
    line('data/output/status.json', 'missing', 'warn', 'pipeline has never run');
  }

  // Render disk detection
  const isRender   = !!process.env.RENDER;
  const renderDisk = process.env.RENDER_DISK_MOUNT_PATH;
  if (isRender) {
    if (renderDisk) {
      line('Render persistent disk', renderDisk, 'ok');
    } else {
      line('Render persistent disk', 'NOT MOUNTED', 'warn',
        'data/ will be wiped on every redeploy — enable Render disk in dashboard or render.yaml');
    }
  } else {
    line('Environment', 'local / non-Render', 'ok');
  }
}

async function checkConfiguration() {
  logger.info('║');
  logger.info('║  ── Admin Configuration ────────────────────────────────');

  const config = await readJSON(CONFIG_PATH);

  if (!config) {
    line('admin-config.json', 'not yet created', 'warn', 'will seed automatically on first pipeline run');
    return null;
  }

  // Active provider
  const activeProvider = config.providers?.active;
  if (activeProvider) {
    line('Active AI provider', activeProvider, 'ok');
  } else {
    line('Active AI provider', 'NOT SET', 'fail', 'set via Admin Panel → Intelligence Providers');
  }

  // Provider registry
  const registry = config.providers?.registry || {};
  const regKeys  = Object.keys(registry);
  line('Registered providers', regKeys.join(', ') || '(none)', regKeys.length ? 'ok' : 'warn');

  // Active provider config
  if (activeProvider && registry[activeProvider]) {
    const pc = registry[activeProvider];
    line(`  ${activeProvider} endpoint`, pc.endpoint || '(default)', 'ok');
    line(`  ${activeProvider} model`, pc.defaultModel || '(not set)',
      pc.defaultModel ? 'ok' : 'warn', pc.defaultModel ? '' : 'using adapter default');

    // Warn if model name looks like OpenRouter format (provider/model) but endpoint is Groq
    if (pc.defaultModel?.includes('/') && pc.endpoint?.includes('groq.com')) {
      line(`  ⚠ model name format`, 'may be wrong for Groq', 'warn',
        'Groq uses plain model names like "llama-3.3-70b-versatile", not "provider/model" paths');
    }
    line(`  ${activeProvider} enabled`, pc.enabled ? 'yes' : 'NO',
      pc.enabled ? 'ok' : 'fail', pc.enabled ? '' : 'set enabled:true in Admin Panel');
  } else if (activeProvider) {
    line(`  ${activeProvider} registry entry`, 'MISSING', 'fail',
      'active provider not in registry — check Admin Panel');
  }

  // Sources
  const sources = config.sources ? Object.values(config.sources) : [];
  const enabledSources = sources.filter(s => s.enabled !== false);
  line('Configured sources', `${enabledSources.length} enabled / ${sources.length} total`,
    enabledSources.length ? 'ok' : 'fail', enabledSources.length ? '' : 'no sources — nothing to collect');

  // Enrichment
  const enrichEnabled = config.pipeline?.enrichmentEnabled ?? false;
  line('V2B enrichment', enrichEnabled ? 'enabled' : 'disabled',
    enrichEnabled ? 'ok' : 'warn');

  // Morning brief
  const briefEnabled = config.pipeline?.morningBriefEnabled ?? true;
  line('Morning Brief', briefEnabled ? 'enabled' : 'disabled',
    briefEnabled ? 'ok' : 'warn');

  // Pipeline interval
  const intervalMin = config.pipeline?.collectionIntervalMinutes ?? 60;
  line('Pipeline interval', `${intervalMin} minutes`, 'ok');

  return config;
}

async function checkSecrets(config) {
  logger.info('║');
  logger.info('║  ── API Keys & Secrets ─────────────────────────────────');

  const activeProvider = config?.providers?.active;

  // Helper: check env var
  function envKey(name) {
    return process.env[name] || null;
  }

  // Try to read the encrypted secrets file
  let encryptedSecrets = {};
  let encryptedKeyNames = [];
  const secretsExist = await fileExists(SECRETS_PATH);
  if (secretsExist) {
    try {
      const raw = await readFile(SECRETS_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      // secrets.enc structure: { version, updatedAt, entries: [ { key, iv, tag, data } ] }
      // The actual key names are in parsed.entries[].key
      if (Array.isArray(parsed.entries)) {
        encryptedKeyNames = parsed.entries.map(e => e.key).filter(Boolean);
        encryptedSecrets  = Object.fromEntries(encryptedKeyNames.map(k => [k, true]));
        line('secrets.enc keys present', encryptedKeyNames.join(', ') || '(empty)',
          encryptedKeyNames.length ? 'ok' : 'warn');
      } else {
        // Flat structure — treat top-level keys as secret names
        encryptedKeyNames = Object.keys(parsed).filter(k => !['version','updatedAt','createdAt'].includes(k));
        encryptedSecrets  = Object.fromEntries(encryptedKeyNames.map(k => [k, true]));
        line('secrets.enc keys present', encryptedKeyNames.join(', ') || '(empty)',
          encryptedKeyNames.length ? 'ok' : 'warn');
      }
    } catch {
      line('secrets.enc', 'CORRUPT OR UNREADABLE', 'fail', 'try factory reset in Admin Panel');
    }
  } else {
    line('secrets.enc', 'not found', 'warn', 'save keys via Admin Panel or use env vars');
  }

  // Check each provider's key source
  const providers = [
    { id: 'anthropic', envVar: 'ANTHROPIC_API_KEY', secretKey: 'anthropic_api_key' },
    { id: 'gemini',    envVar: 'GEMINI_API_KEY',    secretKey: 'gemini_api_key'    },
    { id: 'openai',    envVar: 'OPENAI_API_KEY',     secretKey: 'openai_api_key'    },
    { id: 'local',     envVar: 'LOCAL_API_KEY',      secretKey: 'local_api_key'     },
  ];

  for (const p of providers) {
    const fromEnv    = envKey(p.envVar);
    const fromVault  = encryptedSecrets[p.secretKey] === true; // true = key name found in entries[]
    const isActive   = p.id === activeProvider;
    const label      = `  ${p.id} key${isActive ? ' (ACTIVE)' : ''}`;

    if (fromEnv) {
      line(label, maskKey(fromEnv), 'ok', 'from env var');
    } else if (fromVault) {
      // Vault value is encrypted — just confirm it's present
      line(label, '(encrypted in secrets.enc)', 'ok', 'from Admin Panel');
    } else if (isActive) {
      line(label, 'MISSING', 'fail',
        `active provider has no key — add via Settings or Admin Panel → ${p.envVar}`);
    } else {
      line(label, 'not set', 'ok', 'provider not active');
    }
  }

  // NewsAPI
  const newsKey = envKey('NEWSAPI_KEY') || encryptedSecrets['newsapi_key'];
  line('  newsapi key', newsKey ? '(set)' : 'not set', newsKey ? 'ok' : 'warn',
    newsKey ? '' : 'newsapi sources will be skipped');
}

async function checkModules() {
  logger.info('║');
  logger.info('║  ── Module Load Check ──────────────────────────────────');

  const modules = [
    { label: 'IntelligenceRouter',            path: './intelligence/IntelligenceRouter.js' },
    { label: 'Pass1Runner',                   path: './pass1/Pass1Runner.js' },
    { label: 'Pass2Runner',                   path: './pass2/Pass2Runner.js' },
    { label: 'MorningBriefGenerator',         path: './MorningBriefGenerator.js' },
    { label: 'StorageWriter',                 path: './output/StorageWriter.js' },
    { label: 'StoryMatcher',                  path: './memory/StoryMatcher.js' },
    { label: 'AdminConfigReader',             path: './config/AdminConfigReader.js' },
    { label: 'V2B EvidenceEnrichmentOrch.',   path: '../../src/v2b/EvidenceEnrichmentOrchestrator.js' },
    { label: 'V2B AIProviderRegistry',        path: '../../src/v2b/AIProviderRegistry.js' },
    { label: 'V2B BaseAIProvider',            path: '../../src/v2b/BaseAIProvider.js' },
  ];

  for (const mod of modules) {
    try {
      await import(mod.path);
      line(mod.label, 'loaded OK', 'ok');
    } catch (err) {
      line(mod.label, 'LOAD FAILED', 'fail', err.message.slice(0, 80));
    }
  }
}

async function checkNetwork() {
  logger.info('║');
  logger.info('║  ── Network Connectivity ───────────────────────────────');

  const targets = [
    { label: 'api.anthropic.com',   url: 'https://api.anthropic.com' },
    { label: 'generativelanguage.googleapis.com', url: 'https://generativelanguage.googleapis.com' },
    { label: 'api.openai.com',      url: 'https://api.openai.com' },
    { label: 'api.groq.com',        url: 'https://api.groq.com' },
    { label: 'newsapi.org',         url: 'https://newsapi.org' },
    { label: 'feeds.reuters.com',   url: 'https://feeds.reuters.com', warnOnly: true },  // blocks server probes — unreachable here is normal
  ];

  for (const t of targets) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(t.url, { method: 'HEAD', signal: ctrl.signal })
        .catch(() => fetch(t.url, { signal: ctrl.signal })) // some hosts reject HEAD
        .catch(e => { throw e; });
      clearTimeout(timer);
      // Any response (even 401/404) means the host is reachable
      line(t.label, `reachable (HTTP ${res.status})`, 'ok');
    } catch (err) {
      const reason = err.name === 'AbortError' ? 'timeout (5s)' : err.message.slice(0, 60);
      line(t.label, 'UNREACHABLE', t.warnOnly ? 'warn' : 'fail',
        reason + (t.warnOnly ? ' (expected — this host blocks server probes)' : ''));
    }
  }
}

async function checkRSSParsers() {
  logger.info('║');
  logger.info('║  ── RSS / Feed Parsers ─────────────────────────────────');

  try {
    await import('rss-parser');
    line('rss-parser', 'installed', 'ok');
  } catch {
    line('rss-parser', 'MISSING', 'fail', 'run: npm install rss-parser');
  }

  try {
    await import('@anthropic-ai/sdk');
    line('@anthropic-ai/sdk', 'installed', 'ok');
  } catch {
    line('@anthropic-ai/sdk', 'not installed', 'warn', 'only needed if using Anthropic provider');
  }
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function runDiagnostics({ networkCheck = true } = {}) {
  const start = Date.now();

  logger.info('╔══════════════════════════════════════════════════════════');
  logger.info('║  AFIE SYSTEM DIAGNOSTICS');
  logger.info(`║  ${new Date().toISOString()}`);
  logger.info(`║  Node ${process.version}  |  PID ${process.pid}`);
  logger.info(`║  cwd: ${process.cwd()}`);
  logger.info(`║  Project root: ${PROJECT_ROOT}`);
  logger.info('╠══════════════════════════════════════════════════════════');

  const results = { errors: 0, warnings: 0 };

  // Intercept logger to count errors/warnings
  const origInfo = logger.info.bind(logger);
  logger.info = (msg) => {
    if (msg.includes('✗')) results.errors++;
    if (msg.includes('⚠')) results.warnings++;
    origInfo(msg);
  };

  try {
    await checkFilesystem();
    const config = await checkConfiguration();
    await checkSecrets(config);
    await checkModules();
    await checkRSSParsers();
    if (networkCheck) {
      await checkNetwork();
    }
  } catch (err) {
    logger.info(`║  ✗ Diagnostics error: ${err.message}`);
    results.errors++;
  }

  logger.info = origInfo; // restore

  const durationMs = Date.now() - start;
  logger.info('║');
  logger.info(`║  Completed in ${durationMs}ms`);

  if (results.errors > 0) {
    logger.info(`║  Status: ✗ BLOCKED — ${results.errors} error(s), ${results.warnings} warning(s)`);
    logger.info('║  Pipeline will fail until errors above are resolved.');
  } else if (results.warnings > 0) {
    logger.info(`║  Status: ⚠ DEGRADED — ${results.warnings} warning(s)`);
    logger.info('║  Pipeline may run but some features will be limited.');
  } else {
    logger.info('║  Status: ✓ ALL SYSTEMS GO');
  }

  logger.info('╚══════════════════════════════════════════════════════════');

  return results;
}
