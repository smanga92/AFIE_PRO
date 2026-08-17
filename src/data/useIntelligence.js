/**
 * AFIE useIntelligence Hook
 *
 * Single data provider for the entire React application.
 * Replaces all MOCK_* imports in App.jsx.
 *
 * Behaviour:
 *   - Polls /api/intelligence every N seconds (from settings, default 60s)
 *   - Falls back to /api/status for pipeline state
 *   - Returns loading/error/data states cleanly
 *   - App.jsx does not know or care where data comes from
 *   - Falls back gracefully to empty state if API not reachable
 *
 * The API URL is read from:
 *   VITE_API_URL env var  (production, e.g. https://your-server.com)
 *   http://localhost:3001  (local development default)
 *
 * Poll interval is read from the intelligence response itself
 * (the engine writes its configured interval into the output),
 * defaulting to 60 seconds if not available.
 */

import { useState, useEffect, useRef, useCallback } from 'react';

const API_BASE     = import.meta.env.VITE_API_URL ?? '';
const DEFAULT_POLL = 60_000;   // 1 minute fallback
const MIN_POLL     = 15_000;   // never faster than 15s regardless of settings

/**
 * @returns {{
 *   stories:     Object[],
 *   brief:       Object|null,
 *   pipeline:    Object|null,
 *   watchlist:   string[],
 *   loading:     boolean,
 *   error:       string|null,
 *   firstRun:    boolean,
 *   lastFetched: string|null,
 *   refresh:     () => void,
 * }}
 */
export function useIntelligence() {
  const [state, setState] = useState({
    stories:     [],
    brief:       null,
    pipeline:    { phase: 'idle', lastRunAt: null },   // never null — prevents crash on first render
    watchlist:   [],
    loading:     true,
    error:       null,
    firstRun:    false,
    lastFetched: null,
  });

  const pollTimer = useRef(null);
  const isMounted = useRef(true);

  const fetchIntelligence = useCallback(async () => {
    try {
      // Fetch intelligence + status in parallel
      const [intelRes, statusRes] = await Promise.allSettled([
        fetch(`${API_BASE}/api/intelligence`, { signal: AbortSignal.timeout(15_000) }),
        fetch(`${API_BASE}/api/status`,       { signal: AbortSignal.timeout(15_000) }),
      ]);

      if (!isMounted.current) return;

      // Parse pipeline status
      let pipeline = null;
      if (statusRes.status === 'fulfilled' && statusRes.value.ok) {
        pipeline = await statusRes.value.json().catch(() => null);
      }

      // Parse intelligence output
      if (intelRes.status !== 'fulfilled' || !intelRes.value.ok) {
        const detail = intelRes.reason?.message || `HTTP ${intelRes.value?.status}`;
        throw new Error(`API unreachable: ${detail}`);
      }

      const data = await intelRes.value.json();

      if (!isMounted.current) return;

      if (data.firstRun) {
        setState(prev => ({
          ...prev,
          loading:  false,
          firstRun: true,
          pipeline: pipeline || { phase: 'idle' },
          error:    null,
        }));
        return;
      }

      // Derive poll interval from engine metrics if available
      // (engine writes collectionIntervalMinutes into output metrics in future)
      const nextPoll = Math.max(MIN_POLL, DEFAULT_POLL);

      setState({
        stories:     data.stories     || [],
        brief:       data.brief       || null,
        watchlist:   data.watchlist   || [],
        pipeline:    pipeline || buildPipelineFromMetrics(data.metrics),
        loading:     false,
        error:       null,
        firstRun:    false,
        lastFetched: new Date().toISOString(),
        _nextPoll:   nextPoll,
      });

    } catch (err) {
      if (!isMounted.current) return;

      setState(prev => ({
        ...prev,
        loading:  false,
        error:    err.message,
        pipeline: prev.pipeline || { phase: 'error', error: err.message },
      }));
    }
  }, []);

  // Polling loop
  useEffect(() => {
    isMounted.current = true;

    fetchIntelligence();

    function schedulePoll() {
      pollTimer.current = setTimeout(async () => {
        await fetchIntelligence();
        if (isMounted.current) schedulePoll();
      }, DEFAULT_POLL);
    }

    schedulePoll();

    return () => {
      isMounted.current = false;
      clearTimeout(pollTimer.current);
    };
  }, [fetchIntelligence]);

  // Manual refresh — called by App if needed
  const refresh = useCallback(() => {
    clearTimeout(pollTimer.current);
    fetchIntelligence();
  }, [fetchIntelligence]);

  return { ...state, refresh };
}

// ─── Utility ──────────────────────────────────────────────────────────────────

/**
 * Constructs a pipeline status object from engine metrics
 * when /api/status is not available.
 */
function buildPipelineFromMetrics(metrics) {
  if (!metrics) return { phase: 'completed' };
  return {
    phase:            'completed',
    lastSuccessfulRun: metrics.lastSuccessfulRun || null,
    lastRunAt:         metrics.lastSuccessfulRun || null,
    articlesCollected: metrics.articlesCollected || 0,
    storiesGenerated:  metrics.totalActiveStories || 0,
    totalDurationMs:   metrics.totalDurationMs || 0,
  };
}
