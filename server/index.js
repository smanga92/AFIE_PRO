/**
 * AFIE Server Entry Point
 *
 * Starts:
 *   1. Express API server (port 3001 by default)
 *   2. Pipeline scheduler (reads interval from settings)
 *
 * CLI flags:
 *   --once     Run pipeline once then keep API running (no scheduler loop)
 *   --dry      Skip AI calls (collection still runs)
 *   --api-only Start API server only, no pipeline
 *
 * Environment variables:
 *   PORT              API server port (default: 3001)
 *   ANTHROPIC_API_KEY Required for AI calls
 *   NEWSAPI_KEY       Optional, enables NewsAPI sources
 *   AFIE_LOG_LEVEL    debug|info|warn|error (default: info)
 *
 * Usage:
 *   node server/index.js                  # start full server + scheduler
 *   node server/index.js --once           # run once, then serve
 *   node server/index.js --once --dry     # dry run once, then serve
 *   node server/index.js --api-only       # API only, no pipeline
 */

import 'dotenv/config';
import { createApp, serverState }          from './api.js';
import { startScheduler, stopScheduler }   from './engine/scheduler.js';
import { runPipeline }                     from './engine/runner.js';
import { Logger }                          from './engine/core/Logger.js';
import { runDiagnostics }                  from './engine/Diagnostics.js';

const logger = new Logger('Server');

const PORT     = parseInt(process.env.PORT || '3001', 10);
const args     = process.argv.slice(2);
const ONCE     = args.includes('--once');
const DRY      = args.includes('--dry');
const API_ONLY = args.includes('--api-only');

async function main() {
  logger.info('════════════════════════════════════════');
  logger.info('  AFIE Intelligence Platform — Server   ');
  logger.info('════════════════════════════════════════');

  // ── Full system diagnostic — runs on every startup ─────────────────────────
  // Prints a structured health check covering: filesystem, config, API keys,
  // module load, network reachability, and RSS parsers.
  // In Render logs, look for the ╔══ AFIE SYSTEM DIAGNOSTICS ══ block.
  const diagResults = await runDiagnostics({ networkCheck: !API_ONLY });
  if (diagResults.errors > 0 && !API_ONLY) {
    logger.warn('⚠  Diagnostics found errors above — pipeline may fail until resolved.');
  }

  // Start API server
  const app = createApp({
    corsOrigins: [
      'http://localhost:5173',
      'http://localhost:4173',
      ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : []),
    ],
  });

  await new Promise((resolve, reject) => {
    const server = app.listen(PORT, () => {
      logger.info(`API server listening on http://localhost:${PORT}`);
      resolve(server);
    });
    server.on('error', reject);
  });

  // Pipeline / scheduler
  if (API_ONLY) {
    logger.info('--api-only: Pipeline scheduler not started. Serving existing output only.');
    return;
  }

  if (ONCE) {
    logger.info(`--once${DRY ? ' --dry' : ''}: Running pipeline once...`);
    await runPipeline({ dryRun: DRY, once: true });
    logger.info('One-shot run complete. API server remains running.');
    return;
  }

  // Normal mode: start scheduler (runs immediately + on interval)
  await startScheduler({ runImmediately: true, dryRun: DRY });
  serverState.schedulerRunning = true;
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────

process.on('SIGTERM', () => {
  logger.info('SIGTERM received — shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received — shutting down');
  process.exit(0);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection:', reason);
});

main().catch(err => {
  logger.error('Fatal startup error:', err);
  process.exit(1);
});
