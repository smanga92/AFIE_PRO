/**
 * AFIE Pipeline Monitor
 *
 * Engineering and operational screen.
 * NOT a trading screen — for operator use only.
 *
 * Displays:
 *   - Pipeline current phase and last run summary
 *   - Per-source health: enabled, reachable, last fetch, articles, errors
 *   - System health: AI provider, enrichment, settings, storage
 *   - Memory usage
 *
 * Data sources:
 *   GET /api/health                — full operational diagnostic
 *   GET /api/diagnostics/sources  — per-source runtime statistics
 *
 * Auto-refreshes every 15 seconds.
 * Manual refresh button available.
 */

import { useState, useEffect, useCallback } from 'react';

const API_BASE   = import.meta.env.VITE_API_URL ?? '';
const POLL_MS    = 15_000;

const PHASE_LABELS = {
  idle:              'Idle',
  collecting:        'Collecting Articles',
  analysing:         'Reasoning (Pass 2)',
  enriching:         'Enriching Evidence (V2B)',
  generating_brief:  'Generating Brief (V2A)',
  completed:         'Completed',
  error:             'Error',
};

const PHASE_COLOR = {
  idle:              'var(--pm-muted)',
  collecting:        'var(--pm-cyan)',
  analysing:         'var(--pm-cyan)',
  enriching:         'var(--pm-cyan)',
  generating_brief:  'var(--pm-cyan)',
  completed:         'var(--pm-green)',
  error:             'var(--pm-red)',
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

function useDiagnostics() {
  const [health,  setHealth]  = useState(null);
  const [sources, setSources] = useState(null);
  const [version, setVersion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [lastFetched, setLastFetched] = useState(null);

  const fetch_ = useCallback(async () => {
    try {
      const [hRes, sRes, vRes] = await Promise.all([
        fetch(`${API_BASE}/api/health`,               { signal: AbortSignal.timeout(10_000) }),
        fetch(`${API_BASE}/api/diagnostics/sources`,  { signal: AbortSignal.timeout(10_000) }),
        fetch(`${API_BASE}/api/version`,              { signal: AbortSignal.timeout(10_000) }),
      ]);

      const [h, s, v] = await Promise.all([hRes.json(), sRes.json(), vRes.json()]);
      setHealth(h);
      setSources(s);
      setVersion(v);
      setError(null);
      setLastFetched(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch_();
    const t = setInterval(fetch_, POLL_MS);
    return () => clearInterval(t);
  }, [fetch_]);

  return { health, sources, version, loading, error, lastFetched, refresh: fetch_ };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Card({ title, children }) {
  return (
    <div className="pm-card">
      <div className="pm-card-title">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, value, valueColor }) {
  return (
    <div className="pm-row">
      <span className="pm-row-label">{label}</span>
      <span className="pm-row-value" style={valueColor ? { color: valueColor } : {}}>{value ?? '—'}</span>
    </div>
  );
}

function StatusDot({ ok }) {
  const color = ok === true  ? 'var(--pm-green)'
              : ok === false ? 'var(--pm-red)'
              : 'var(--pm-muted)';
  return <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: color, marginRight: 6, flexShrink: 0 }} />;
}

function PipelinePhaseCard({ health }) {
  const e     = health?.engine   || {};
  const intel = health?.intelligence || {};
  const phase = e.pipelineCurrentPhase || 'idle';

  return (
    <Card title="Pipeline Status">
      <div className="pm-phase-row">
        <div className="pm-phase-indicator" style={{ background: PHASE_COLOR[phase] || 'var(--pm-muted)' }} />
        <span className="pm-phase-label" style={{ color: PHASE_COLOR[phase] || 'var(--pm-muted)' }}>
          {PHASE_LABELS[phase] || phase}
        </span>
      </div>
      <Row label="Last Successful Run" value={e.lastSuccessfulRun ? fmtTime(e.lastSuccessfulRun) : 'Never'} />
      <Row label="Last Run Duration"   value={e.lastRunDurationMs ? `${(e.lastRunDurationMs / 1000).toFixed(1)}s` : null} />
      <Row label="Run ID"              value={e.currentRunId || null} />
      <Row label="Stories Active"      value={intel.storiesActive ?? null} />
      <Row label="Articles Last Run"   value={intel.articlesLastRun ?? null} />
      <Row label="Pass 2 Succeeded"    value={intel.pass2Succeeded != null ? String(intel.pass2Succeeded) : null} valueColor="var(--pm-green)" />
      <Row label="Pass 2 Failed"       value={intel.pass2Failed > 0 ? String(intel.pass2Failed) : (intel.pass2Failed === 0 ? '0' : null)} valueColor={intel.pass2Failed > 0 ? 'var(--pm-amber)' : undefined} />
      <Row label="FKOs Pending"        value={intel.pendingFKOs > 0 ? String(intel.pendingFKOs) : null} valueColor={intel.pendingFKOs > 0 ? 'var(--pm-amber)' : undefined} />
      {/* B2-008-C4: show FKOs Lost only when > 0 — non-zero means queue persistence failures requiring operator action */}
      {intel.lostFKOs > 0 && (
        <Row label="FKOs Lost ⚠"      value={String(intel.lostFKOs)} valueColor="var(--pm-red)" />
      )}
      <Row label="AI Provider"         value={intel.aiPaused ? 'PAUSED' : 'Available'} valueColor={intel.aiPaused ? 'var(--pm-amber)' : 'var(--pm-green)'} />
      <Row label="Brief"               value={intel.briefSource === 'ai-generated' ? 'Generated' : intel.briefSource === 'carried-forward' ? 'Carried Forward' : intel.briefSource === 'none' ? 'None' : null}
                                       valueColor={intel.briefSource === 'ai-generated' ? 'var(--pm-green)' : intel.briefSource === 'carried-forward' ? 'var(--pm-amber)' : 'var(--pm-muted)'} />
      <Row label="Brief Generated At"  value={intel.briefGeneratedAt ? fmtTime(intel.briefGeneratedAt) : null} />
      <Row label="Output At"           value={intel.generatedAt ? fmtTime(intel.generatedAt) : null} />
    </Card>
  );
}

function VersionCard({ version, health }) {
  const cfg = health?.configuration || {};
  const eng = health?.engine        || {};

  // Compute next scheduled run estimate from last run + interval
  const nextRun = (() => {
    const last     = eng.lastSuccessfulRun;
    const interval = cfg.collectionIntervalMin;
    if (!last || !interval) return null;
    const next = new Date(new Date(last).getTime() + interval * 60_000);
    return next > new Date() ? fmtTime(next.toISOString()) : 'Overdue';
  })();

  return (
    <Card title="System Information">
      <Row label="AFIE Version"     value={version?.version   ? `v${version.version}` : null} valueColor="var(--pm-cyan)" />
      <Row label="Build Date"       value={version?.buildDate || null} />
      <Row label="Environment"      value={version?.environment || null}
           valueColor={version?.environment === 'production' ? 'var(--pm-green)' : 'var(--pm-amber)'} />
      <Row label="Node.js"          value={version?.nodeVersion || null} />
      <div className="pm-divider" />
      <Row label="Scheduler"
           value={version?.schedulerRunning ? 'Running' : 'Stopped'}
           valueColor={version?.schedulerRunning ? 'var(--pm-green)' : 'var(--pm-amber)'} />
      <Row label="Server Uptime"    value={version?.uptimeSeconds != null ? formatUptime(version.uptimeSeconds) : null} />
      <Row label="Last Pipeline Run" value={eng.lastSuccessfulRun ? fmtTime(eng.lastSuccessfulRun) : 'Never'} />
      <Row label="Next Scheduled"   value={nextRun || '—'} />
      <div className="pm-divider" />
      <Row label="Poll Interval"    value="15 seconds" />
      <Row label="Collection"       value={cfg.collectionIntervalMin ? `Every ${cfg.collectionIntervalMin} min` : null} />
    </Card>
  );
}

function SystemCard({ health }) {
  const cfg = health?.configuration || {};
  const env = health?.environment   || {};
  const sto = health?.storage       || {};
  const mem = health?.memory        || {};
  const srv = health?.server        || {};
  const upt = health?.uptime        || {};

  return (
    <Card title="System & Configuration">
      <Row label="API Server"            value={health?.ok ? 'Running' : 'Degraded'} valueColor={health?.ok ? 'var(--pm-green)' : 'var(--pm-red)'} />
      <Row label="Scheduler"             value={health?.engine?.schedulerRunning ? 'Running' : 'Not running'} valueColor={health?.engine?.schedulerRunning ? 'var(--pm-green)' : 'var(--pm-amber)'} />
      <Row label="Server Uptime"         value={upt.human || null} />
      <Row label="Node.js"               value={srv.nodeVersion || null} />
      <Row label="PID"                   value={srv.pid || null} />
      <Row label="Heap Used"             value={mem.heapUsedMB ? `${mem.heapUsedMB} MB / ${mem.heapTotalMB} MB` : null} />
      <Row label="RSS"                   value={mem.rssMB ? `${mem.rssMB} MB` : null} />
      <div className="pm-divider" />
      <Row label="AI Provider"           value={cfg.primaryAIProvider || null} />
      <Row label="Provider Key"           value={env.activeProviderKeySet ? 'Set ✓' : 'NOT SET ✗'} valueColor={env.activeProviderKeySet ? 'var(--pm-green)' : 'var(--pm-red)'} />
      <Row label="NewsAPI Key"           value={env.newsApiKeySet ? 'Set ✓' : 'Not set'} valueColor={env.newsApiKeySet ? 'var(--pm-green)' : 'var(--pm-muted)'} />
      <Row label="Enrichment"            value={cfg.enrichmentEnabled ? 'Enabled' : 'Disabled'} />
      <Row label="Collection Interval"   value={cfg.collectionIntervalMin ? `${cfg.collectionIntervalMin} minutes` : null} />
      <Row label="Watchlist"             value={cfg.watchlistSize ? `${cfg.watchlistSize} assets` : null} />
      <Row label="Settings Loaded"       value={cfg.settingsLoaded ? 'Yes' : 'No'} valueColor={cfg.settingsLoaded ? 'var(--pm-green)' : 'var(--pm-amber)'} />
      <Row label="Output Dir Writable"   value={sto.dataDirectoryWritable ? 'Yes ✓' : 'NO ✗'} valueColor={sto.dataDirectoryWritable ? 'var(--pm-green)' : 'var(--pm-red)'} />
      <Row label="Log Level"             value={env.logLevel || null} />
    </Card>
  );
}

function SourcesCard({ sources }) {
  if (!sources) return (
    <Card title="News Sources">
      <div className="pm-empty">No source data available yet</div>
    </Card>
  );

  const { sources: list = [], summary = {} } = sources;

  return (
    <Card title={`News Sources — ${summary.healthy || 0} healthy / ${summary.failing || 0} failing / ${summary.pending || 0} pending`}>
      <div className="pm-sources-grid-header">
        <span>Source</span><span>Status</span><span>Last OK</span><span>Last Err</span>
        <span>Fetches</span><span>Articles</span><span>Avg ms</span>
      </div>
      {list.map(src => (
        <div key={src.id} className={`pm-sources-grid-row${src.reachable === false ? ' failing' : ''}`}>
          <div className="pm-src-name">
            <StatusDot ok={src.reachable} />
            <div>
              <div className="pm-src-label">{src.name}</div>
              <div className="pm-src-meta">T{src.reliabilityTier} · {src.type.toUpperCase()}</div>
            </div>
          </div>
          <span className="pm-src-status" style={{ color: src.reachable === true ? 'var(--pm-green)' : src.reachable === false ? 'var(--pm-red)' : 'var(--pm-muted)' }}>
            {src.reachable === true ? 'OK' : src.reachable === false ? 'FAIL' : 'Pending'}
          </span>
          <span className="pm-mono">{src.lastSuccessAt ? fmtShort(src.lastSuccessAt) : '—'}</span>
          <span className="pm-mono pm-err" title={src.lastError || ''}>{src.lastError ? fmtShort(src.lastErrorAt) : '—'}</span>
          <span className="pm-mono">{src.successfulFetches || 0} / {(src.successfulFetches || 0) + (src.failedFetches || 0)}</span>
          <span className="pm-mono">{src.lastArticleCount ?? '—'}</span>
          <span className="pm-mono">{src.avgResponseMs ? `${src.avgResponseMs}ms` : '—'}</span>
        </div>
      ))}
      {list.some(s => s.lastError) && (
        <div className="pm-errors-section">
          <div className="pm-errors-title">Source Errors</div>
          {list.filter(s => s.lastError).map(s => (
            <div key={s.id} className="pm-error-item">
              <span className="pm-error-src">{s.name}</span>
              <span className="pm-error-msg">{s.lastError}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─── Root view ────────────────────────────────────────────────────────────────

export function PipelineMonitor() {
  const { health, sources, version, loading, error, lastFetched, refresh } = useDiagnostics();
  const [diagResult,  setDiagResult]  = useState(null);
  const [diagRunning, setDiagRunning] = useState(false);

  async function runSystemDiag() {
    setDiagRunning(true);
    setDiagResult(null);
    try {
      const res  = await fetch(`${API_BASE}/api/diagnostics/system`, { signal: AbortSignal.timeout(15_000) });
      const data = await res.json();
      setDiagResult(data);
    } catch (err) {
      setDiagResult({ ok: false, error: err.message });
    } finally {
      setDiagRunning(false);
    }
  }

  return (
    <div className="pm-shell">
      <style>{CSS}</style>

      <div className="pm-topbar">
        <div className="pm-topbar-left">
          <span className="pm-topbar-title">Pipeline Monitor</span>
          <span className="pm-topbar-sub">Engineering · Operational Diagnostics</span>
        </div>
        <div className="pm-topbar-right">
          {lastFetched && <span className="pm-last-fetched">Updated {lastFetched}</span>}
          <button className="pm-refresh-btn" onClick={runSystemDiag} disabled={diagRunning}
            title="Run full system diagnostic — results appear here and in Render logs"
            style={{ marginRight: 6, background: diagResult?.ok === false ? 'rgba(239,68,68,0.15)' : diagResult?.ok === true ? 'rgba(16,185,129,0.15)' : undefined }}>
            {diagRunning ? 'Diagnosing…' : '⚕ Diagnose'}
          </button>
          <button className="pm-refresh-btn" onClick={refresh} disabled={loading}>
            {loading ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="pm-error-banner">
          ⚠ Cannot reach API server: {error}. Ensure the server is running on port 3001.
        </div>
      )}

      {diagResult && (
        <div style={{
          margin: '0 0 0 0', padding: '10px 16px',
          background: diagResult.ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
          borderBottom: `1px solid ${diagResult.ok ? 'rgba(16,185,129,0.25)' : 'rgba(239,68,68,0.25)'}`,
          fontSize: 12, fontFamily: 'var(--pm-mono)',
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        }}>
          <span style={{ color: diagResult.ok ? 'var(--pm-green)' : 'var(--pm-red)', fontWeight: 700 }}>
            {diagResult.ok ? '✓' : '✗'} {diagResult.message ?? (diagResult.error ?? 'Unknown result')}
          </span>
          {diagResult.errors > 0 && (
            <span style={{ color: 'var(--pm-red)' }}>{diagResult.errors} error(s)</span>
          )}
          {diagResult.warnings > 0 && (
            <span style={{ color: 'var(--pm-amber)' }}>{diagResult.warnings} warning(s)</span>
          )}
          <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11 }}>
            {diagResult.hint ?? 'See server / Render logs for full detail'}
          </span>
        </div>
      )}

      {health?.warnings?.length > 0 && (
        <div className="pm-warn-banner">
          {health.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
        </div>
      )}

      <div className="pm-grid">
        <PipelinePhaseCard health={health} />
        <VersionCard       version={version} health={health} />
        <SystemCard        health={health} />
        <SourcesCard       sources={sources} />
      </div>
    </div>
  );
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const diff = (Date.now() - d) / 60000;
  if (diff < 1)  return 'Just now';
  if (diff < 60) return `${Math.round(diff)}m ago`;
  if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function fmtShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const diff = (Date.now() - d) / 60000;
  if (diff < 1)  return 'Now';
  if (diff < 60) return `${Math.round(diff)}m`;
  if (diff < 1440) return `${Math.round(diff / 60)}h`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// ─── Scoped CSS ───────────────────────────────────────────────────────────────

const CSS = `
  .pm-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    --pm-bg:      #0B1220;
    --pm-surface: #111827;
    --pm-border:  rgba(255,255,255,0.07);
    --pm-cyan:    #00B8B8;
    --pm-green:   #10B981;
    --pm-amber:   #F59E0B;
    --pm-red:     #EF4444;
    --pm-muted:   #4A5A72;
    --pm-t1:      #E8EDF5;
    --pm-t2:      #8B9CB6;
    --pm-fm:      'IBM Plex Mono', monospace;
    --pm-fd:      'Space Grotesk', sans-serif;
    background: var(--pm-bg);
    color: var(--pm-t2);
    font-family: var(--pm-fd);
    font-size: 12px;
  }

  .pm-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 20px;
    border-bottom: 1px solid var(--pm-border);
    background: #070D18;
    flex-shrink: 0;
  }
  .pm-topbar-left { display: flex; flex-direction: column; gap: 1px; }
  .pm-topbar-title { font-family: var(--pm-fd); font-size: 13px; font-weight: 600; color: var(--pm-t1); letter-spacing: -0.01em; }
  .pm-topbar-sub   { font-size: 10px; color: var(--pm-muted); font-family: var(--pm-fm); text-transform: uppercase; letter-spacing: 0.06em; }
  .pm-topbar-right { display: flex; align-items: center; gap: 12px; }
  .pm-last-fetched { font-size: 10px; color: var(--pm-muted); font-family: var(--pm-fm); }
  .pm-refresh-btn {
    padding: 4px 12px; border-radius: 5px; background: transparent;
    border: 1px solid var(--pm-border); color: var(--pm-t2); font-size: 11px;
    cursor: pointer; transition: all 0.15s;
  }
  .pm-refresh-btn:hover { border-color: var(--pm-cyan); color: var(--pm-cyan); }
  .pm-refresh-btn:disabled { opacity: 0.4; cursor: default; }

  .pm-error-banner {
    padding: 8px 20px; background: rgba(239,68,68,0.1); border-bottom: 1px solid rgba(239,68,68,0.2);
    font-size: 11px; color: var(--pm-red); flex-shrink: 0;
  }
  .pm-warn-banner {
    padding: 8px 20px; background: rgba(245,158,11,0.08); border-bottom: 1px solid rgba(245,158,11,0.15);
    font-size: 11px; color: var(--pm-amber); flex-shrink: 0;
  }

  .pm-grid {
    display: grid;
    grid-template-columns: 240px 220px 260px 1fr;
    gap: 0;
    flex: 1;
    overflow: hidden;
    min-height: 0;
  }

  .pm-card {
    border-right: 1px solid var(--pm-border);
    padding: 14px 16px;
    overflow-y: auto;
    scrollbar-width: thin;
  }
  .pm-card:last-child { border-right: none; }
  .pm-card-title {
    font-size: 10px; color: var(--pm-muted); font-family: var(--pm-fm);
    text-transform: uppercase; letter-spacing: 0.09em; margin-bottom: 12px;
    padding-bottom: 8px; border-bottom: 1px solid var(--pm-border);
  }

  .pm-phase-row { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
  .pm-phase-indicator { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .pm-phase-label { font-size: 13px; font-weight: 600; font-family: var(--pm-fd); color: var(--pm-t1); }

  .pm-row {
    display: flex; justify-content: space-between; align-items: flex-start;
    padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.03);
    gap: 8px;
  }
  .pm-row-label { color: var(--pm-muted); font-size: 11px; flex-shrink: 0; }
  .pm-row-value { color: var(--pm-t2); font-family: var(--pm-fm); font-size: 11px; text-align: right; word-break: break-all; }
  .pm-divider { height: 1px; background: var(--pm-border); margin: 10px 0; }

  .pm-sources-grid-header {
    display: grid;
    grid-template-columns: 1fr 52px 60px 60px 60px 56px 56px;
    gap: 4px;
    font-size: 9px; color: var(--pm-muted); font-family: var(--pm-fm);
    text-transform: uppercase; letter-spacing: 0.07em;
    padding: 6px 0; border-bottom: 1px solid var(--pm-border); margin-bottom: 4px;
  }
  .pm-sources-grid-row {
    display: grid;
    grid-template-columns: 1fr 52px 60px 60px 60px 56px 56px;
    gap: 4px; align-items: center;
    padding: 5px 0; border-bottom: 1px solid rgba(255,255,255,0.03);
    font-size: 11px;
  }
  .pm-sources-grid-row.failing { background: rgba(239,68,68,0.04); }
  .pm-src-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .pm-src-label { color: var(--pm-t2); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pm-src-meta  { font-size: 9px; color: var(--pm-muted); font-family: var(--pm-fm); }
  .pm-src-status { font-family: var(--pm-fm); font-size: 10px; font-weight: 600; }
  .pm-mono { font-family: var(--pm-fm); font-size: 10px; color: var(--pm-t2); }
  .pm-err  { color: var(--pm-red); }
  .pm-empty { font-size: 11px; color: var(--pm-muted); padding: 12px 0; }

  .pm-errors-section { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--pm-border); }
  .pm-errors-title { font-size: 10px; color: var(--pm-red); font-family: var(--pm-fm); text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px; }
  .pm-error-item { display: flex; gap: 10px; padding: 3px 0; align-items: flex-start; }
  .pm-error-src { font-size: 10px; color: var(--pm-t2); font-family: var(--pm-fm); flex-shrink: 0; min-width: 100px; }
  .pm-error-msg { font-size: 10px; color: var(--pm-red); line-height: 1.4; }

  @media (max-width: 1100px) {
    .pm-grid { grid-template-columns: 1fr; overflow-y: auto; }
    .pm-card { border-right: none; border-bottom: 1px solid var(--pm-border); overflow-y: visible; }
    .pm-sources-grid-header,
    .pm-sources-grid-row { grid-template-columns: 1fr 50px 55px 55px 55px 50px; }
    .pm-sources-grid-header span:last-child,
    .pm-sources-grid-row  span:last-child { display: none; }
  }
`;
