/**
 * AFIE Operational Configuration — Settings.jsx
 *
 * The control centre for every configurable capability in AFIE.
 * Organised into six sections, each corresponding to an implemented version.
 *
 * Design rules:
 *   - Uses the frontend's existing CSS tokens verbatim (--bg-surface, --accent, etc.)
 *   - No new design tokens introduced
 *   - Settings only expose what existing capabilities require
 *   - No settings exist without a corresponding engine capability
 *
 * State is managed locally and written to localStorage under 'afie_config'.
 * The engine reads from config files; this UI generates the equivalent
 * configuration that can be exported or applied to the engine config files.
 */

import { useState, useCallback, useEffect } from 'react';

// ── Default configuration mirrors the engine's actual defaults ────────────────

const ENGINE_DEFAULTS = {
  // V1 Engine
  collectionIntervalMinutes: 15,
  maxArticleAgeHours:        72,
  storeDirectory:            './data/stories',
  outputDirectory:           './data/output',

  // V2A Narrative Intelligence
  morningBriefEnabled:       true,
  morningBriefTime:          '06:00',
  morningBriefDays:          ['Mon','Tue','Wed','Thu','Fri'],
  minStoryConfidence:        30,
  recentStoryWindowDays:     7,
  maxMonitoringItems:        8,
  maxNarrativeRisks:         6,

  // V2B — AI Providers
  primaryAIProvider:         'gemini', // matches seeds.js default; overridden on mount from admin-config
  fallbackAIProvider:        '',
  autoFallback:              false,

  // V2B — Evidence Enrichment
  enrichmentEnabled:         true,
  enrichmentTriggers: {
    lowSourceCount:           true,
    hasContestedFacts:        true,
    missingOfficialSource:    true,
    highImpactAssets:         true,
    breakingStatus:           true,
  },
  lowSourceCountThreshold:   2,
  searchProvider:            'internal',

  // V2B — News Sources (enable/disable per source)
  newsSources: {
    federal_reserve:   { enabled: true,  trustWeight: 1.0 },
    ecb:               { enabled: true,  trustWeight: 1.0 },
    bank_of_england:   { enabled: true,  trustWeight: 1.0 },
    bank_of_japan:     { enabled: true,  trustWeight: 1.0 },
    bls_gov:           { enabled: true,  trustWeight: 1.0 },
    reuters_markets:   { enabled: true,  trustWeight: 1.0 },
    bloomberg_markets: { enabled: true,  trustWeight: 1.0 },
    financial_times:   { enabled: true,  trustWeight: 1.0 },
    newsapi_financial: { enabled: true,  trustWeight: 1.0 },
    cnbc_markets:      { enabled: true,  trustWeight: 1.0 },
    marketwatch:       { enabled: true,  trustWeight: 1.0 },
    forexlive:         { enabled: true,  trustWeight: 1.0 },
    coindesk:          { enabled: true,  trustWeight: 1.0 },
    kitco_news:        { enabled: true,  trustWeight: 1.0 },
    investing_com:     { enabled: true,  trustWeight: 1.0 },
  },

  // V2C Workspace
  defaultSection:            'feed',
  watchlist:                 ['BTCUSD','ETHUSD','XAUUSD','XAGUSD','EURUSD','GBPUSD','GBPJPY','USDJPY','AUDUSD','NAS100','US30','SPX500','OIL','NATGAS'],
};

const NEWS_SOURCE_META = {
  federal_reserve:   { name: 'Federal Reserve',              tier: 1, category: 'Central Bank',    region: 'US'     },
  ecb:               { name: 'European Central Bank',        tier: 1, category: 'Central Bank',    region: 'EU'     },
  bank_of_england:   { name: 'Bank of England',              tier: 1, category: 'Central Bank',    region: 'UK'     },
  bank_of_japan:     { name: 'Bank of Japan',                tier: 1, category: 'Central Bank',    region: 'JP'     },
  bls_gov:           { name: 'Bureau of Labor Statistics',   tier: 1, category: 'Government',      region: 'US'     },
  reuters_markets:   { name: 'Reuters Markets',              tier: 2, category: 'Wire Service',    region: 'Global' },
  bloomberg_markets: { name: 'Bloomberg Markets',            tier: 2, category: 'Wire Service',    region: 'Global' },
  financial_times:   { name: 'Financial Times',              tier: 2, category: 'Financial Press', region: 'Global' },
  newsapi_financial: { name: 'NewsAPI (Financial)',          tier: 2, category: 'Aggregator',      region: 'Global' },
  cnbc_markets:      { name: 'CNBC Markets',                 tier: 3, category: 'Financial Media', region: 'US'     },
  marketwatch:       { name: 'MarketWatch',                  tier: 3, category: 'Financial Media', region: 'US'     },
  forexlive:         { name: 'ForexLive',                    tier: 3, category: 'Forex Specialist',region: 'Global' },
  coindesk:          { name: 'CoinDesk',                     tier: 3, category: 'Crypto Specialist',region: 'Global'},
  kitco_news:        { name: 'Kitco News',                   tier: 3, category: 'Metals Specialist',region: 'Global'},
  investing_com:     { name: 'Investing.com',                tier: 3, category: 'Financial Media', region: 'Global' },
};

const AI_PROVIDERS = [
  { id: 'anthropic',   name: 'Anthropic Claude',  keyEnv: 'ANTHROPIC_API_KEY',   status: 'active',       defaultModel: 'claude-opus-4-6' },
  { id: 'openai',      name: 'OpenAI',            keyEnv: 'OPENAI_API_KEY',       status: 'placeholder',  defaultModel: 'gpt-4o' },
  { id: 'google',      name: 'Google Gemini',     keyEnv: 'GOOGLE_AI_API_KEY',    status: 'placeholder',  defaultModel: 'gemini-1.5-pro' },
  { id: 'openrouter',  name: 'OpenRouter',        keyEnv: 'OPENROUTER_API_KEY',   status: 'placeholder',  defaultModel: 'anthropic/claude-opus-4-6' },
  { id: 'local',       name: 'Local Model (Ollama)', keyEnv: null,               status: 'placeholder',  defaultModel: 'llama3.1:70b' },
];

