/**
 * AFIE ProviderStats
 *
 * Maintains lightweight runtime statistics for each AI provider.
 * Same pattern as SourceStats — in-memory, resets on restart.
 *
 * Used by:
 *   - IntelligenceRouter: records outcomes after each AI call
 *   - /api/admin/health: feeds the Integration Health tab
 *   - /api/admin/diagnostics: included in system diagnostics report
 */

const _stats = new Map();

export function recordProviderSuccess(providerId, durationMs, model) {
  const existing     = _stats.get(providerId) || defaultStats(providerId);
  const totalCalls   = existing.successfulCalls + 1;
  const prevAvg      = existing.avgLatencyMs || 0;

  _stats.set(providerId, {
    ...existing,
    lastSuccessAt:  new Date().toISOString(),
    lastError:      null,
    lastErrorAt:    existing.lastErrorAt,
    successfulCalls: totalCalls,
    failedCalls:    existing.failedCalls,
    lastModel:      model || existing.lastModel,
    avgLatencyMs:   Math.round((prevAvg * (totalCalls - 1) + durationMs) / totalCalls),
    lastLatencyMs:  durationMs,
    reachable:      true,
  });
}

export function recordProviderFailure(providerId, errorMessage, durationMs) {
  const existing = _stats.get(providerId) || defaultStats(providerId);

  _stats.set(providerId, {
    ...existing,
    lastErrorAt:    new Date().toISOString(),
    lastError:      errorMessage,
    failedCalls:    existing.failedCalls + 1,
    lastLatencyMs:  durationMs,
    reachable:      false,
  });
}

export function getProviderStats(providerId) {
  return _stats.get(providerId) || defaultStats(providerId);
}

export function getAllProviderStats() {
  return [..._stats.values()];
}

function defaultStats(providerId) {
  return {
    providerId,
    lastSuccessAt:   null,
    lastErrorAt:     null,
    lastError:       null,
    successfulCalls: 0,
    failedCalls:     0,
    lastModel:       null,
    avgLatencyMs:    0,
    lastLatencyMs:   0,
    reachable:       null,
  };
}
