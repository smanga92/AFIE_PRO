/**
 * AFIE API Server
 *
 * Thin Express API between the engine output files and the React frontend.
 *
 * Endpoints:
 *   GET  /api/intelligence      — latest stories, brief, watchlist, metrics
 *   GET  /api/status            — current pipeline phase and history
 *   GET  /api/settings          — current saved settings
 *   POST /api/settings          — save settings (written to data/settings.json)
 *   POST /api/pipeline/run      — trigger a one-shot pipeline run immediately
 *   GET  /api/health            — full operational diagnostic
 *   GET  /api/version           — version, build date, environment, uptime
 *   GET  /api/diagnostics/sources — per-source runtime statistics
 *
 * The API reads from files written by the engine.
 * Swapping to a database requires only replacing readLatest() / readStatus().
 */

import express    from 'express';
import cors       from 'cors';
import cookieParser from 'cookie-parser';
import os         from 'os';
import { readFile, writeFile, mkdir, access } from 'fs/promises';
import { join, dirname }   from 'path';
import { fileURLToPath }   from 'url';
import { readLatest, readStatus }  from './engine/output/StorageWriter.js';
import { runPipeline }             from './engine/runner.js';
import { getSettings }             from './engine/config/settings.js';
import { getAllStats }              from './engine/core/SourceStats.js';
import { getActiveSources }        from './engine/config/sources.config.js';
import { createAdminRouter, adminAuth } from './admin-api.js'; // adminAuth: AFIE-007/008
import { readAdminConfig, readSecrets, writeAdminConfig } from './engine/config/AdminConfigReader.js';
import { Logger }                  from './engine/core/Logger.js';

const logger = new Logger('API');

const __filename = fileURLToPath(import.meta.url);
const __dir      = dirname(__filename);

// dist/ is one level up from server/ (project root)
const DIST_DIR      = join(__dir, '..', 'dist');
const SETTINGS_PATH = join(__dir, '..', 'data', 'settings.json'); // anchored to project root
const PKG_PATH      = join(__dir, '..', 'package.json');

// Read package.json once at startup — version never changes at runtime
let _pkgCache = null;
async function getPkg() {
  if (!_pkgCache) {
    try {
      _pkgCache = JSON.parse(await readFile(PKG_PATH, 'utf-8'));
    } catch {
      _pkgCache = { name: 'afie-intelligence-platform', version: 'unknown' };
    }
  }
  return _pkgCache;
}

// Shared state refs — set by server/index.js after startup
export const serverState = {
  startedAt:        new Date().toISOString(),
  schedulerRunning: false,
  pipelineRunning:  false,
};

