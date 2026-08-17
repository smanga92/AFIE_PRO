/**
 * AFIE ProviderErrorClassifier
 *
 * Pure classification component. No I/O. No side effects.
 * Converts raw provider errors into a structured ProviderError record
 * that the rest of the pipeline can act on without knowing which
 * provider produced the error.
 *
 * All callers receive the same ProviderError shape regardless of whether
 * the underlying provider is Groq, Anthropic, OpenAI, Gemini, or a
 * local model. Provider-specific quirks are absorbed here.
 *
 * @typedef {Object} ProviderError
 * @property {string}      errorClass     - Classification (see table below)
 * @property {boolean}     retryable      - Can this specific call be retried?
 * @property {boolean}     providerPaused - Should ALL further AI calls stop?
 * @property {number|null} retryAfterMs   - How long to wait before retry (null = don't retry)
 * @property {string|null} quotaType      - 'TPD' | 'TPM' | 'RPM' | null
 * @property {number|null} quotaLimit     - Provider-reported limit
 * @property {number|null} quotaUsed      - Provider-reported usage
 * @property {string}      rawMessage     - Original error text for logging
 *
 * Error classes:
 *   auth_failed          — 401/403; pauses provider; requires operator action
 *   bad_request          — 400/404; permanent; not retried
 *   rate_limit_tpm       — 429 tokens-per-minute; short retry; does not pause
 *   rate_limit_rpm       — 429 requests-per-minute; short retry; does not pause
 *   quota_exhausted_tpd  — 429 tokens-per-day; long wait; pauses provider
 *   quota_exhausted_monthly — 429 monthly quota; very long wait; pauses provider
 *   server_error         — 500/502/503; retryable; does not pause
 *   timeout              — network abort/timeout; retryable; does not pause
 *   json_parse           — invalid AI response; not retried
 *   unknown              — unclassified; not retried
 */

import { parseRetryAfterMs } from '../utils/rateLimitUtils.js';

const FALLBACK_RETRY_MS = 30_000;

/**
 * Classifies a provider error into a structured ProviderError.
 *
 * @param {Error & { httpStatus?: number, errorBody?: Object }} err
 * @returns {ProviderError}
 */
export function classifyError(err) {
  const status  = err.httpStatus      ?? 0;
  const message = err.message         ?? '';
  const msg     = message.toLowerCase();

  // AFIE-009: if the adapter preserved the raw Retry-After header, embed it into
  // the message string so parseRetryAfterMs can find the numeric form (e.g. "30")
  // before falling back to parsing the body text (e.g. "try again in 18.69s").
  // We inject "Retry-After: <value>" which parseRetryAfterMs already handles.
  const effectiveMessage =
    err.retryAfterHeader != null
      ? `Retry-After: ${err.retryAfterHeader} ${message}`
      : message;

  // ── Authentication failures ────────────────────────────────────────────────
  if (status === 401 || status === 403 ||
      msg.includes('invalid api key') ||
      msg.includes('authentication') ||
      msg.includes('unauthorized') ||
      msg.includes('auth_error') ||
      msg.includes('invalid_api_key')) {
    return make('auth_failed', false, true, null, null, null, null, message);
  }

  // ── Bad requests (permanent, no retry) ────────────────────────────────────
  if (status === 400 || status === 404) {
    return make('bad_request', false, false, null, null, null, null, message);
  }

  // ── Rate limits and quota exhaustion (HTTP 429) ────────────────────────────
  if (status === 429 || msg.includes('rate limit') || msg.includes('rate_limit') || msg.includes('quota')) {

    // Tokens per day / daily quota — long pause required
    if (msg.includes('tokens per day') || msg.includes('per day (tpd)') ||
        msg.includes('daily') || msg.includes('day (tpd)')) {
      const retryMs = parseRetryAfterMs(effectiveMessage, FALLBACK_RETRY_MS);
      const { limit, used } = parseQuotaNumbers(message);
      return make('quota_exhausted_tpd', false, true, retryMs, 'TPD', limit, used, message);
    }

    // Monthly quota
    if (msg.includes('tokens per month') || msg.includes('monthly') || msg.includes('month')) {
      const retryMs = parseRetryAfterMs(effectiveMessage, FALLBACK_RETRY_MS);
      const { limit, used } = parseQuotaNumbers(message);
      return make('quota_exhausted_monthly', false, true, retryMs, 'Monthly', limit, used, message);
    }

    // Requests per minute
    if (msg.includes('requests per minute') || msg.includes('per minute (rpm)') || msg.includes('rpm')) {
      const retryMs = parseRetryAfterMs(effectiveMessage, FALLBACK_RETRY_MS);
      return make('rate_limit_rpm', true, false, retryMs, 'RPM', null, null, message);
    }

    // Tokens per minute (default 429 treatment)
    const retryMs = parseRetryAfterMs(effectiveMessage, FALLBACK_RETRY_MS);
    const { limit, used } = parseQuotaNumbers(message);
    return make('rate_limit_tpm', true, false, retryMs, 'TPM', limit, used, message);
  }

  // ── Server errors (retryable) ──────────────────────────────────────────────
  if (status === 500 || status === 502 || status === 503 ||
      msg.includes('internal server error') ||
      msg.includes('bad gateway') ||
      msg.includes('service unavailable')) {
    return make('server_error', true, false, 30_000, null, null, null, message);
  }

  // ── Timeout / network abort ────────────────────────────────────────────────
  if (msg.includes('aborted') || msg.includes('timeout') ||
      msg.includes('network') || msg.includes('econnrefused') ||
      msg.includes('enotfound') || msg.includes('socket')) {
    return make('timeout', true, false, 10_000, null, null, null, message);
  }

  // ── JSON parse failure (AI returned invalid JSON after a valid HTTP 200) ───
  if (msg.includes('invalid json') || msg.includes('json parse') ||
      msg.includes('unexpected token') || msg.includes('ai returned invalid')) {
    return make('json_parse', false, false, null, null, null, null, message);
  }

  // ── Unknown ────────────────────────────────────────────────────────────────
  return make('unknown', false, false, null, null, null, null, message);
}

/**
 * Convenience: classifies an error and attaches the result as err.providerError.
 * Returns the ProviderError for callers that need it immediately.
 *
 * @param {Error} err
 * @returns {ProviderError}
 */
export function classifyAndAttach(err) {
  const pe = classifyError(err);
  err.providerError = pe;
  return pe;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

function make(errorClass, retryable, providerPaused, retryAfterMs,
              quotaType, quotaLimit, quotaUsed, rawMessage) {
  return { errorClass, retryable, providerPaused, retryAfterMs,
           quotaType, quotaLimit, quotaUsed, rawMessage };
}

/**
 * Extracts "Limit N, Used M" or "Limit N, Used M, Requested P" numbers
 * from a Groq-style error message.
 *
 * @param {string} message
 * @returns {{ limit: number|null, used: number|null }}
 */
export function parseQuotaNumbers(message) {
  const limitMatch = message.match(/Limit\s+(\d+)/i);
  const usedMatch  = message.match(/Used\s+(\d+)/i);
  return {
    limit: limitMatch ? parseInt(limitMatch[1], 10) : null,
    used:  usedMatch  ? parseInt(usedMatch[1],  10) : null,
  };
}
