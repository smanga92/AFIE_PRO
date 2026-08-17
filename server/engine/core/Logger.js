/**
 * AFIE Logger
 *
 * Structured logger with module namespacing and level filtering.
 * Level is controlled by AFIE_LOG_LEVEL environment variable.
 *
 * Levels: debug < info < warn < error
 */

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const ENV_LEVEL = (process.env.AFIE_LOG_LEVEL || 'info').toLowerCase();
const ACTIVE_LEVEL = LEVELS[ENV_LEVEL] ?? LEVELS.info;

export class Logger {
  constructor(module) {
    this.module = module;
  }

  _log(level, levelNum, ...args) {
    if (levelNum < ACTIVE_LEVEL) return;
    const ts = new Date().toISOString();
    const prefix = `[${ts}] [${level.toUpperCase().padEnd(5)}] [${this.module}]`;
    if (level === 'error') {
      console.error(prefix, ...args);
    } else if (level === 'warn') {
      console.warn(prefix, ...args);
    } else {
      console.log(prefix, ...args);
    }
  }

  debug(...args) { this._log('debug', LEVELS.debug, ...args); }
  info(...args)  { this._log('info',  LEVELS.info,  ...args); }
  warn(...args)  { this._log('warn',  LEVELS.warn,  ...args); }
  error(...args) { this._log('error', LEVELS.error, ...args); }
}
