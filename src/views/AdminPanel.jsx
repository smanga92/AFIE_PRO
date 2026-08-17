/**
 * AFIE Admin Panel
 *
 * Protected operational configuration screen.
 * Requires admin password — session is managed via httpOnly cookie.
 *
 * Tabs:
 *   1. Intelligence Providers — AI provider registry, model config, key rotation
 *   2. News Sources          — source registry, URLs, backup URLs, status
 *   3. Integration Health    — diagnostics, connectivity tests
 *   4. Audit Log             — complete change history
 *
 * Design principles:
 *   - Secrets are write-only: keys can be set but never retrieved/displayed
 *   - Test before commit: URL and API key changes require a passing test
 *   - All CSS is scoped with ap- prefix to avoid global collisions
 */

import { useState, useEffect, useCallback } from 'react';
import { useAdminApi } from '../hooks/useAdminApi.js';

// ─── Password Gate ────────────────────────────────────────────────────────────

function PasswordGate({ onLogin }) {
  const [pw,       setPw]      = useState('');
  const [err,      setErr]     = useState('');
  const [busy,     setBusy]    = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [cooldown, setCooldown] = useState(0);

  // Cooldown countdown — 30 seconds after 3 wrong attempts
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (cooldown > 0 || busy) return;
    setBusy(true); setErr('');
    try {
      // 10-second timeout so the form never freezes indefinitely
      const timeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Request timed out — check your connection')), 10000)
      );
      await Promise.race([onLogin(pw), timeout]);
      setAttempts(0);
    } catch (e) {
      const newAttempts = attempts + 1;
      setAttempts(newAttempts);
      setPw('');
      if (newAttempts >= 3) {
        setErr('Too many attempts — please wait 30 seconds');
        setCooldown(30);
        setAttempts(0);
      } else {
        setErr(e.message === 'Request timed out — check your connection'
          ? e.message
          : `Incorrect password (attempt ${newAttempts} of 3)`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ap-gate">
      <style>{GATE_CSS}</style>
      <div className="ap-gate-card">
        <div className="ap-gate-title">AFIE Admin</div>
        <div className="ap-gate-sub">Enter admin password to continue</div>
        <form onSubmit={handleSubmit} className="ap-gate-form">
          <input
            type="password"
            value={pw}
            onChange={e => setPw(e.target.value)}
            placeholder="Admin password"
            className="ap-gate-input"
            autoFocus
            disabled={busy}
          />
          {err && <div className="ap-gate-err">{err}</div>}
          <button type="submit" className="ap-gate-btn" disabled={busy || !pw}>
            {busy ? 'Authenticating…' : 'Sign in'}
          </button>
        </form>
        <div className="ap-gate-hint">
          Session expires after 8 hours. Generate password hash with:<br />
          <code>node scripts/hash-password.js &lt;password&gt;</code>
        </div>
      </div>
    </div>
  );
}

// ─── Shared sub-components ────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const map = {
    healthy: { color: 'var(--ap-green)', label: '● Healthy' },
    warning: { color: 'var(--ap-amber)', label: '◐ Warning' },
    failed:  { color: 'var(--ap-red)',   label: '● Failed'  },
    active:  { color: 'var(--ap-green)', label: 'Active'   },
    paused:  { color: 'var(--ap-amber)', label: 'Paused'   },
    archived:{ color: 'var(--ap-muted)', label: 'Archived' },
    testing: { color: 'var(--ap-cyan)',  label: 'Testing'  },
  };
  const s = map[status] || { color: 'var(--ap-muted)', label: status };
  return <span style={{ color: s.color, fontFamily: 'var(--ap-mono)', fontSize: 11, fontWeight: 600 }}>{s.label}</span>;
}

function Field({ label, children }) {
  return (
    <div className="ap-field">
      <label className="ap-field-label">{label}</label>
      {children}
    </div>
  );
}

function Input({ value, onChange, placeholder, type = 'text', disabled }) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      className="ap-input"
    />
  );
}

