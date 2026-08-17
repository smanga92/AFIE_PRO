/**
 * AFIE Rate-Limit Utilities
 *
 * Provider-agnostic helpers for detecting and handling API rate-limit responses.
 *
 * Currently handles the formats produced by:
 *   - Groq:      "Please try again in 18.69s." / "48m29.952s." / "1h2m21s."
 *   - Anthropic: "rate_limit_error ... Retry-After: 30" (adapter normalises)
 *   - OpenAI:    "Rate limit reached ... try again in 20s"
 *
 * Callers should pass router.config.interCallDelayMs as the defaultMs so the
 * fallback wait time is provider-configured rather than hardcoded here.
 */

/**
 * Returns true if an error message represents a retryable rate-limit response.
 * Does NOT match authentication errors (401), bad-request errors (400),
 * or server errors (5xx).
 *
 * @param {string} errMessage
 * @returns {boolean}
 */
export function isRateLimitError(errMessage) {
  if (!errMessage) return false;
  const msg = errMessage.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('rate_limit') ||
    msg.includes('quota')
  );
}

/**
 * Extracts the provider-supplied retry interval from an error message.
 *
 * Handles all Groq / OpenAI retry-after formats:
 *   "Please try again in 18.69s."       → 20,690ms (+ 2s buffer)
 *   "Please try again in 48m29.952s."   → 2,911,952ms (+ 2s buffer)
 *   "Please try again in 1h2m21s."      → 3,743,000ms (+ 2s buffer)
 *   "Please try again in 2m."           → 122,000ms (+ 2s buffer)
 *   "Retry-After: 30"                   → 32,000ms (+ 2s buffer)
 *
 * Falls back to defaultMs if no interval is found.
 * Always adds a 2-second safety buffer to provider-supplied values.
 *
 * @param {string} errMessage        - Error message from the provider
 * @param {number} [defaultMs=30000] - Fallback. Pass router.config.interCallDelayMs.
 * @returns {number} Milliseconds to wait before retrying
 */
export function parseRetryAfterMs(errMessage, defaultMs = 30000) {
  if (!errMessage) return defaultMs;

  // AFIE-009: Check Retry-After header value FIRST.
  // When the adapter preserves the HTTP Retry-After header, it is prefixed into
  // errMessage as "Retry-After: N <original message>".  The header is authoritative
  // and must take precedence over any duration embedded in the body text.
  const headerMatch = errMessage.match(/Retry-After:\s*(\d+)/i);
  if (headerMatch) return parseInt(headerMatch[1], 10) * 1000 + 2000;

  // Match: "try again in [Nh][Nm][N.Ns]" — all groups optional
  // Handles: "18.69s", "48m29.952s", "1h2m21s", "2m", "1h"
  const tryMatch = errMessage.match(
    /try again in\s+(?:(\d+)h\s*)?(?:(\d+)m\s*)?([\d.]+s)?/i
  );
  if (tryMatch && (tryMatch[1] || tryMatch[2] || tryMatch[3])) {
    const hours   = parseInt(tryMatch[1] || '0', 10);
    const minutes = parseInt(tryMatch[2] || '0', 10);
    const seconds = parseFloat((tryMatch[3] || '0s').replace('s', ''));
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) return Math.ceil(totalMs) + 2000; // +2s buffer
  }

  return defaultMs;
}
