/**
 * AFIE Scheduler
 *
 * Runs the pipeline on the configured interval.
 * Reads the interval from settings on every tick so that
 * a settings change takes effect on the next scheduled run.
 *
 * Design: setInterval with dynamic re-read rather than a fixed timer.
 * This avoids needing to restart the server to change the interval.
 */

import { runPipeline }  from './runner.js';
import { getIntervalMs } from './config/settings.js';
import { Logger }        from './core/Logger.js';

const logger = new Logger('Scheduler');

let schedulerTimer   = null;
let isSchedulerActive = false;

/**
 * Starts the scheduler.
 * Runs the pipeline immediately, then on every configured interval.
 *
 * @param {Object} options
 * @param {boolean} [options.runImmediately=true] - Run on startup
 * @param {boolean} [options.dryRun=false]
 */
export async function startScheduler({ runImmediately = true, dryRun = false } = {}) {
  if (isSchedulerActive) {
    logger.warn('Scheduler already active');
    return;
  }

  isSchedulerActive = true;
  logger.info('Scheduler started');

  if (runImmediately) {
    logger.info('Running pipeline immediately on startup...');
    await runPipeline({ dryRun }).catch(err =>
      logger.error('Startup pipeline run failed:', err.message)
    );
  }

  scheduleNext(dryRun);
}

function scheduleNext(dryRun) {
  if (!isSchedulerActive) return;

  // Read interval fresh each tick
  getIntervalMs().then(intervalMs => {
    const minutes = Math.round(intervalMs / 60_000);
    logger.info(`Next pipeline run in ${minutes} minute${minutes !== 1 ? 's' : ''}`);

    schedulerTimer = setTimeout(async () => {
      await runPipeline({ dryRun }).catch(err =>
        logger.error('Scheduled pipeline run failed:', err.message)
      );
      scheduleNext(dryRun);
    }, intervalMs);

  }).catch(err => {
    logger.error('Could not read interval from settings:', err.message);
    // Fall back to 15-minute default
    schedulerTimer = setTimeout(async () => {
      await runPipeline({ dryRun }).catch(() => {});
      scheduleNext(dryRun);
    }, 15 * 60_000);
  });
}

/**
 * Stops the scheduler gracefully.
 */
export function stopScheduler() {
  isSchedulerActive = false;
  if (schedulerTimer) {
    clearTimeout(schedulerTimer);
    schedulerTimer = null;
  }
  logger.info('Scheduler stopped');
}