const ALL_ASSETS = [
  { sym:'BTCUSD',  name:'Bitcoin',            cat:'Crypto'  },
  { sym:'ETHUSD',  name:'Ethereum',           cat:'Crypto'  },
  { sym:'XAUUSD',  name:'Gold',               cat:'Metals'  },
  { sym:'XAGUSD',  name:'Silver',             cat:'Metals'  },
  { sym:'EURUSD',  name:'Euro / USD',         cat:'Forex'   },
  { sym:'GBPUSD',  name:'Pound / USD',        cat:'Forex'   },
  { sym:'GBPJPY',  name:'Pound / Yen',        cat:'Forex'   },
  { sym:'USDJPY',  name:'Dollar / Yen',       cat:'Forex'   },
  { sym:'AUDUSD',  name:'Aussie / USD',       cat:'Forex'   },
  { sym:'NAS100',  name:'NASDAQ 100',         cat:'Indices' },
  { sym:'US30',    name:'Dow Jones',          cat:'Indices' },
  { sym:'SPX500',  name:'S&P 500',            cat:'Indices' },
  { sym:'OIL',     name:'Crude Oil (WTI)',    cat:'Energy'  },
  { sym:'NATGAS',  name:'Natural Gas',        cat:'Energy'  },
];

const SECTIONS = [
  { id: 'watchlist',    label: 'Watchlist',              icon: '★', desc: 'Assets AFIE monitors and analyses' },
  { id: 'sources',      label: 'News Sources',           icon: '⊞', desc: 'News providers and trust weights' },
  { id: 'ai',           label: 'AI Providers',           icon: '◈', desc: 'AI models and API configuration' },
  { id: 'enrichment',   label: 'Evidence Enrichment',    icon: '◎', desc: 'Evidence gathering behaviour (V2B)' },
  { id: 'narrative',    label: 'Narrative Intelligence', icon: '☀', desc: 'Morning brief and narrative settings (V2A)' },
  { id: 'engine',       label: 'Engine',                 icon: '⊕', desc: 'Collection, persistence, and system info' },
  { id: 'config-mgmt', label: 'Configuration',           icon: '⇅', desc: 'Export, import, and reset configuration' },
];

// ── Utility components ────────────────────────────────────────────────────────

function SectionHeader({ title, description }) {
  return (
    <div className="cfg-section-header">
      <div className="cfg-section-title">{title}</div>
      <div className="cfg-section-desc">{description}</div>
    </div>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="cfg-row">
      <div className="cfg-row-label">
        <span className="cfg-row-name">{label}</span>
        {hint && <span className="cfg-row-hint">{hint}</span>}
      </div>
      <div className="cfg-row-control">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange }) {
  return (
    <button
      className={`cfg-toggle ${value ? 'on' : ''}`}
      onClick={() => onChange(!value)}
      role="switch"
      aria-checked={value}
    >
      <span className="cfg-toggle-thumb" />
    </button>
  );
}