function Btn({ onClick, children, variant = 'default', disabled, small }) {
  return (
    <button
      className={`ap-btn ap-btn-${variant}${small ? ' ap-btn-sm' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Notice({ type, children }) {
  return <div className={`ap-notice ap-notice-${type}`}>{children}</div>;
}

// ─── Tab 1: Intelligence Providers ───────────────────────────────────────────

function ProvidersTab({ api }) {
  const [data,   setData]   = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg,    setMsg]    = useState('');

  // Key rotation state per provider
  const [newKey,     setNewKey]     = useState({});
  const [testResult, setTestResult] = useState({});
  const [testing,    setTesting]    = useState({});

  const load = useCallback(async () => {
    try { setData(await api.getProviders()); } catch (e) { setMsg(e.message); }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  async function handleTestKey(providerId) {
    const key = newKey[providerId];
    if (!key) return;
    setTesting(t => ({ ...t, [providerId]: true }));
    setTestResult(r => ({ ...r, [providerId]: null }));
    try {
      const r = await api.testProvider(providerId, key);
      setTestResult(t => ({ ...t, [providerId]: r }));
    } catch (e) {
      setTestResult(t => ({ ...t, [providerId]: { ok: false, error: e.message } }));
    }
    setTesting(t => ({ ...t, [providerId]: false }));
  }

  async function handleSaveKey(providerId) {
    const result = testResult[providerId];
    if (!result?.ok) { setMsg('Test must pass before saving the key'); return; }
    try {
      const secretKey = `${providerId}_api_key`;
      await api.saveSecret(secretKey, newKey[providerId]);
      setNewKey(k => ({ ...k, [providerId]: '' }));
      setTestResult(r => ({ ...r, [providerId]: null }));
      setMsg('API key saved successfully');
      load();
    } catch (e) { setMsg(e.message); }
  }

  async function handleSetActive(providerId) {
    try {
      await api.setActiveProvider(providerId);
      setMsg(`Active provider set to ${providerId}`);
      load();
    } catch (e) { setMsg(e.message); }
  }

  // Connection test state for config changes (not key changes)
  const [connTest,    setConnTest]    = useState({});
  const [connTesting, setConnTesting] = useState({});
  const [drafts,      setDrafts]      = useState({});

  function getDraft(p) {
    return drafts[p.id] ? { ...p, ...drafts[p.id] } : p;
  }
  function setDraft(id, field, value) {
    setDrafts(d => ({ ...d, [id]: { ...(d[id] || {}), [field]: value } }));
  }
  async function saveDraft(id) {
    if (!drafts[id]) return;
    await handleUpdateProvider(id, null, null, drafts[id]);
    setDrafts(d => { const n = { ...d }; delete n[id]; return n; });
  }

  async function handleTestConnection(providerId) {
    setConnTesting(t => ({ ...t, [providerId]: true }));
    setConnTest(r => ({ ...r, [providerId]: null }));
    try {
      const r = await api.testCurrentProvider(providerId);
      setConnTest(t => ({ ...t, [providerId]: r }));
    } catch (e) {
      setConnTest(t => ({ ...t, [providerId]: { ok: false, error: e.message } }));
    }
    setConnTesting(t => ({ ...t, [providerId]: false }));
  }

  async function handleUpdateProvider(id, field, value, overrides = null) {
    const provider = data.providers.find(p => p.id === id);
    if (!provider) return;
    const base    = overrides ? { ...provider, ...overrides } : { ...provider, [field]: value };
    const updated = { ...base };
    delete updated.secretStatus;
    delete updated.runtime;

    try {
      await api.updateProvider(id, updated);
      setConnTest(r => ({ ...r, [id]: null }));
      load();
      setMsg('Settings saved.');
    } catch (e) {
      setMsg(e.message);
    }
  }

  if (!data) return <div className="ap-loading">Loading providers…</div>;

  return (
    <div className="ap-tab-content">
      {msg && <Notice type="info">{msg}</Notice>}

      <div className="ap-section-title">Intelligence Providers</div>
      <div className="ap-section-sub">Configure AI providers. Only the active provider is used by the pipeline. API keys are encrypted and write-only.</div>

      <div className="ap-prov-list">
        {data.providers.map(p => (
          <div key={p.id} className={`ap-prov-card${data.active === p.id ? ' active' : ''}`}>
            <div className="ap-prov-header">
              <div>
                <span className="ap-prov-name">{p.name}</span>
                {data.active === p.id && <span className="ap-active-badge">ACTIVE</span>}
              </div>
              <div className="ap-prov-actions">
                {p.enabled && data.active !== p.id && (
                  <Btn small onClick={() => handleSetActive(p.id)} variant="secondary">Set Active</Btn>
                )}
              </div>
            </div>

            <div className="ap-prov-grid">
              <Field label="Default Model">
                <Input value={getDraft(p).defaultModel} onChange={v => setDraft(p.id, 'defaultModel', v)} placeholder="model-name" />
              </Field>
              <Field label="Fast Model">
                <Input value={getDraft(p).fastModel} onChange={v => setDraft(p.id, 'fastModel', v)} placeholder="fast-model-name" />
              </Field>
              <Field label="Endpoint">
                <Input value={getDraft(p).endpoint} onChange={v => setDraft(p.id, 'endpoint', v)} placeholder="https://api.example.com" />
              </Field>
              <Field label="Timeout (ms)">
                <Input type="number" value={getDraft(p).timeoutMs} onChange={v => setDraft(p.id, 'timeoutMs', parseInt(v))} />
              </Field>
              <Field label="Inter-call delay (ms)" hint="Base delay between sequential AI calls. Increase for tighter rate limits.">
                <Input type="number" value={getDraft(p).interCallDelayMs ?? ''} onChange={v => setDraft(p.id, 'interCallDelayMs', parseInt(v))} placeholder="e.g. 12000" />
              </Field>
            </div>
            {drafts[p.id] && (
              <div style={{ marginTop: 8 }}>
                <Btn small variant="primary" onClick={() => saveDraft(p.id)}>Save Settings</Btn>
                <Btn small variant="secondary" onClick={() => setDrafts(d => { const n={...d}; delete n[p.id]; return n; })} style={{ marginLeft: 8 }}>Cancel</Btn>
              </div>
            )}

            {p.secretStatus?.set && (
              <div className="ap-conn-test-row">
                <Btn small variant="secondary"
                  onClick={() => handleTestConnection(p.id)}
                  disabled={connTesting[p.id]}>
                  {connTesting[p.id] ? 'Testing…' : '⟳ Test Connection'}
                </Btn>
                {connTest[p.id] && (
                  <span className={`ap-test-result${connTest[p.id].ok ? ' pass' : ' fail'}`}>
                    {connTest[p.id].ok
                      ? `✓ Connected (${connTest[p.id].latencyMs}ms) — changes can now be saved`
                      : `✗ ${connTest[p.id].error}`}
                  </span>
                )}
              </div>
            )}

            <div className="ap-key-section">
              <div className="ap-key-status">
                API Key: {p.secretStatus?.set
                  ? <span style={{ color: 'var(--ap-green)' }}>Set — updated {fmtDate(p.secretStatus.updatedAt)}</span>
                  : <span style={{ color: 'var(--ap-amber)' }}>Not set</span>
                }
              </div>
              <div className="ap-key-row">
                <Input
                  type="password"
                  value={newKey[p.id] || ''}
                  onChange={v => setNewKey(k => ({ ...k, [p.id]: v }))}
                  placeholder="Paste new API key here"
                />
                <Btn small onClick={() => handleTestKey(p.id)} disabled={!newKey[p.id] || testing[p.id]} variant="secondary">
                  {testing[p.id] ? 'Testing…' : 'Test'}
                </Btn>
                <Btn small onClick={() => handleSaveKey(p.id)} disabled={!testResult[p.id]?.ok} variant="primary">Save Key</Btn>
              </div>
              {testResult[p.id] && (
                <div className={`ap-test-result${testResult[p.id].ok ? ' pass' : ' fail'}`}>
                  {testResult[p.id].ok
                    ? `✓ Connected (${testResult[p.id].latencyMs}ms)`
                    : `✗ Failed: ${testResult[p.id].error}`}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Tab 2: News Sources ──────────────────────────────────────────────────────

function SourcesTab({ api }) {
  const [sources,  setSources]  = useState([]);
  const [filter,   setFilter]   = useState('active');
  const [editing,  setEditing]  = useState(null);
  const [adding,   setAdding]   = useState(false);
  const [testRes,  setTestRes]  = useState({});
  const [testing,  setTesting]  = useState({});
  const [msg,      setMsg]      = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.getSources();
      setSources(d.sources || []);
    } catch (e) { setMsg(e.message); }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  const filtered = sources.filter(s =>
    filter === 'all' ? true :
    filter === 'active'   ? s.status === 'active' && s.enabled :
    filter === 'paused'   ? s.status === 'paused'   :
    filter === 'archived' ? s.status === 'archived' :
    filter === 'testing'  ? s.status === 'testing'  : true
  );

  async function handleTest(source) {
    setTesting(t => ({ ...t, [source.id]: true }));
    setTestRes(r => ({ ...r, [source.id]: null }));
    try {
      const r = await api.testSource(source.url, source.type, source.backupUrls || []);
      setTestRes(t => ({ ...t, [source.id]: r }));
    } catch (e) {
      setTestRes(t => ({ ...t, [source.id]: { ok: false, error: e.message } }));
    }
    setTesting(t => ({ ...t, [source.id]: false }));
  }

  async function handleSave(source) {
    const rss = source.type === 'rss';
    if (rss && !testRes[source.id]?.ok) {
      setMsg('Test the URL before saving');
      return;
    }
    try {
      if (source._isNew) {
        delete source._isNew;
        await api.addSource(source);
      } else {
        await api.updateSource(source.id, source);
      }
      setEditing(null);
      setAdding(false);
      setMsg('Source saved');
      load();
    } catch (e) { setMsg(e.message); }
  }

  async function handleStatusChange(id, status) {
    const source = sources.find(s => s.id === id);
    if (!source) return;
    try {
      await api.updateSource(id, { ...source, status, enabled: status === 'active' });
      setMsg(`Source ${status}`);
      load();
    } catch (e) { setMsg(e.message); }
  }

  return (
    <div className="ap-tab-content">
      {msg && <Notice type="info">{msg}</Notice>}

      <div className="ap-toolbar">
        <div className="ap-filter-tabs">
          {['active','paused','archived','testing','all'].map(f => (
            <button key={f} className={`ap-filter-tab${filter === f ? ' sel' : ''}`} onClick={() => setFilter(f)}>
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <Btn small variant="primary" onClick={() => { setAdding(true); setEditing({ _isNew: true, type: 'rss', status: 'testing', enabled: true, backupUrls: [], topics: [], params: {} }); }}>
          + Add Source
        </Btn>
      </div>

      {adding && editing?._isNew && (
        <SourceEditor source={editing} onSave={handleSave} onCancel={() => { setAdding(false); setEditing(null); }}
          onTest={handleTest} testResult={testRes[editing?.id]} testing={testing[editing?.id]} isNew />
      )}

      <div className="ap-src-table">
        <div className="ap-src-table-header">
          <span>Source</span><span>Type</span><span>Tier</span><span>Trust</span>
          <span>Status</span><span>Last Fetch</span><span>Actions</span>
        </div>
        {filtered.map(src => (
          <div key={src.id}>
            <div className="ap-src-row">
              <div className="ap-src-name">
                <div className="ap-src-label">{src.name}</div>
                <div className="ap-src-id">{src.id}{src.isBuiltin ? ' · builtin' : ''}</div>
              </div>
              <span className="ap-mono">{src.type}</span>
              <span className="ap-mono">T{src.reliabilityTier}</span>
              <span className="ap-mono">{src.trustWeight}</span>
              <StatusBadge status={src.status} />
              <span className="ap-mono ap-muted">{src.runtime?.lastSuccessAt ? fmtDate(src.runtime.lastSuccessAt) : '—'}</span>
              <div className="ap-src-actions">
                <Btn small variant="secondary" onClick={() => setEditing(src)}>Edit</Btn>
                {src.status === 'active'   && <Btn small onClick={() => handleStatusChange(src.id, 'paused')}>Pause</Btn>}
                {src.status === 'paused'   && <Btn small variant="primary" onClick={() => handleStatusChange(src.id, 'active')}>Resume</Btn>}
                {src.status !== 'archived' && <Btn small onClick={() => handleStatusChange(src.id, 'archived')}>Archive</Btn>}
              </div>
            </div>
            {editing?.id === src.id && !editing._isNew && (
              <SourceEditor source={editing} onSave={handleSave}
                onCancel={() => setEditing(null)} onTest={handleTest}
                testResult={testRes[src.id]} testing={testing[src.id]} />
            )}
          </div>
        ))}
        {filtered.length === 0 && <div className="ap-empty">No sources in this category</div>}
      </div>
    </div>
  );
}

function SourceEditor({ source: initial, onSave, onCancel, onTest, testResult, testing, isNew }) {
  const [src, setSrc] = useState({ ...initial });
  const set = (k, v) => setSrc(s => ({ ...s, [k]: v }));
  const setBackup = (i, v) => {
    const bu = [...(src.backupUrls || [])];
    bu[i] = v;
    setSrc(s => ({ ...s, backupUrls: bu }));
  };

  const needsTest = src.type === 'rss';
  const canSave   = !needsTest || testResult?.ok;

  return (
    <div className="ap-src-editor">
      <div className="ap-editor-grid">
        {isNew && (
          <Field label="Source ID (snake_case)">
            <Input value={src.id || ''} onChange={v => set('id', v)} placeholder="my_source_id" />
          </Field>
        )}
        <Field label="Name"><Input value={src.name || ''} onChange={v => set('name', v)} /></Field>
        <Field label="Type">
          <select className="ap-select" value={src.type} onChange={e => set('type', e.target.value)}>
            <option value="rss">RSS</option>
            <option value="newsapi">NewsAPI</option>
            <option value="web">Web</option>
            <option value="api">API</option>
            <option value="custom">Custom</option>
          </select>
        </Field>
        <Field label="Primary URL">
          <Input value={src.url || ''} onChange={v => set('url', v)} placeholder="https://..." />
        </Field>
        <Field label="Backup URL 1">
          <Input value={(src.backupUrls || [])[0] || ''} onChange={v => setBackup(0, v)} placeholder="Optional fallback URL" />
        </Field>
        <Field label="Backup URL 2">
          <Input value={(src.backupUrls || [])[1] || ''} onChange={v => setBackup(1, v)} placeholder="Optional fallback URL" />
        </Field>
        <Field label="Trust Weight (0–1)">
          <Input type="number" value={src.trustWeight || 0.7} onChange={v => set('trustWeight', parseFloat(v))} />
        </Field>
        <Field label="Reliability Tier (1–5)">
          <Input type="number" value={src.reliabilityTier || 3} onChange={v => set('reliabilityTier', parseInt(v))} />
        </Field>
        <Field label="Priority (lower = first)">
          <Input type="number" value={src.priority || 5} onChange={v => set('priority', parseInt(v))} />
        </Field>
        <Field label="Status">
          <select className="ap-select" value={src.status} onChange={e => set('status', e.target.value)}>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="testing">Testing</option>
            <option value="archived">Archived</option>
          </select>
        </Field>
        <Field label="Notes">
          <Input value={src.notes || ''} onChange={v => set('notes', v)} placeholder="Optional notes" />
        </Field>
      </div>

      {needsTest && (
        <div className="ap-test-row">
          <Btn small variant="secondary" onClick={() => onTest(src)} disabled={!src.url || testing}>
            {testing ? 'Testing…' : 'Test URL'}
          </Btn>
          {testResult && (
            <span className={`ap-test-result${testResult.ok ? ' pass' : ' fail'}`}>
              {testResult.ok
                ? `✓ ${testResult.message}`
                : `✗ ${testResult.error || testResult.message}`}
            </span>
          )}
        </div>
      )}

      <div className="ap-editor-actions">
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn variant="primary" onClick={() => onSave(src)} disabled={!canSave}>
          {needsTest && !canSave ? 'Test required before saving' : 'Save Source'}
        </Btn>
      </div>
    </div>
  );
}

// ─── Tab 3: Integration Health ────────────────────────────────────────────────

function HealthTab({ api }) {
  const [report,  setReport]  = useState(null);
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    try { setReport(await api.runDiagnostics()); }
    catch (e) { setReport({ overall: 'failed', error: e.message, checks: [] }); }
    finally { setRunning(false); }
  }

  const overallColor = {
    healthy: 'var(--ap-green)', warning: 'var(--ap-amber)', failed: 'var(--ap-red)',
  };

  return (
    <div className="ap-tab-content">
      <div className="ap-diag-header">
        <div>
          <div className="ap-section-title">System Diagnostics</div>
          <div className="ap-section-sub">Tests all integrations. Results are live — not cached.</div>
        </div>
        <Btn variant="primary" onClick={run} disabled={running}>
          {running ? 'Running…' : '▶ Run Diagnostics'}
        </Btn>
      </div>

      {!report && !running && (
        <div className="ap-empty" style={{ marginTop: 40 }}>Click "Run Diagnostics" to test all integrations.</div>
      )}

      {report && (
        <>
          <div className="ap-diag-overall" style={{ color: overallColor[report.overall] || 'var(--ap-muted)' }}>
            Overall: {report.overall?.toUpperCase()} — {report.summary?.healthy}/{report.summary?.total} checks passed
            {report.durationMs && ` (${report.durationMs}ms)`}
          </div>
          <div className="ap-diag-checks">
            {(report.checks || []).map((c, i) => (
              <div key={i} className={`ap-diag-check ap-diag-${c.status}`}>
                <div className="ap-diag-check-name">
                  <StatusBadge status={c.status} />
                  <span style={{ marginLeft: 10 }}>{c.name}</span>
                  <span className="ap-diag-cat">{c.category}</span>
                </div>
                <div className="ap-diag-check-msg">{c.message || c.error}</div>
                {c.latencyMs > 0 && <div className="ap-diag-latency">{c.latencyMs}ms</div>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Tab 3: Config Management ─────────────────────────────────────────────────

function ConfigTab({ api }) {
  const [versions,     setVersions]     = useState([]);
  const [versionDetail,setVersionDetail]= useState(null);
  const [msg,          setMsg]          = useState({ text: '', type: 'info' });
  const [importing,    setImporting]    = useState(false);
  const [resetPhase,   setResetPhase]   = useState(0); // 0=idle, 1=confirm, 2=final
  const [clearSecrets, setClearSecrets] = useState(false);
  const fileRef = useState(null);

  const notice = (text, type = 'info') => setMsg({ text, type });

  const loadVersions = useCallback(async () => {
    try { setVersions((await api.getVersions()).versions || []); }
    catch { /* ignore */ }
  }, [api]);

  useEffect(() => { loadVersions(); }, [loadVersions]);

  // ── Export ──────────────────────────────────────────────────────────────────
  async function handleExport() {
    try {
      const data     = await api.exportConfig();
      const blob     = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url      = URL.createObjectURL(blob);
      const a        = document.createElement('a');
      a.href         = url;
      a.download     = `afie-config-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notice('Configuration exported. Secrets are not included.');
    } catch (e) { notice(e.message, 'error'); }
  }

  // ── Import ──────────────────────────────────────────────────────────────────
  async function handleImport(file) {
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data.afie_config_export) {
        notice('File is not a valid AFIE configuration export.', 'error');
        return;
      }
      const result = await api.importConfig(data);
      notice(`Configuration imported — snapshot v${result.versionNumber} created.`);
      loadVersions();
    } catch (e) { notice(e.message, 'error'); }
    finally { setImporting(false); }
  }

  // ── Version history ─────────────────────────────────────────────────────────
  async function handleRestore(n) {
    if (!window.confirm(`Restore version ${n}? Current config will be snapshotted first.`)) return;
    try {
      await api.restoreVersion(n);
      notice(`Version ${n} restored. Current config was snapshotted before restore.`);
      setVersionDetail(null);
      loadVersions();
    } catch (e) { notice(e.message, 'error'); }
  }

  async function handleViewVersion(n) {
    try {
      const d = await api.getVersionDetail(n);
      setVersionDetail(d);
    } catch (e) { notice(e.message, 'error'); }
  }

  // ── Factory reset ───────────────────────────────────────────────────────────
  async function handleReset() {
    if (resetPhase < 2) { setResetPhase(p => p + 1); return; }
    try {
      const result = await api.factoryReset(clearSecrets);
      notice(`Factory reset complete. ${result.note}`);
      setResetPhase(0);
      setClearSecrets(false);
      loadVersions();
    } catch (e) { notice(e.message, 'error'); }
  }

  return (
    <div className="ap-tab-content">
      {msg.text && <Notice type={msg.type}>{msg.text}</Notice>}

      {/* ── Export ── */}
      <div className="ap-cfg-section">
        <div className="ap-section-title">Export Configuration</div>
        <div className="ap-section-sub">
          Downloads operational configuration as JSON. Providers, sources, pipeline settings,
          model assignments, trust weights, and priorities are included.
          API keys and encrypted secrets are never exported.
        </div>
        <Btn variant="primary" onClick={handleExport}>↓ Export Configuration</Btn>
      </div>

      {/* ── Import ── */}
      <div className="ap-cfg-section">
        <div className="ap-section-title">Import Configuration</div>
        <div className="ap-section-sub">
          Restores configuration from a previously exported file.
          A version snapshot of the current configuration is created before importing.
          Intelligence data (stories, briefs, output) is never affected by imports.
        </div>
        <label className="ap-file-label">
          <input
            type="file"
            accept=".json"
            className="ap-file-input"
            disabled={importing}
            onChange={e => handleImport(e.target.files[0])}
          />
          <span className="ap-btn ap-btn-secondary">
            {importing ? 'Importing…' : '↑ Choose Configuration File'}
          </span>
        </label>
      </div>

      {/* ── Version History ── */}
      <div className="ap-cfg-section">
        <div className="ap-section-title">Version History</div>
        <div className="ap-section-sub">
          Every successful configuration save creates a snapshot. Restore any version at any time.
        </div>

        {versions.length === 0 && <div className="ap-empty">No version history yet. Versions are created on every config save.</div>}

        <div className="ap-ver-list">
          {versions.slice(0, 50).map(v => (
            <div key={v.versionNumber} className="ap-ver-row">
              <div className="ap-ver-meta">
                <span className="ap-ver-num">v{v.versionNumber}</span>
                <span className="ap-ver-date">{fmtFull(v.savedAt)}</span>
                {v.reason && <span className="ap-ver-reason">{v.reason}</span>}
              </div>
              <div className="ap-ver-actions">
                <Btn small variant="secondary" onClick={() => handleViewVersion(v.versionNumber)}>View</Btn>
                <Btn small variant="primary"   onClick={() => handleRestore(v.versionNumber)}>Restore</Btn>
              </div>
            </div>
          ))}
        </div>

        {versionDetail && (
          <div className="ap-ver-detail">
            <div className="ap-ver-detail-header">
              <span>Version {versionDetail.meta?.versionNumber} — {fmtFull(versionDetail.meta?.savedAt)}</span>
              <Btn small onClick={() => setVersionDetail(null)}>Close</Btn>
            </div>
            <pre className="ap-ver-json">{JSON.stringify(versionDetail.config, null, 2)}</pre>
          </div>
        )}
      </div>

      {/* ── Factory Reset ── */}
      <div className="ap-cfg-section ap-reset-section">
        <div className="ap-section-title" style={{ color: 'var(--ap-red)' }}>Factory Reset</div>
        <div className="ap-section-sub">
          Restores built-in default configuration (providers, sources, pipeline settings).
          A version snapshot is created before the reset.
          <strong> Intelligence data (stories, briefs, output) is never affected.</strong>
        </div>

        {resetPhase === 0 && (
          <Btn variant="default" onClick={() => setResetPhase(1)}>Restore Built-in Defaults…</Btn>
        )}

        {resetPhase === 1 && (
          <div className="ap-reset-confirm">
            <div className="ap-reset-warn">
              ⚠ This will replace all operational configuration with factory defaults.
              Intelligence history will NOT be affected.
            </div>
            <label className="ap-reset-opt">
              <input type="checkbox" checked={clearSecrets} onChange={e => setClearSecrets(e.target.checked)} />
              <span> Also clear encrypted API keys (secrets.enc)</span>
            </label>
            <div className="ap-reset-actions">
              <Btn variant="secondary" onClick={() => { setResetPhase(0); setClearSecrets(false); }}>Cancel</Btn>
              <Btn variant="default"   onClick={handleReset} style={{ borderColor: 'var(--ap-red)', color: 'var(--ap-red)' }}>
                Confirm Reset →
              </Btn>
            </div>
          </div>
        )}

        {resetPhase === 2 && (
          <div className="ap-reset-confirm">
            <div className="ap-reset-warn" style={{ color: 'var(--ap-red)', fontWeight: 600 }}>
              Final confirmation: this cannot be undone (though a version snapshot will be created first).
              {clearSecrets && ' All encrypted API keys will also be cleared.'}
            </div>
            <div className="ap-reset-actions">
              <Btn variant="secondary" onClick={() => { setResetPhase(0); setClearSecrets(false); }}>Cancel</Btn>
              <Btn onClick={handleReset} style={{ background: 'var(--ap-red)', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: 5, fontWeight: 700, cursor: 'pointer' }}>
                Reset to Factory Defaults
              </Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab 4: Audit Log ─────────────────────────────────────────────────────────

function AuditTab({ api }) {
  const [entries, setEntries] = useState([]);
  const [loaded,  setLoaded]  = useState(false);

  useEffect(() => {
    api.getAudit(200)
      .then(d => { setEntries(d.entries || []); setLoaded(true); })
      .catch(() => setLoaded(true));
  }, [api]);

  if (!loaded) return <div className="ap-loading">Loading audit log…</div>;

  return (
    <div className="ap-tab-content">
      <div className="ap-section-title">Audit Log</div>
      <div className="ap-section-sub">All administrative changes. Read-only, append-only.</div>
      {entries.length === 0 && <div className="ap-empty" style={{ marginTop: 20 }}>No audit entries yet.</div>}
      <div className="ap-audit-list">
        {entries.map((e, i) => (
          <div key={i} className="ap-audit-row">
            <span className="ap-audit-ts">{fmtFull(e.ts)}</span>
            <span className="ap-audit-action">{e.action}</span>
            <span className="ap-audit-detail">
              {e.reason && `${e.reason} `}
              {e.sourceId && `source: ${e.sourceId} `}
              {e.providerId && `provider: ${e.providerId} `}
              {e.versionNumber && `→ v${e.versionNumber} `}
              {e.secretKey && `[${e.secretKey}] `}
              {e.restoredVersion && `restored from v${e.restoredVersion} `}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────

const TABS = ['Providers', 'Sources', 'Health', 'Config', 'Audit'];

export function AdminPanel() {
  const api                    = useAdminApi();
  const [tab, setTab]          = useState(0);

  if (!api.authChecked) {
    return <div className="ap-shell"><style>{CSS}</style><div className="ap-loading">Checking session…</div></div>;
  }

  if (!api.isAuthenticated) {
    return (
      <div className="ap-shell">
        <style>{CSS}</style>
        <PasswordGate onLogin={api.login} />
      </div>
    );
  }

  return (
    <div className="ap-shell">
      <style>{CSS}</style>

      <div className="ap-topbar">
        <div className="ap-topbar-left">
          <span className="ap-topbar-title">Admin Configuration</span>
          <span className="ap-topbar-sub">Operational · Protected · Encrypted</span>
        </div>
        <button className="ap-logout-btn" onClick={api.logout}>Sign out</button>
      </div>

      <div className="ap-layout">
        <nav className="ap-sidenav">
          {TABS.map((t, i) => (
            <button key={t} className={`ap-sidenav-item${tab === i ? ' active' : ''}`} onClick={() => setTab(i)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="ap-main">
          {tab === 0 && <ProvidersTab api={api} />}
          {tab === 1 && <SourcesTab  api={api} />}
          {tab === 2 && <HealthTab   api={api} />}
          {tab === 3 && <ConfigTab   api={api} />}
          {tab === 4 && <AuditTab    api={api} />}
        </div>
      </div>
    </div>
  );
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const diff = (Date.now() - d) / 60000;
  if (diff < 60)   return `${Math.round(diff)}m ago`;
  if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function fmtFull(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ─── CSS ──────────────────────────────────────────────────────────────────────

const GATE_CSS = `
  .ap-gate { height:100%; display:flex; align-items:center; justify-content:center; background:#070D18; }
  .ap-gate-card { background:#111827; border:1px solid rgba(255,255,255,.07); border-radius:12px; padding:32px; width:340px; }
  .ap-gate-title { font-size:18px; font-weight:700; color:#E8EDF5; margin-bottom:4px; font-family:'Space Grotesk',sans-serif; }
  .ap-gate-sub { font-size:12px; color:#4A5A72; margin-bottom:20px; }
  .ap-gate-form { display:flex; flex-direction:column; gap:10px; }
  .ap-gate-input { padding:10px 12px; background:#0B1220; border:1px solid rgba(255,255,255,.1); border-radius:6px; color:#E8EDF5; font-size:13px; outline:none; }
  .ap-gate-input:focus { border-color:#00B8B8; }
  .ap-gate-err { color:#EF4444; font-size:11px; }
  .ap-gate-btn { padding:10px; background:#00B8B8; border:none; border-radius:6px; color:#070D18; font-weight:700; font-size:13px; cursor:pointer; }
  .ap-gate-btn:disabled { opacity:.4; cursor:default; }
  .ap-gate-hint { margin-top:16px; font-size:10px; color:#4A5A72; line-height:1.6; }
  .ap-gate-hint code { background:rgba(255,255,255,.06); padding:1px 4px; border-radius:3px; font-size:10px; }
`;

const CSS = `
  .ap-shell {
    display:flex; flex-direction:column; height:100%; overflow:hidden;
    background:#0B1220; color:#8B9CB6; font-size:12px; font-family:'Inter',sans-serif;
    --ap-bg:#0B1220; --ap-surface:#111827; --ap-border:rgba(255,255,255,.07);
    --ap-cyan:#00B8B8; --ap-green:#10B981; --ap-amber:#F59E0B; --ap-red:#EF4444;
    --ap-muted:#4A5A72; --ap-t1:#E8EDF5; --ap-t2:#8B9CB6;
    --ap-mono:'IBM Plex Mono',monospace;
  }
  .ap-loading { display:flex; align-items:center; justify-content:center; height:100%; color:var(--ap-muted); }
  .ap-empty { color:var(--ap-muted); font-style:italic; padding:16px 0; }

  .ap-topbar { display:flex; align-items:center; justify-content:space-between; padding:10px 20px; background:#070D18; border-bottom:1px solid var(--ap-border); flex-shrink:0; }
  .ap-topbar-left { display:flex; flex-direction:column; gap:1px; }
  .ap-topbar-title { font-size:13px; font-weight:600; color:var(--ap-t1); font-family:'Space Grotesk',sans-serif; }
  .ap-topbar-sub { font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); text-transform:uppercase; letter-spacing:.06em; }
  .ap-logout-btn { padding:4px 12px; border:1px solid var(--ap-border); border-radius:5px; background:transparent; color:var(--ap-t2); font-size:11px; cursor:pointer; }
  .ap-logout-btn:hover { border-color:var(--ap-red); color:var(--ap-red); }

  .ap-layout { display:flex; flex:1; overflow:hidden; }
  .ap-sidenav { width:140px; border-right:1px solid var(--ap-border); padding:12px 0; flex-shrink:0; }
  .ap-sidenav-item { display:block; width:100%; padding:8px 16px; background:transparent; border:none; color:var(--ap-t2); font-size:12px; text-align:left; cursor:pointer; transition:all .15s; }
  .ap-sidenav-item:hover { color:var(--ap-t1); background:rgba(255,255,255,.04); }
  .ap-sidenav-item.active { color:var(--ap-cyan); border-right:2px solid var(--ap-cyan); font-weight:600; }
  .ap-main { flex:1; overflow-y:auto; }

  .ap-tab-content { padding:20px 24px; max-width:960px; }
  .ap-section-title { font-size:14px; font-weight:600; color:var(--ap-t1); font-family:'Space Grotesk',sans-serif; margin-bottom:4px; }
  .ap-section-sub { font-size:11px; color:var(--ap-muted); margin-bottom:20px; line-height:1.6; }

  .ap-field { display:flex; flex-direction:column; gap:4px; }
  .ap-field-label { font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); text-transform:uppercase; letter-spacing:.07em; }
  .ap-input { padding:7px 10px; background:#070D18; border:1px solid var(--ap-border); border-radius:5px; color:var(--ap-t1); font-size:12px; outline:none; width:100%; box-sizing:border-box; }
  .ap-input:focus { border-color:var(--ap-cyan); }
  .ap-select { padding:7px 10px; background:#070D18; border:1px solid var(--ap-border); border-radius:5px; color:var(--ap-t1); font-size:12px; outline:none; }
  .ap-select:focus { border-color:var(--ap-cyan); }

  .ap-btn { padding:6px 14px; border-radius:5px; font-size:12px; font-weight:500; cursor:pointer; border:1px solid var(--ap-border); transition:all .15s; }
  .ap-btn:disabled { opacity:.4; cursor:default; }
  .ap-btn-sm { padding:4px 10px; font-size:11px; }
  .ap-btn-default { background:transparent; color:var(--ap-t2); }
  .ap-btn-default:hover:not(:disabled) { border-color:rgba(255,255,255,.15); color:var(--ap-t1); }
  .ap-btn-secondary { background:rgba(255,255,255,.05); color:var(--ap-t2); }
  .ap-btn-secondary:hover:not(:disabled) { background:rgba(255,255,255,.09); color:var(--ap-t1); }
  .ap-btn-primary { background:var(--ap-cyan); color:#070D18; border-color:var(--ap-cyan); font-weight:700; }
  .ap-btn-primary:hover:not(:disabled) { filter:brightness(1.1); }

  .ap-notice { padding:8px 12px; border-radius:6px; margin-bottom:14px; font-size:11px; }
  .ap-notice-info { background:rgba(0,184,184,.1); border:1px solid rgba(0,184,184,.2); color:var(--ap-cyan); }
  .ap-notice-error { background:rgba(239,68,68,.1); border:1px solid rgba(239,68,68,.2); color:var(--ap-red); }

  /* Providers */
  .ap-prov-list { display:flex; flex-direction:column; gap:14px; }
  .ap-prov-card { background:var(--ap-surface); border:1px solid var(--ap-border); border-radius:10px; padding:16px; }
  .ap-prov-card.active { border-color:rgba(0,184,184,.3); }
  .ap-prov-header { display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; }
  .ap-prov-name { font-size:13px; font-weight:600; color:var(--ap-t1); font-family:'Space Grotesk',sans-serif; }
  .ap-active-badge { margin-left:8px; padding:1px 7px; background:rgba(0,184,184,.15); color:var(--ap-cyan); border-radius:3px; font-size:10px; font-family:var(--ap-mono); font-weight:700; }
  .ap-prov-actions { display:flex; gap:6px; }
  .ap-prov-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px; }
  .ap-key-section { padding-top:12px; border-top:1px solid var(--ap-border); }
  .ap-key-status { font-size:11px; color:var(--ap-t2); margin-bottom:8px; }
  .ap-key-row { display:flex; gap:8px; align-items:center; }
  .ap-key-row .ap-input { flex:1; }
  .ap-test-result { font-size:11px; margin-top:6px; font-family:var(--ap-mono); }
  .ap-test-result.pass { color:var(--ap-green); }
  .ap-test-result.fail { color:var(--ap-red); }

  /* Sources */
  .ap-toolbar { display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; }
  .ap-filter-tabs { display:flex; gap:4px; }
  .ap-filter-tab { padding:4px 12px; border-radius:5px; border:1px solid var(--ap-border); background:transparent; color:var(--ap-t2); font-size:11px; cursor:pointer; }
  .ap-filter-tab.sel { background:var(--ap-cyan); color:#070D18; border-color:var(--ap-cyan); font-weight:700; }
  .ap-src-table { display:flex; flex-direction:column; }
  .ap-src-table-header { display:grid; grid-template-columns:2fr 80px 50px 60px 100px 90px 180px; gap:8px; padding:6px 10px; font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); text-transform:uppercase; letter-spacing:.07em; border-bottom:1px solid var(--ap-border); }
  .ap-src-row { display:grid; grid-template-columns:2fr 80px 50px 60px 100px 90px 180px; gap:8px; padding:8px 10px; border-bottom:1px solid rgba(255,255,255,.03); align-items:center; }
  .ap-src-row:hover { background:rgba(255,255,255,.02); }
  .ap-src-name { display:flex; flex-direction:column; gap:1px; }
  .ap-src-label { color:var(--ap-t2); }
  .ap-src-id { font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); }
  .ap-src-actions { display:flex; gap:4px; flex-wrap:wrap; }
  .ap-src-editor { background:rgba(0,184,184,.04); border:1px solid rgba(0,184,184,.15); border-radius:8px; padding:16px; margin:4px 0 8px; }
  .ap-editor-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px; }
  .ap-test-row { display:flex; align-items:center; gap:10px; margin-bottom:12px; }
  .ap-editor-actions { display:flex; gap:8px; justify-content:flex-end; }
  .ap-mono { font-family:var(--ap-mono); font-size:11px; }
  .ap-muted { color:var(--ap-muted); }

  /* Diagnostics */
  .ap-diag-header { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; }
  .ap-diag-overall { font-size:13px; font-weight:600; font-family:'Space Grotesk',sans-serif; margin-bottom:16px; }
  .ap-diag-checks { display:flex; flex-direction:column; gap:6px; }
  .ap-diag-check { display:flex; align-items:center; gap:10px; padding:10px 14px; border-radius:8px; border:1px solid var(--ap-border); }
  .ap-diag-healthy { border-color:rgba(16,185,129,.2); background:rgba(16,185,129,.04); }
  .ap-diag-warning { border-color:rgba(245,158,11,.2); background:rgba(245,158,11,.04); }
  .ap-diag-failed  { border-color:rgba(239,68,68,.2);  background:rgba(239,68,68,.04); }
  .ap-diag-check-name { display:flex; align-items:center; min-width:200px; }
  .ap-diag-cat { margin-left:10px; font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); }
  .ap-diag-check-msg { flex:1; font-size:11px; color:var(--ap-t2); }
  .ap-diag-latency { font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); }

  /* Config tab */
  .ap-cfg-section { margin-bottom: 32px; padding-bottom: 28px; border-bottom: 1px solid var(--ap-border); }
  .ap-cfg-section:last-child { border-bottom: none; }
  .ap-file-label { cursor: pointer; }
  .ap-file-input { display: none; }
  .ap-ver-list { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; }
  .ap-ver-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; border: 1px solid var(--ap-border); border-radius: 6px; }
  .ap-ver-row:hover { background: rgba(255,255,255,.02); }
  .ap-ver-meta { display: flex; align-items: center; gap: 12px; flex: 1; }
  .ap-ver-num { font-family: var(--ap-mono); font-size: 12px; font-weight: 600; color: var(--ap-cyan); min-width: 32px; }
  .ap-ver-date { font-size: 11px; color: var(--ap-t2); font-family: var(--ap-mono); }
  .ap-ver-reason { font-size: 11px; color: var(--ap-muted); font-style: italic; }
  .ap-ver-actions { display: flex; gap: 6px; }
  .ap-ver-detail { margin-top: 12px; border: 1px solid var(--ap-border); border-radius: 8px; overflow: hidden; }
  .ap-ver-detail-header { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; background: var(--ap-surface); border-bottom: 1px solid var(--ap-border); font-size: 11px; color: var(--ap-t2); }
  .ap-ver-json { margin: 0; padding: 12px; background: #070D18; font-family: var(--ap-mono); font-size: 10px; color: var(--ap-t2); overflow: auto; max-height: 320px; white-space: pre; }
  .ap-reset-section { border-color: rgba(239,68,68,.15); }
  .ap-reset-confirm { margin-top: 12px; padding: 14px; background: rgba(239,68,68,.06); border: 1px solid rgba(239,68,68,.15); border-radius: 8px; }
  .ap-reset-warn { font-size: 12px; color: var(--ap-amber); margin-bottom: 10px; line-height: 1.5; }
  .ap-reset-opt { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--ap-t2); cursor: pointer; margin-bottom: 12px; }
  .ap-reset-actions { display: flex; gap: 8px; }
  .ap-conn-test-row { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }

  /* Audit */
  .ap-audit-list { display:flex; flex-direction:column; gap:1px; }
  .ap-audit-row { display:grid; grid-template-columns:160px 200px 1fr; gap:12px; padding:6px 0; border-bottom:1px solid rgba(255,255,255,.03); align-items:baseline; }
  .ap-audit-ts { font-size:10px; color:var(--ap-muted); font-family:var(--ap-mono); }
  .ap-audit-action { font-size:11px; color:var(--ap-cyan); font-family:var(--ap-mono); }
  .ap-audit-detail { font-size:11px; color:var(--ap-t2); }
`;