export function createApp({ corsOrigins = ['http://localhost:5173'] } = {}) {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  // In production the frontend is served from the same origin — no CORS needed.
  // In development Vite runs on a different port, so CORS is required.
  if (!isProd) {
    app.use(cors({ origin: corsOrigins, credentials: true }));
  }

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // ── Admin API (authenticated) ──────────────────────────────────────────────
  app.use('/api/admin', createAdminRouter());

  // ── GET /api/health ────────────────────────────────────────────────────────
  // Full operational diagnostic. Primary engineering endpoint.
  app.get('/api/health', async (req, res) => {
    try {
      const [latest, status, settings, dataWritable, adminConfig, secrets] = await Promise.all([
        readLatest().catch(() => null),
        readStatus().catch(() => null),
        getSettings().catch(() => null),
        checkDirectoryWritable('data/output'),
        readAdminConfig().catch(() => null),
        readSecrets().catch(() => null),
      ]);

      const mem     = process.memoryUsage();
      const uptime  = Math.floor(process.uptime());

      const diagnostic = {
        ok:        true,
        timestamp: new Date().toISOString(),
        uptime: {
          seconds: uptime,
          human:   formatUptime(uptime),
        },
        server: {
          startedAt:        serverState.startedAt,
          nodeVersion:      process.version,
          platform:         process.platform,
          pid:              process.pid,
        },
        engine: {
          schedulerRunning:     serverState.schedulerRunning,
          pipelineCurrentPhase: status?.phase || 'idle',
          lastSuccessfulRun:    status?.lastSuccessfulRun || null,
          lastRunDurationMs:    status?.totalDurationMs || null,
          currentRunId:         status?.runId || null,
        },
        intelligence: {
          storiesActive:         latest?.stories?.length ?? null,
          articlesLastRun:       latest?.metrics?.articlesCollected ?? null,
          pass2Succeeded:        (latest?.metrics?.newStories ?? 0) + (latest?.metrics?.updatedStories ?? 0),
          pass2Failed:           latest?.metrics?.pass2Failed ?? null,
          enqueuedFKOs:          latest?.metrics?.enqueuedFKOs ?? 0,
          lostFKOs:              latest?.metrics?.lostFKOs    ?? 0,  // B2-008-C4: FKOs that failed to persist in queue
          pendingFKOs:           latest?.metrics?.pendingFKOs ?? 0,
          briefSource:           latest?.metrics?.briefSource ?? (latest?.brief ? 'unknown' : 'none'),
          briefGeneratedAt:      latest?.metrics?.briefGeneratedAt ?? null,
          briefGenerated:        (latest?.metrics?.briefSource ?? '') === 'ai-generated',
          aiPaused:              latest?.metrics?.aiPaused ?? false,
          generatedAt:           latest?.generatedAt || null,
        },
        configuration: {
          settingsLoaded:       !!settings,
          primaryAIProvider:    adminConfig?.providers?.active || settings?.primaryAIProvider || 'unknown',
          enrichmentEnabled:    settings?.enrichmentEnabled ?? true,
          collectionIntervalMin: settings?.collectionIntervalMinutes || 15,
          watchlistSize:        settings?.watchlist?.length ?? 0,
          activeSourceCount:    getActiveSources(settings?.newsSources || {}).length,
        },
        storage: {
          dataDirectoryWritable: dataWritable,
          outputDirectory:       'data/output',
        },
        memory: {
          heapUsedMB:  Math.round(mem.heapUsed  / 1_048_576),
          heapTotalMB: Math.round(mem.heapTotal  / 1_048_576),
          rssMB:       Math.round(mem.rss        / 1_048_576),
        },
        environment: (() => {
          // Check the active provider's key in the encrypted secrets store,
          // falling back to env vars for legacy local-dev setups.
          const activeId = adminConfig?.providers?.active || 'unknown';
          const activeKeySet = !!(
            secrets?.[`${activeId}_api_key`] ||
            process.env.GEMINI_API_KEY        ||
            process.env.ANTHROPIC_API_KEY     ||
            process.env.OPENAI_API_KEY
          );
          return {
            activeProvider:       activeId,
            activeProviderKeySet: activeKeySet,
            newsApiKeySet:        !!(secrets?.newsapi_key || process.env.NEWSAPI_KEY),
            logLevel:             process.env.AFIE_LOG_LEVEL || 'info',
          };
        })(),
      };

      // If any critical checks fail, set ok: false
      const hasProviderKey = diagnostic.environment.activeProviderKeySet;
      if (!dataWritable || !hasProviderKey) {
        diagnostic.ok = false;
        diagnostic.warnings = [];
        if (!dataWritable)   diagnostic.warnings.push('data/output directory is not writable');
        if (!hasProviderKey) diagnostic.warnings.push(`No API key set for active provider: ${diagnostic.configuration.primaryAIProvider}`);
      }

      res.json(diagnostic);
    } catch (err) {
      logger.error('GET /api/health error:', err.message);
      res.status(500).json({ ok: false, error: err.message, timestamp: new Date().toISOString() });
    }
  });

  // ── GET /api/version ──────────────────────────────────────────────────────
  // Lightweight deployment verification endpoint.
  // Version and name are read from package.json at startup (cached).
  // buildDate is set by the BUILD_DATE environment variable during CI/CD;
  // falls back to the server start date if not set.
  app.get('/api/version', async (req, res) => {
    try {
      const pkg = await getPkg();
      res.json({
        name:             'AFIE',
        version:          pkg.version || 'unknown',
        buildDate:        process.env.BUILD_DATE || serverState.startedAt.slice(0, 10),
        environment:      process.env.NODE_ENV || 'development',
        nodeVersion:      process.version,
        schedulerRunning: serverState.schedulerRunning,
        uptimeSeconds:    Math.floor(process.uptime()),
      });
    } catch (err) {
      logger.error('GET /api/version error:', err.message);
      res.status(500).json({ error: 'Failed to read version info', detail: err.message });
    }
  });

  // ── GET /api/diagnostics/system ────────────────────────────────────────────
  // Live system health check — same as startup diagnostics but on demand.
  // AUTH: exposes provider state, disk health, source reachability, and
  // encryption status. Must not be reachable without authentication.
  app.get('/api/diagnostics/system', adminAuth, async (req, res) => {
    try {
      const { runDiagnostics } = await import('./engine/Diagnostics.js');
      // Skip network check by default — it takes ~5s per host
      const skipNetwork = req.query.network !== '1';
      const results = await runDiagnostics({ networkCheck: !skipNetwork });
      res.json({
        ok:       results.errors === 0,
        errors:   results.errors,
        warnings: results.warnings,
        message:  results.errors   > 0 ? 'BLOCKED — see server logs for detail' :
                  results.warnings > 0 ? 'DEGRADED — see server logs for detail' :
                                         'ALL SYSTEMS GO',
        hint: 'Full detail is in the server/Render logs under ╔══ AFIE SYSTEM DIAGNOSTICS ══',
        tip:  'Add ?network=1 to also check network reachability (adds ~5s)',
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── GET /api/diagnostics/sources ──────────────────────────────────────────
  // Per-source runtime statistics for the Pipeline Monitor.
  app.get('/api/diagnostics/sources', async (req, res) => {
    try {
      const settings       = await getSettings().catch(() => ({}));
      const activeSources  = getActiveSources(settings.newsSources || {});
      const runtimeStats   = getAllStats();
      const statsBySourceId = Object.fromEntries(runtimeStats.map(s => [s.sourceId, s]));

      // Merge source config with runtime stats
      const sourceReport = activeSources.map(source => ({
        id:              source.id,
        name:            source.name,
        type:            source.type,
        reliabilityTier: source.reliabilityTier,
        enabled:         true,
        // Runtime stats (null if source hasn't been fetched this session)
        ...statsBySourceId[source.id],
        sourceId:        source.id,
      }));

      res.json({
        generatedAt: new Date().toISOString(),
        sources:     sourceReport,
        summary: {
          total:   sourceReport.length,
          healthy: sourceReport.filter(s => s.reachable === true).length,
          failing: sourceReport.filter(s => s.reachable === false).length,
          pending: sourceReport.filter(s => s.reachable === null).length,
        },
      });
    } catch (err) {
      logger.error('GET /api/diagnostics/sources error:', err.message);
      res.status(500).json({ error: 'Failed to read source diagnostics', detail: err.message });
    }
  });

  // ── GET /api/intelligence ──────────────────────────────────────────────────
  app.get('/api/intelligence', async (req, res) => {
    try {
      const data = await readLatest();
      if (!data) {
        return res.json({
          firstRun:    true,
          stories:     [],
          brief:       null,
          watchlist:   [],
          metrics:     null,
          generatedAt: null,
        });
      }
      res.json(data);
    } catch (err) {
      logger.error('GET /api/intelligence error:', err.message);
      res.status(500).json({ error: 'Failed to read intelligence output', detail: err.message });
    }
  });

  // ── GET /api/status ────────────────────────────────────────────────────────
  app.get('/api/status', async (req, res) => {
    try {
      const status = await readStatus();
      res.json(status || { phase: 'idle', message: 'No pipeline run yet.' });
    } catch (err) {
      logger.error('GET /api/status error:', err.message);
      res.status(500).json({ error: 'Failed to read status' });
    }
  });

  // ── GET /api/settings ─────────────────────────────────────────────────────
  // AUTH: settings contain the watchlist (which symbols are monitored),
  // collection intervals, confidence thresholds, and feature flags.
  // Exposing this unauthenticated leaks operational intelligence.
  app.get('/api/settings', adminAuth, async (req, res) => {
    try {
      const raw      = await readFile(SETTINGS_PATH, 'utf-8').catch(() => '{}');
      const settings = JSON.parse(raw);
      res.json(settings);
    } catch {
      logger.warn('GET /api/settings: no settings file yet, returning {}');
      res.json({});
    }
  });

  // ── POST /api/settings ────────────────────────────────────────────────────
  // AFIE-007: requires admin authentication — settings mutation is privileged
  app.post('/api/settings', adminAuth, async (req, res) => {
    try {
      const settings = req.body;
      if (!settings || typeof settings !== 'object') {
        return res.status(400).json({ error: 'Settings must be a JSON object' });
      }
      await mkdir(join(__dir, '..', 'data'), { recursive: true });
      await writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8');
      logger.info('Settings saved');

      // Sync AI provider selection to admin-config.json so the engine picks it up.
      // The engine reads providers.active from admin-config, not from settings.json.
      // We sync regardless of whether the provider is in the registry — the router
      // will log a clear error if the provider is misconfigured, which is more useful
      // than silently ignoring the change here.
      if (settings.primaryAIProvider) {
        try {
          const adminConfig = await readAdminConfig();
          const prev = adminConfig.providers?.active;
          if (prev !== settings.primaryAIProvider) {
            if (!adminConfig.providers) adminConfig.providers = {};
            adminConfig.providers.active = settings.primaryAIProvider;
            await writeAdminConfig(adminConfig, `Active provider changed to ${settings.primaryAIProvider} via Settings UI`);
            logger.info(`Active AI provider synced to admin-config: ${prev} → ${settings.primaryAIProvider}`);
          }
        } catch (syncErr) {
          logger.warn('Failed to sync provider to admin-config:', syncErr.message);
        }
      }

      res.json({ ok: true, savedAt: new Date().toISOString() });
    } catch (err) {
      logger.error('POST /api/settings error:', err.message);
      res.status(500).json({ error: 'Failed to save settings', detail: err.message });
    }
  });

  // ── POST /api/pipeline/run ────────────────────────────────────────────────
  // AFIE-008: requires admin authentication — triggering a run consumes quota
  app.post('/api/pipeline/run', adminAuth, async (req, res) => {
    const { dryRun = false } = req.body || {};
    logger.info(`Manual pipeline run triggered (dryRun: ${dryRun})`);

    runPipeline({ dryRun }).catch(err =>
      logger.error('Manual pipeline run error:', err.message)
    );

    res.status(202).json({
      accepted:  true,
      message:   `Pipeline run started${dryRun ? ' (dry run)' : ''}`,
      timestamp: new Date().toISOString(),
    });
  });

  // ── Static frontend (production) ──────────────────────────────────────────
  // Serves the Vite-built React app from dist/.
  // Must come AFTER all /api routes so API routes are never shadowed.
  // The catch-all returns index.html so client-side routing works correctly.
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(join(DIST_DIR, 'index.html'));
    });
  } else {
    // Development: 404 for unknown API routes (Vite handles the frontend)
    app.use((req, res) => {
      res.status(404).json({ error: `No route: ${req.method} ${req.path}` });
    });
  }

  // ── Error handler ─────────────────────────────────────────────────────────
  app.use((err, req, res, _next) => {
    logger.error('Unhandled API error:', err.message);
    res.status(500).json({ error: 'Internal server error', detail: err.message });
  });

  return app;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

async function checkDirectoryWritable(dir) {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir);
    return true;
  } catch {
    return false;
  }
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