function Select({ value, onChange, options }) {
  return (
    <select className="cfg-select" value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function NumberInput({ value, onChange, min, max, step = 1, unit }) {
  return (
    <div className="cfg-number-wrap">
      <input
        type="number"
        className="cfg-number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={e => onChange(Number(e.target.value))}
      />
      {unit && <span className="cfg-unit">{unit}</span>}
    </div>
  );
}

function TextInput({ value, onChange, placeholder, mono }) {
  return (
    <input
      type="text"
      className={`cfg-text ${mono ? 'mono' : ''}`}
      value={value}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
    />
  );
}

function ApiKeyInput({ envName, placeholder }) {
  const [visible, setVisible] = useState(false);
  const [val, setVal] = useState('');
  return (
    <div className="cfg-apikey-wrap">
      <input
        type={visible ? 'text' : 'password'}
        className="cfg-text mono"
        value={val}
        placeholder={placeholder || envName}
        onChange={e => setVal(e.target.value)}
      />
      <button className="cfg-icon-btn" onClick={() => setVisible(v => !v)} title={visible ? 'Hide' : 'Show'}>
        {visible ? '◉' : '○'}
      </button>
      <div className="cfg-env-note">env: <code>{envName}</code></div>
    </div>
  );
}

function TierBadge({ tier }) {
  const label = tier === 1 ? 'Official' : tier === 2 ? 'Tier 2' : 'Tier 3';
  const cls   = tier === 1 ? 'tier-1' : tier === 2 ? 'tier-2' : 'tier-3';
  return <span className={`cfg-tier-badge ${cls}`}>{label}</span>;
}

function StatusBadge({ status, label }) {
  const text = label || (status === 'active' ? 'Active' : 'Not configured');
  return <span className={`cfg-status-badge ${status}`}>{text}</span>;
}

/**
 * Endpoint + model fields for the Local provider.
 * Saves via PUT /api/admin/providers/:id so the engine picks up the change
 * on the next pipeline run.
 */
function LocalProviderConfig({ config, onChange }) {
  const [endpoint, setEndpoint] = useState(config.localEndpoint ?? '');
  const [model,    setModel]    = useState(config.localModel    ?? '');
  const [status,   setStatus]   = useState(null);
  const [msg,      setMsg]      = useState('');

  async function handleSave() {
    setStatus('saving'); setMsg('');
    try {
      const apiBase = import.meta.env.VITE_API_URL ?? '';
      const res = await fetch(`${apiBase}/api/admin/providers/local`, {
        method:      'PUT',
        credentials: 'include',
        headers:     { 'Content-Type': 'application/json' },
        body:        JSON.stringify({
          endpoint: endpoint.trim() || undefined,
          defaultModel: model.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setStatus('ok');
      setMsg('Saved');
      // Also persist to local config state so the rest of Settings sees it
      onChange({ localEndpoint: endpoint.trim(), localModel: model.trim() });
      setTimeout(() => setStatus(null), 3000);
    } catch (err) {
      setStatus('error');
      setMsg(err.message.includes('401') ? 'Log in to Admin panel first' : err.message);
    }
  }

  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          className="cfg-text mono"
          style={{ flex: 2 }}
          type="text"
          placeholder="Endpoint (e.g. https://api.groq.com/openai/v1)"
          value={endpoint}
          onChange={e => { setEndpoint(e.target.value); setStatus(null); }}
        />
        <input
          className="cfg-text mono"
          style={{ flex: 1 }}
          type="text"
          placeholder="Model (e.g. llama-3.3-70b-versatile)"
          value={model}
          onChange={e => { setModel(e.target.value); setStatus(null); }}
        />
        <button
          className="cfg-icon-btn"
          onClick={handleSave}
          disabled={status === 'saving'}
          title="Save endpoint + model"
          style={{ color: status === 'ok' ? '#4DAA7A' : status === 'error' ? '#C84B31' : 'inherit' }}
        >
          {status === 'saving' ? '…' : status === 'ok' ? '✓' : status === 'error' ? '✗' : '↑'}
        </button>
      </div>
      {msg && <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: status === 'ok' ? '#4DAA7A' : '#C84B31' }}>{msg}</span>}
      <div className="cfg-row-hint">
        Works with Groq, Ollama, LM Studio, Together.ai — any OpenAI-compatible endpoint.
        Leave key blank for no-auth local models.
      </div>
    </div>
  );
}

function SaveBar({ dirty, onSave, onReset }) {
  if (!dirty) return null;
  return (
    <div className="cfg-save-bar">
      <span className="cfg-save-note">Unsaved changes</span>
      <button className="cfg-btn-ghost" onClick={onReset}>Discard</button>
      <button className="cfg-btn-primary" onClick={onSave}>Save configuration</button>
    </div>
  );
}

// ── Section: Watchlist ────────────────────────────────────────────────────────

function WatchlistSection({ config, onChange }) {
  const watchlist = config.watchlist;
  const [newSym, setNewSym] = useState('');

  const toggle = (sym) => {
    const next = watchlist.includes(sym)
      ? watchlist.filter(s => s !== sym)
      : [...watchlist, sym];
    onChange({ watchlist: next });
  };

  const addCustom = () => {
    const sym = newSym.trim().toUpperCase();
    if (sym && !watchlist.includes(sym)) {
      onChange({ watchlist: [...watchlist, sym] });
    }
    setNewSym('');
  };

  const byCategory = ALL_ASSETS.reduce((acc, a) => {
    if (!acc[a.cat]) acc[a.cat] = [];
    acc[a.cat].push(a);
    return acc;
  }, {});

  const customSyms = watchlist.filter(s => !ALL_ASSETS.find(a => a.sym === s));

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="Watchlist"
        description="The assets listed here determine which stories AFIE surfaces and analyses. Only stories with a reasonable connection to at least one watchlist asset are included in your intelligence feed."
      />

      {Object.entries(byCategory).map(([cat, assets]) => (
        <div key={cat} className="cfg-asset-group">
          <div className="cfg-group-label">{cat}</div>
          <div className="cfg-asset-grid">
            {assets.map(a => {
              const active = watchlist.includes(a.sym);
              return (
                <button
                  key={a.sym}
                  className={`cfg-asset-pill ${active ? 'on' : ''}`}
                  onClick={() => toggle(a.sym)}
                >
                  <span className="cfg-asset-sym">{a.sym}</span>
                  <span className="cfg-asset-name">{a.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="cfg-row" style={{ marginTop: 20 }}>
        <div className="cfg-row-label">
          <span className="cfg-row-name">Add custom symbol</span>
          <span className="cfg-row-hint">Any symbol not listed above — e.g. EURJPY, COPPER</span>
        </div>
        <div className="cfg-row-control" style={{ display: 'flex', gap: 8 }}>
          <input
            className="cfg-text mono"
            value={newSym}
            placeholder="Symbol…"
            onChange={e => setNewSym(e.target.value.toUpperCase())}
            onKeyDown={e => e.key === 'Enter' && addCustom()}
            style={{ width: 120 }}
          />
          <button className="cfg-btn-ghost" onClick={addCustom}>Add</button>
        </div>
      </div>

      {customSyms.length > 0 && (
        <div className="cfg-asset-group">
          <div className="cfg-group-label">Custom</div>
          <div className="cfg-asset-grid">
            {customSyms.map(sym => (
              <button key={sym} className="cfg-asset-pill on" onClick={() => toggle(sym)}>
                <span className="cfg-asset-sym">{sym}</span>
                <span className="cfg-asset-name">Custom</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="cfg-info-box">
        <span className="cfg-info-icon">◈</span>
        {watchlist.length} asset{watchlist.length !== 1 ? 's' : ''} active.
        The asset registry contains macro sensitivity maps for all standard symbols.
        Custom symbols will receive general macro analysis without asset-specific reasoning.
      </div>
    </div>
  );
}

// ── Section: News Sources ─────────────────────────────────────────────────────

function NewsSourcesSection({ config, onChange }) {
  const sources = config.newsSources;

  const updateSource = (id, patch) => {
    onChange({
      newsSources: {
        ...sources,
        [id]: { ...sources[id], ...patch },
      }
    });
  };

  const tierGroups = Object.entries(NEWS_SOURCE_META).reduce((acc, [id, meta]) => {
    const key = meta.tier === 1 ? 'Official Sources' : meta.tier === 2 ? 'Tier 2 — Wire & Financial Press' : 'Tier 3 — Specialist Media';
    if (!acc[key]) acc[key] = [];
    acc[key].push({ id, ...meta });
    return acc;
  }, {});

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="News Sources"
        description="Enable or disable each news provider. Trust weights adjust how much a source contributes to story confidence — 1.0 is the default, 0.5 halves the contribution, 1.5 increases it. Official sources (Tier 1) cannot be reduced below 0.5."
      />

      {Object.entries(tierGroups).map(([groupName, groupSources]) => (
        <div key={groupName} className="cfg-source-group">
          <div className="cfg-group-label">{groupName}</div>
          {groupSources.map(src => {
            const state = sources[src.id] || { enabled: true, trustWeight: 1.0 };
            return (
              <div key={src.id} className={`cfg-source-row ${!state.enabled ? 'disabled' : ''}`}>
                <div className="cfg-source-left">
                  <Toggle value={state.enabled} onChange={v => updateSource(src.id, { enabled: v })} />
                  <div className="cfg-source-info">
                    <span className="cfg-source-name">{src.name}</span>
                    <span className="cfg-source-meta">{src.category} · {src.region}</span>
                  </div>
                </div>
                <div className="cfg-source-right">
                  <TierBadge tier={src.tier} />
                  <div className="cfg-trust-wrap">
                    <span className="cfg-trust-label">Trust</span>
                    <input
                      type="range"
                      className="cfg-slider"
                      min={src.tier === 1 ? 0.5 : 0.1}
                      max={1.5}
                      step={0.1}
                      value={state.trustWeight}
                      disabled={!state.enabled}
                      onChange={e => updateSource(src.id, { trustWeight: parseFloat(e.target.value) })}
                    />
                    <span className="cfg-trust-val">{state.trustWeight.toFixed(1)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}

      <div className="cfg-info-box">
        <span className="cfg-info-icon">◈</span>
        Trust weights affect confidence scoring only. They do not change which stories are collected or analysed.
        Disabling a source removes it from all future collection cycles.
      </div>
    </div>
  );
}

// ── Section: AI Providers ─────────────────────────────────────────────────────

function AISection({ config, onChange }) {
  const providerOptions = AI_PROVIDERS.map(p => ({ value: p.id, label: p.name }));
  const fallbackOptions = [{ value: '', label: '— None —' }, ...providerOptions];

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="AI Providers"
        description="AFIE uses AI models for Pass 2 market reasoning, narrative synthesis, and evidence enrichment. The primary provider handles all reasoning. The fallback is used only if the primary fails and auto-fallback is enabled."
      />

      <div className="cfg-card">
        <div className="cfg-card-title">Primary Provider</div>
        <Row label="Active provider" hint="Used for all Pass 2 reasoning and narrative synthesis">
          <Select
            value={config.primaryAIProvider}
            onChange={v => onChange({ primaryAIProvider: v })}
            options={providerOptions}
          />
        </Row>
        <Row label="Auto-fallback" hint="Automatically use the fallback provider if the primary fails">
          <Toggle value={config.autoFallback} onChange={v => onChange({ autoFallback: v })} />
        </Row>
        {config.autoFallback && (
          <Row label="Fallback provider" hint="Used only if the primary provider fails">
            <Select
              value={config.fallbackAIProvider}
              onChange={v => onChange({ fallbackAIProvider: v })}
              options={fallbackOptions}
            />
          </Row>
        )}
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">API Keys</div>
        <div className="cfg-api-note">
          API keys are read from environment variables. Enter values here to preview or update them.
          Keys are never stored in plain text in the browser.
        </div>
        {AI_PROVIDERS.map(p => {
          const isActive = config.primaryAIProvider === p.id;
          return (
            <div key={p.id} className="cfg-provider-row">
              <div className="cfg-provider-header">
                <span className="cfg-provider-name">{p.name}</span>
                <StatusBadge status={isActive ? 'active' : 'placeholder'} label={isActive ? 'Active' : 'Configured'} />
                <span className="cfg-provider-model">{p.defaultModel}</span>
              </div>

              <ApiKeyInput
                envName={p.keyEnv || 'LOCAL_API_KEY'}
                placeholder={p.id === 'local'
                  ? 'Groq / LM Studio / Ollama key (leave blank for no-auth)…'
                  : `Paste ${p.name} API key…`}
              />

              {p.id === 'local' && (
                <LocalProviderConfig config={config} onChange={onChange} />
              )}
            </div>
          );
        })}
      </div>

      <div className="cfg-info-box">
        <span className="cfg-info-icon">◈</span>
        The <strong>Local</strong> provider works with any OpenAI-compatible endpoint:
        Groq, Ollama, LM Studio, Together.ai, or any self-hosted model.
        Set the endpoint and model name below it, then paste the API key and save.
      </div>
    </div>
  );
}

// ── Section: Evidence Enrichment ──────────────────────────────────────────────

function EnrichmentSection({ config, onChange }) {
  const triggers = config.enrichmentTriggers;

  const updateTrigger = (key, val) => {
    onChange({ enrichmentTriggers: { ...triggers, [key]: val } });
  };

  const TRIGGER_META = [
    { key: 'lowSourceCount',        label: 'Low Source Count',         hint: 'Activate when fewer than the threshold number of articles support a story' },
    { key: 'hasContestedFacts',     label: 'Conflicting Reporting',    hint: 'Activate when sources disagree on one or more facts' },
    { key: 'missingOfficialSource', label: 'No Official Confirmation', hint: 'Activate when no official body (central bank, government) has confirmed the story' },
    { key: 'highImpactAssets',      label: 'High Market Impact',       hint: 'Activate when 2 or more high-impact watchlist assets are affected' },
    { key: 'breakingStatus',        label: 'Breaking News',            hint: 'Activate when a story appears to be breaking (multiple sources, last 2 hours)' },
  ];

  const searchOptions = [
    { value: 'internal', label: 'Internal only (search existing story store)' },
    { value: 'web',      label: 'Web search (requires search API configuration)' },
  ];

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="Evidence Enrichment"
        description="Evidence Enrichment (V2B) runs between Pass 1 and Pass 2. When triggered, it searches for additional corroborating evidence, official statements, or contradicting sources before the Reasoning Engine analyses the story. It only activates when the conditions below are met."
      />

      <div className="cfg-card">
        <div className="cfg-card-title">Global Switch</div>
        <Row label="Evidence Enrichment enabled" hint="Disable to skip all enrichment and send FKOs directly to Pass 2">
          <Toggle value={config.enrichmentEnabled} onChange={v => onChange({ enrichmentEnabled: v })} />
        </Row>
      </div>

      {config.enrichmentEnabled && (
        <>
          <div className="cfg-card">
            <div className="cfg-card-title">Activation Triggers</div>
            <div className="cfg-card-sub">
              Enrichment runs only when at least one of these conditions is met for a given story.
              Disabling a trigger reduces API calls but may reduce evidence quality for affected stories.
            </div>
            {TRIGGER_META.map(t => (
              <Row key={t.key} label={t.label} hint={t.hint}>
                <Toggle value={triggers[t.key]} onChange={v => updateTrigger(t.key, v)} />
              </Row>
            ))}
            {triggers.lowSourceCount && (
              <Row label="Low source count threshold" hint="Enrich when article count falls below this number">
                <NumberInput
                  value={config.lowSourceCountThreshold}
                  onChange={v => onChange({ lowSourceCountThreshold: v })}
                  min={1} max={10}
                  unit="articles"
                />
              </Row>
            )}
          </div>

          <div className="cfg-card">
            <div className="cfg-card-title">Search Provider</div>
            <Row label="Evidence search method" hint="Internal searches the existing story store. Web requires an external search API.">
              <Select
                value={config.searchProvider}
                onChange={v => onChange({ searchProvider: v })}
                options={searchOptions}
              />
            </Row>
            {config.searchProvider === 'web' && (
              <div className="cfg-warning-box">
                Web search requires implementing the search API call in
                <code> enrichment/EvidenceFinders.js</code>. Each annotated placeholder
                shows the exact integration point. Until implemented, the engine
                will fall back to internal search automatically.
              </div>
            )}
          </div>
        </>
      )}

      <div className="cfg-info-box">
        <span className="cfg-info-icon">◈</span>
        Enrichment adds an optional <code>enrichment</code> field to each FKO before Pass 2.
        Pass 2 reads it if present and ignores it if absent. Disabling enrichment has no effect
        on the reasoning engine's core behaviour.
      </div>
    </div>
  );
}

// ── Section: Narrative Intelligence ──────────────────────────────────────────

function NarrativeSection({ config, onChange }) {
  const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

  const toggleDay = (day) => {
    const days = config.morningBriefDays;
    const next = days.includes(day) ? days.filter(d => d !== day) : [...days, day];
    onChange({ morningBriefDays: next });
  };

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="Narrative Intelligence"
        description="Controls how AFIE's V2A Narrative Intelligence module generates Morning Intelligence Briefs and synthesises macro narratives from active stories."
      />

      <div className="cfg-card">
        <div className="cfg-card-title">Morning Intelligence Brief</div>
        <Row label="Morning Brief enabled" hint="Generate a Morning Intelligence Brief on schedule">
          <Toggle value={config.morningBriefEnabled} onChange={v => onChange({ morningBriefEnabled: v })} />
        </Row>
        {config.morningBriefEnabled && (
          <>
            <Row label="Generation time" hint="Time of day to generate the brief (24-hour, your local timezone)">
              <input
                type="time"
                className="cfg-text mono"
                style={{ width: 110 }}
                value={config.morningBriefTime}
                onChange={e => onChange({ morningBriefTime: e.target.value })}
              />
            </Row>
            <Row label="Active days" hint="Days on which the brief is generated">
              <div className="cfg-day-grid">
                {DAYS.map(d => (
                  <button
                    key={d}
                    className={`cfg-day-btn ${config.morningBriefDays.includes(d) ? 'on' : ''}`}
                    onClick={() => toggleDay(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </Row>
          </>
        )}
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">Story Filtering</div>
        <Row
          label="Minimum story confidence"
          hint="Stories below this confidence score are excluded from the Morning Brief"
        >
          <NumberInput
            value={config.minStoryConfidence}
            onChange={v => onChange({ minStoryConfidence: v })}
            min={0} max={90}
            unit="/ 100"
          />
        </Row>
        <Row
          label="Recent story window"
          hint="How many days back AFIE looks when gathering stories for the brief"
        >
          <NumberInput
            value={config.recentStoryWindowDays}
            onChange={v => onChange({ recentStoryWindowDays: v })}
            min={1} max={30}
            unit="days"
          />
        </Row>
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">Brief Depth</div>
        <Row
          label="Maximum monitoring items"
          hint="Maximum number of 'AFIE is monitoring' items shown in the brief"
        >
          <NumberInput
            value={config.maxMonitoringItems}
            onChange={v => onChange({ maxMonitoringItems: v })}
            min={3} max={20}
            unit="items"
          />
        </Row>
        <Row
          label="Maximum narrative risks"
          hint="Maximum number of narrative risk items shown in the brief"
        >
          <NumberInput
            value={config.maxNarrativeRisks}
            onChange={v => onChange({ maxNarrativeRisks: v })}
            min={2} max={12}
            unit="risks"
          />
        </Row>
      </div>
    </div>
  );
}

// ── Section: Engine ───────────────────────────────────────────────────────────

function EngineSection({ config, onChange }) {
  const intervalOptions = [
    { value: 5,  label: 'Every 5 minutes' },
    { value: 10, label: 'Every 10 minutes' },
    { value: 15, label: 'Every 15 minutes (default)' },
    { value: 30, label: 'Every 30 minutes' },
    { value: 60, label: 'Every hour' },
  ];

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="Engine"
        description="Operational settings for the V1 intelligence pipeline. These control how frequently AFIE collects intelligence, where it stores data, and system-level behaviour."
      />

      <div className="cfg-card">
        <div className="cfg-card-title">Collection</div>
        <Row label="Collection interval" hint="How frequently AFIE runs the full intelligence pipeline">
          <Select
            value={config.collectionIntervalMinutes}
            onChange={v => onChange({ collectionIntervalMinutes: Number(v) })}
            options={intervalOptions}
          />
        </Row>
        <Row
          label="Article age limit"
          hint="Articles older than this are ignored during collection"
        >
          <NumberInput
            value={config.maxArticleAgeHours}
            onChange={v => onChange({ maxArticleAgeHours: v })}
            min={12} max={168}
            unit="hours"
          />
        </Row>
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">Data Persistence</div>
        <Row label="Story store directory" hint="Where the engine persists AnalysedStory JSON files">
          <TextInput
            value={config.storeDirectory}
            onChange={v => onChange({ storeDirectory: v })}
            placeholder="./data/stories"
            mono
          />
        </Row>
        <Row label="Output directory" hint="Where latest.json is written after each pipeline run">
          <TextInput
            value={config.outputDirectory}
            onChange={v => onChange({ outputDirectory: v })}
            placeholder="./data/output"
            mono
          />
        </Row>
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">Workspace</div>
        <Row label="Default section on load" hint="Which section opens when you first open AFIE">
          <Select
            value={config.defaultSection}
            onChange={v => onChange({ defaultSection: v })}
            options={[
              { value: 'feed',     label: 'Intelligence Feed' },
              { value: 'brief',    label: 'Morning Brief' },
              { value: 'watch',    label: 'Watchlist' },
              { value: 'assets',   label: 'Asset Overview' },
              { value: 'settings', label: 'Settings' },
            ]}
          />
        </Row>
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">System Information</div>
        <div className="cfg-system-grid">
          <div className="cfg-sys-item"><span className="cfg-sys-label">Engine</span><span className="cfg-sys-val">V1.0 — Locked</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Narrative</span><span className="cfg-sys-val">V2A — Locked</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Sources</span><span className="cfg-sys-val">V2B — Locked</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Workspace</span><span className="cfg-sys-val">V2C — Locked</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Config</span><span className="cfg-sys-val">Operational — Active</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Output schema</span><span className="cfg-sys-val">AnalysedStory v1.0</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Brief schema</span><span className="cfg-sys-val">MorningBrief v1.0</span></div>
          <div className="cfg-sys-item"><span className="cfg-sys-label">Runtime</span><span className="cfg-sys-val">Node.js ≥ 18</span></div>
        </div>
      </div>

      <div className="cfg-card">
        <div className="cfg-card-title">Coming Soon</div>
        <div className="cfg-coming-list">
          <div className="cfg-coming-item"><span className="cfg-coming-icon">◉</span><span><strong>Notifications</strong> — Alerts for breaking stories and watchlist asset developments</span></div>
          <div className="cfg-coming-item"><span className="cfg-coming-icon">◉</span><span><strong>Appearance</strong> — Theme and display preferences</span></div>
          <div className="cfg-coming-item"><span className="cfg-coming-icon">◉</span><span><strong>Integrations</strong> — Trading journal and technical analysis connections</span></div>
        </div>
      </div>
    </div>
  );
}

// ── Section: Configuration Management ────────────────────────────────────────

const API_KEY_FIELDS = ['anthropicApiKey', 'openaiApiKey', 'googleApiKey', 'openrouterApiKey'];

function ConfigManagementSection({ config, onImport, onResetToDefaults }) {
  const [importError, setImportError]   = useState('');
  const [importSuccess, setImportSuccess] = useState('');
  const [includeKeys, setIncludeKeys]   = useState(false);

  // ── Export ──────────────────────────────────────────────────────────────────
  const handleExport = () => {
    const exportable = { ...config };
    if (!includeKeys) {
      API_KEY_FIELDS.forEach(k => delete exportable[k]);
    }
    const payload = JSON.stringify({ __afie_config: true, ...exportable }, null, 2);
    const date    = new Date().toISOString().slice(0, 10);
    const blob    = new Blob([payload], { type: 'application/json' });
    const url     = URL.createObjectURL(blob);
    const a       = document.createElement('a');
    a.href        = url;
    a.download    = `AFIE-Configuration-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Import ──────────────────────────────────────────────────────────────────
  const handleFileChange = (e) => {
    setImportError('');
    setImportSuccess('');
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed.__afie_config) {
          setImportError('This does not appear to be a valid AFIE configuration file.');
          return;
        }
        const confirmed = window.confirm(
          'Replace the current configuration with the imported file?\n\nThis will overwrite all current settings. You can revert by discarding unsaved changes.'
        );
        if (!confirmed) return;
        const { __afie_config, ...imported } = parsed;
        onImport(imported);
        setImportSuccess('Configuration imported. Review the changes and save to apply.');
      } catch {
        setImportError('The selected file could not be read. It may be corrupted or not a valid JSON file.');
      }
    };
    reader.readAsText(file);
    // Reset the input so the same file can be re-selected after an error
    e.target.value = '';
  };

  // ── Reset ───────────────────────────────────────────────────────────────────
  const handleReset = () => {
    const confirmed = window.confirm(
      'Reset all settings to their factory defaults?\n\nThis cannot be undone. Your current configuration will be replaced.'
    );
    if (confirmed) {
      onResetToDefaults();
      setImportSuccess('Configuration reset to defaults. Save to apply.');
      setImportError('');
    }
  };

  return (
    <div className="cfg-section-body">
      <SectionHeader
        title="Configuration"
        description="Export your current settings for backup or transfer, import a previously saved configuration, or restore all settings to their factory defaults."
      />

      {/* Export */}
      <div className="cfg-card">
        <div className="cfg-card-title">Export Configuration</div>
        <div className="cfg-card-sub">
          Download the current configuration as a JSON file. API keys are excluded by default.
        </div>
        <Row label="Include API keys in export" hint="Exported file will contain your API key values — keep it secure">
          <Toggle value={includeKeys} onChange={setIncludeKeys} />
        </Row>
        {includeKeys && (
          <div className="cfg-warning-box" style={{ marginBottom: 8 }}>
            ⚠ The exported file will contain your API keys in plain text. Do not share or commit this file.
          </div>
        )}
        <div style={{ marginTop: 12 }}>
          <button className="cfg-btn-primary" onClick={handleExport}>
            Export configuration
          </button>
        </div>
      </div>

      {/* Import */}
      <div className="cfg-card">
        <div className="cfg-card-title">Import Configuration</div>
        <div className="cfg-card-sub">
          Select a previously exported AFIE configuration file. You will be asked to confirm before
          any settings are replaced. Imported settings are staged — save to persist them.
        </div>
        <div style={{ marginTop: 4 }}>
          <label className="cfg-import-label">
            <span className="cfg-btn-ghost" style={{ display: 'inline-block', cursor: 'pointer' }}>
              Choose file…
            </span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
          </label>
        </div>
        {importError   && <div className="cfg-import-error">{importError}</div>}
        {importSuccess && <div className="cfg-import-success">{importSuccess}</div>}
      </div>

      {/* Reset */}
      <div className="cfg-card">
        <div className="cfg-card-title">Reset to Defaults</div>
        <div className="cfg-card-sub">
          Restore every setting to its factory default value. This replaces the entire configuration.
          Save to persist the reset.
        </div>
        <div style={{ marginTop: 4 }}>
          <button className="cfg-btn-ghost cfg-btn-danger" onClick={handleReset}>
            Reset to defaults
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Root Settings component ───────────────────────────────────────────────────

export function Settings({ onNav }) {
  const [activeSection, setActiveSection] = useState('watchlist');

  // Load from localStorage or use defaults
  const [config, setConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('afie_config');
      return saved ? { ...ENGINE_DEFAULTS, ...JSON.parse(saved) } : { ...ENGINE_DEFAULTS };
    } catch {
      return { ...ENGINE_DEFAULTS };
    }
  });
  const [saved, setSaved] = useState({ ...ENGINE_DEFAULTS });
  const dirty = JSON.stringify(config) !== JSON.stringify(saved);

  // On mount, fetch server-side settings so the AI provider dropdown
  // reflects the real active provider from admin-config, not just localStorage.
  useEffect(() => {
    const apiBase = import.meta.env.VITE_API_URL ?? '';
    fetch(`${apiBase}/api/settings`)
      .then(r => r.ok ? r.json() : null)
      .then(serverSettings => {
        if (serverSettings && typeof serverSettings === 'object') {
          setConfig(prev => ({ ...prev, ...serverSettings }));
          setSaved(prev => ({ ...prev, ...serverSettings }));
        }
      })
      .catch(() => { /* server not available — keep localStorage values */ });
  }, []);

  const handleChange = useCallback((patch) => {
    setConfig(prev => ({ ...prev, ...patch }));
  }, []);

  const handleSave = useCallback(async () => {
    try {
      localStorage.setItem('afie_config', JSON.stringify(config));
      setSaved({ ...config });
    } catch { /* storage unavailable */ }

    // Also persist to the API server so the engine reads the latest settings.
    // Fire-and-forget — a failure here does not block the UI save.
    try {
      const apiBase = import.meta.env.VITE_API_URL ?? '';
      await fetch(`${apiBase}/api/settings`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(config),
      });
    } catch {
      // API server not running — settings saved to localStorage only.
    }
  }, [config]);

  const handleReset = useCallback(() => {
    setConfig({ ...saved });
  }, [saved]);

  const handleImport = useCallback((imported) => {
    setConfig(prev => ({ ...prev, ...imported }));
  }, []);

  const handleResetToDefaults = useCallback(() => {
    setConfig({ ...ENGINE_DEFAULTS });
  }, []);

  const activeSection_ = SECTIONS.find(s => s.id === activeSection);

  return (
    <div className="settings-shell">
      {/* Left nav */}
      <div className="settings-nav">
        <div className="settings-nav-title">Configuration</div>
        {SECTIONS.map(s => (
          <button
            key={s.id}
            className={`settings-nav-item ${activeSection === s.id ? 'active' : ''}`}
            onClick={() => setActiveSection(s.id)}
          >
            <span className="sni-icon">{s.icon}</span>
            <span className="sni-label">{s.label}</span>
          </button>
        ))}
      </div>

      {/* Content area */}
      <div className="settings-content">
        {activeSection === 'watchlist'  && <WatchlistSection  config={config} onChange={handleChange} />}
        {activeSection === 'sources'    && <NewsSourcesSection config={config} onChange={handleChange} />}
        {activeSection === 'ai'         && <AISection          config={config} onChange={handleChange} />}
        {activeSection === 'enrichment' && <EnrichmentSection  config={config} onChange={handleChange} />}
        {activeSection === 'narrative'  && <NarrativeSection   config={config} onChange={handleChange} />}
        {activeSection === 'engine'     && <EngineSection       config={config} onChange={handleChange} />}
        {activeSection === 'config-mgmt' && <ConfigManagementSection config={config} onImport={handleImport} onResetToDefaults={handleResetToDefaults} />}

        <SaveBar dirty={dirty} onSave={handleSave} onReset={handleReset} />
      </div>
    </div>
  );
}

// ── Inline styles injected once ───────────────────────────────────────────────
// All values derived from the frontend's existing design tokens.
// No external CSS file needed — self-contained for clean integration.

const SETTINGS_CSS = `
  .settings-shell {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--bg-base);
  }

  /* ── Settings navigation ── */
  .settings-nav {
    width: 200px;
    min-width: 200px;
    background: var(--bg-surface);
    border-right: 1px solid var(--border);
    padding: 20px 0 16px;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .settings-nav-title {
    font-size: 9px;
    font-family: var(--font-display);
    font-weight: 600;
    letter-spacing: 0.15em;
    text-transform: uppercase;
    color: var(--text-muted);
    padding: 0 20px 12px;
  }
  .settings-nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 20px;
    cursor: pointer;
    border: none;
    background: none;
    color: var(--text-secondary);
    font-size: 13px;
    font-family: var(--font-body);
    text-align: left;
    width: 100%;
    border-left: 2px solid transparent;
    transition: background 0.12s, color 0.12s;
  }
  .settings-nav-item:hover { background: var(--bg-raised); color: var(--text-primary); }
  .settings-nav-item.active {
    background: var(--bg-raised);
    color: var(--text-primary);
    border-left-color: var(--accent);
  }
  .sni-icon { font-size: 14px; opacity: 0.7; width: 18px; text-align: center; }
  .settings-nav-item.active .sni-icon { opacity: 1; }
  .sni-label { font-size: 12px; }

  /* ── Content area ── */
  .settings-content {
    flex: 1;
    overflow-y: auto;
    padding: 0 0 80px;
  }

  /* ── Section body ── */
  .cfg-section-body {
    padding: 24px 28px;
    max-width: 760px;
  }
  .cfg-section-header { margin-bottom: 20px; }
  .cfg-section-title {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-primary);
    margin-bottom: 6px;
  }
  .cfg-section-desc {
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.6;
    max-width: 560px;
  }

  /* ── Card ── */
  .cfg-card {
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 16px 18px;
    margin-bottom: 12px;
  }
  .cfg-card-title {
    font-size: 10px;
    font-family: var(--font-display);
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
  }
  .cfg-card-sub {
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.55;
    margin-bottom: 12px;
  }

  /* ── Row ── */
  .cfg-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
  }
  .cfg-row:last-child { border-bottom: none; }
  .cfg-row-label { flex: 1; }
  .cfg-row-name { font-size: 13px; color: var(--text-primary); display: block; }
  .cfg-row-hint { font-size: 11px; color: var(--text-muted); margin-top: 2px; display: block; line-height: 1.4; }
  .cfg-row-control { flex-shrink: 0; display: flex; align-items: center; gap: 8px; }

  /* ── Toggle ── */
  .cfg-toggle {
    width: 36px; height: 20px;
    background: var(--border);
    border-radius: 10px;
    position: relative;
    cursor: pointer;
    border: none;
    transition: background 0.2s;
    flex-shrink: 0;
  }
  .cfg-toggle.on { background: var(--accent); }
  .cfg-toggle-thumb {
    position: absolute;
    top: 3px; left: 3px;
    width: 14px; height: 14px;
    background: white;
    border-radius: 50%;
    transition: left 0.2s;
  }
  .cfg-toggle.on .cfg-toggle-thumb { left: 19px; }

  /* ── Select ── */
  .cfg-select {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 12px;
    font-family: var(--font-body);
    padding: 5px 8px;
    min-width: 180px;
    cursor: pointer;
  }
  .cfg-select:focus { outline: 1px solid var(--accent); }

  /* ── Number input ── */
  .cfg-number-wrap { display: flex; align-items: center; gap: 6px; }
  .cfg-number {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 13px;
    font-family: var(--font-mono);
    padding: 5px 8px;
    width: 72px;
    text-align: right;
  }
  .cfg-number:focus { outline: 1px solid var(--accent); }
  .cfg-unit { font-size: 11px; color: var(--text-muted); white-space: nowrap; }

  /* ── Text input ── */
  .cfg-text {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 12px;
    font-family: var(--font-body);
    padding: 5px 8px;
    min-width: 220px;
  }
  .cfg-text.mono { font-family: var(--font-mono); font-size: 11px; }
  .cfg-text:focus { outline: 1px solid var(--accent); border-color: var(--accent); }

  /* ── API key input ── */
  .cfg-apikey-wrap { display: flex; flex-direction: column; gap: 4px; }
  .cfg-apikey-wrap > div:first-child { display: flex; gap: 6px; align-items: center; }
  .cfg-env-note { font-size: 10px; color: var(--text-muted); font-family: var(--font-mono); }
  .cfg-icon-btn { background: var(--bg-raised); border: 1px solid var(--border); border-radius: 4px; color: var(--text-muted); padding: 4px 8px; cursor: pointer; font-size: 12px; }

  /* ── Slider ── */
  .cfg-slider {
    -webkit-appearance: none;
    width: 90px; height: 3px;
    background: var(--border);
    border-radius: 2px;
    cursor: pointer;
  }
  .cfg-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px; height: 14px;
    background: var(--accent);
    border-radius: 50%;
    cursor: pointer;
  }
  .cfg-slider:disabled { opacity: 0.3; cursor: not-allowed; }
  .cfg-trust-wrap { display: flex; align-items: center; gap: 6px; }
  .cfg-trust-label { font-size: 10px; color: var(--text-muted); }
  .cfg-trust-val { font-size: 11px; font-family: var(--font-mono); color: var(--text-secondary); width: 28px; text-align: right; }

  /* ── Badges ── */
  .cfg-tier-badge {
    font-size: 9px; font-family: var(--font-mono);
    padding: 2px 6px; border-radius: 2px;
    text-transform: uppercase; letter-spacing: 0.05em;
  }
  .cfg-tier-badge.tier-1 { background: rgba(74,158,191,0.15); color: var(--accent); border: 1px solid var(--accent-dim); }
  .cfg-tier-badge.tier-2 { background: var(--bg-raised); color: var(--text-secondary); border: 1px solid var(--border); }
  .cfg-tier-badge.tier-3 { background: var(--bg-raised); color: var(--text-muted); border: 1px solid var(--border); }

  .cfg-status-badge {
    font-size: 9px; font-family: var(--font-mono);
    padding: 2px 6px; border-radius: 2px;
    text-transform: uppercase; letter-spacing: 0.05em;
  }
  .cfg-status-badge.active { background: rgba(74,158,191,0.15); color: var(--accent); border: 1px solid var(--accent-dim); }
  .cfg-status-badge.placeholder { background: var(--bg-raised); color: var(--text-muted); border: 1px solid var(--border); }

  /* ── Asset grid ── */
  .cfg-asset-group { margin-bottom: 16px; }
  .cfg-group-label {
    font-size: 9px; font-family: var(--font-display); font-weight: 600;
    letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-muted);
    margin-bottom: 8px;
  }
  .cfg-asset-grid { display: flex; flex-wrap: wrap; gap: 6px; }
  .cfg-asset-pill {
    display: flex; flex-direction: column; align-items: flex-start;
    padding: 7px 10px;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: 5px;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
    min-width: 88px;
  }
  .cfg-asset-pill:hover { border-color: var(--accent); }
  .cfg-asset-pill.on { background: var(--accent-dim); border-color: var(--accent); }
  .cfg-asset-sym { font-family: var(--font-mono); font-size: 11px; font-weight: 500; color: var(--text-primary); }
  .cfg-asset-name { font-size: 9px; color: var(--text-muted); margin-top: 2px; }
  .cfg-asset-pill.on .cfg-asset-sym { color: var(--accent); }

  /* ── News source rows ── */
  .cfg-source-group { margin-bottom: 16px; }
  .cfg-source-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
    gap: 12px;
    transition: opacity 0.15s;
  }
  .cfg-source-row:last-child { border-bottom: none; }
  .cfg-source-row.disabled { opacity: 0.45; }
  .cfg-source-left { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; }
  .cfg-source-right { display: flex; align-items: center; gap: 14px; flex-shrink: 0; }
  .cfg-source-info { display: flex; flex-direction: column; min-width: 0; }
  .cfg-source-name { font-size: 12px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cfg-source-meta { font-size: 10px; color: var(--text-muted); margin-top: 1px; }

  /* ── AI provider rows ── */
  .cfg-provider-row { padding: 12px 0; border-bottom: 1px solid var(--border); }
  .cfg-provider-row:last-child { border-bottom: none; }
  .cfg-provider-header { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; flex-wrap: wrap; }
  .cfg-provider-name { font-size: 13px; color: var(--text-primary); font-weight: 500; }
  .cfg-provider-model { font-size: 10px; font-family: var(--font-mono); color: var(--text-muted); margin-left: auto; }
  .cfg-api-note { font-size: 11px; color: var(--text-muted); line-height: 1.5; margin-bottom: 16px; }

  /* ── Day grid ── */
  .cfg-day-grid { display: flex; gap: 4px; }
  .cfg-day-btn {
    padding: 4px 8px;
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    font-size: 11px; font-family: var(--font-mono);
    color: var(--text-muted); cursor: pointer;
    transition: all 0.12s;
  }
  .cfg-day-btn.on { background: var(--accent-dim); border-color: var(--accent); color: var(--accent); }

  /* ── System grid ── */
  .cfg-system-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .cfg-sys-item { display: flex; align-items: baseline; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--border); }
  .cfg-sys-label { font-size: 11px; color: var(--text-muted); }
  .cfg-sys-val { font-size: 11px; font-family: var(--font-mono); color: var(--text-secondary); }

  /* ── Coming soon list ── */
  .cfg-coming-list { display: flex; flex-direction: column; gap: 8px; }
  .cfg-coming-item { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--text-muted); line-height: 1.5; }
  .cfg-coming-icon { flex-shrink: 0; opacity: 0.4; margin-top: 1px; }
  .cfg-coming-item strong { color: var(--text-secondary); }

  /* ── Info / warning boxes ── */
  .cfg-info-box {
    background: var(--fact-tint);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 10px 12px;
    font-size: 11px; color: var(--text-muted);
    line-height: 1.6; margin-top: 4px;
    display: flex; gap: 8px; align-items: flex-start;
  }
  .cfg-info-icon { flex-shrink: 0; color: var(--accent); margin-top: 1px; }
  .cfg-info-box code { font-family: var(--font-mono); color: var(--accent); font-size: 10px; }
  .cfg-warning-box {
    background: rgba(74,158,191,0.05);
    border: 1px solid var(--accent-dim);
    border-radius: 4px;
    padding: 10px 12px;
    font-size: 11px; color: var(--text-secondary);
    line-height: 1.6; margin-top: 8px;
  }
  .cfg-warning-box code { font-family: var(--font-mono); color: var(--accent); font-size: 10px; }

  /* ── Save bar ── */
  .cfg-save-bar {
    position: sticky; bottom: 0;
    background: var(--bg-surface);
    border-top: 1px solid var(--border);
    padding: 12px 28px;
    display: flex; align-items: center; gap: 10px;
  }
  .cfg-save-note { font-size: 11px; color: var(--text-muted); flex: 1; }
  .cfg-btn-ghost {
    padding: 6px 14px;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: 4px;
    font-size: 12px; color: var(--text-secondary); cursor: pointer;
    font-family: var(--font-body);
    transition: border-color 0.12s;
  }
  .cfg-btn-ghost:hover { border-color: var(--text-secondary); }
  .cfg-btn-primary {
    padding: 6px 16px;
    background: var(--accent);
    border: none;
    border-radius: 4px;
    font-size: 12px; color: #0E1117; cursor: pointer;
    font-weight: 500; font-family: var(--font-body);
    transition: opacity 0.12s;
  }
  .cfg-btn-primary:hover { opacity: 0.88; }

  /* ── Config management ── */
  .cfg-btn-danger { border-color: rgba(191,74,74,0.5); color: var(--text-secondary); }
  .cfg-btn-danger:hover { border-color: rgba(191,74,74,0.9); color: #bf4a4a; }
  .cfg-import-error {
    margin-top: 10px;
    padding: 8px 12px;
    background: rgba(191,74,74,0.08);
    border: 1px solid rgba(191,74,74,0.35);
    border-radius: 4px;
    font-size: 11px; color: #c97070; line-height: 1.5;
  }
  .cfg-import-success {
    margin-top: 10px;
    padding: 8px 12px;
    background: rgba(74,158,191,0.08);
    border: 1px solid var(--accent-dim);
    border-radius: 4px;
    font-size: 11px; color: var(--accent); line-height: 1.5;
  }

  /* ── Responsive ── */
  @media (max-width: 640px) {
    .settings-nav { display: none; }
    .cfg-section-body { padding: 16px; }
    .cfg-system-grid { grid-template-columns: 1fr; }
  }
`;

// Inject CSS once on module load
if (typeof document !== 'undefined' && !document.getElementById('afie-settings-css')) {
  const style = document.createElement('style');
  style.id = 'afie-settings-css';
  style.textContent = SETTINGS_CSS;
  document.head.appendChild(style);
}
