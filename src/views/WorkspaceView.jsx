/**
 * AFIE Decision Intelligence Workspace
 *
 * Migrated from AFIE-Workspace.html into a native React view.
 *
 * Layout: three-column shell — left brief panel, centre decision workspace,
 * right asset panel. Identical to the standalone HTML file in all behaviour,
 * structure, and design. No redesign. No new features.
 *
 * Props:
 *   stories  — array of AnalysedStory objects (from MOCK_STORIES / engine)
 *   brief    — morning brief object
 */

import { useState, useMemo } from 'react';
import { formatRelativeDate, timeAgo } from '../utils.js';

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

const SENT_LABELS = {
  risk_on:                 'Risk On',
  risk_off:                'Risk Off',
  mixed:                   'Mixed Environment',
  high_uncertainty:        'High Uncertainty',
  policy_dependent:        'Policy Dependent',
  awaiting_catalyst:       'Awaiting Catalyst',
  cautiously_constructive: 'Cautiously Constructive',
  cautiously_defensive:    'Cautiously Defensive',
};

const DIR_LABEL = {
  potentially_bullish: '▲ Potentially Bullish',
  potentially_bearish: '▼ Potentially Bearish',
  mixed:               '⇅ Mixed',
  minimal:             '─ Minimal',
};
const DIR_CLASS = {
  potentially_bullish: 'ws-ad-bull',
  potentially_bearish: 'ws-ad-bear',
  mixed:               'ws-ad-mix',
  minimal:             'ws-ad-min',
};
const IMPACT_LABEL = {
  high:   '●●● High Impact',
  medium: '●●○ Medium',
  low:    '●○○ Low Impact',
};

// ─── UTILITY (local) ──────────────────────────────────────────────────────────
// Date formatting is handled by formatRelativeDate from utils.js.
// Only confidence helpers are workspace-specific and remain here.

function confClass(c) {
  return c >= 65 ? 'ws-af-high' : c >= 45 ? 'ws-af-med' : 'ws-af-low';
}
function confColor(score) {
  return score >= 65 ? 'var(--ws-green)' : score >= 45 ? 'var(--ws-amber)' : 'var(--ws-t3)';
}
function confWord(score) {
  return score >= 75 ? 'High' : score >= 55 ? 'Moderate' : score >= 35 ? 'Low' : 'Insufficient';
}

// ─── CONFIDENCE ARC SVG ───────────────────────────────────────────────────────

function ConfidenceArc({ score }) {
  const R = 32, C = 40, circ = 2 * Math.PI * R;
  const cc     = confColor(score);
  const arcFill = (score / 100) * circ * 0.75;
  return (
    <svg width="80" height="80" viewBox="0 0 80 80" style={{ flexShrink: 0 }}>
      <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="5"
        strokeDasharray={`${circ * 0.75} ${circ * 0.25}`}
        strokeDashoffset={circ * 0.125} strokeLinecap="round" />
      <circle cx={C} cy={C} r={R} fill="none" stroke={cc} strokeWidth="5"
        strokeDasharray={`${arcFill} ${circ - arcFill + circ * 0.25}`}
        strokeDashoffset={circ * 0.125} strokeLinecap="round"
        style={{ filter: `drop-shadow(0 0 6px ${cc}44)` }} />
      <text x={C} y={C + 5} textAnchor="middle" fill={cc}
        fontSize="13" fontFamily="'IBM Plex Mono',monospace" fontWeight="500">
        {score}%
      </text>
    </svg>
  );
}

// ─── DISCLOSURE TOGGLE ────────────────────────────────────────────────────────

function DisclosureSection({ label, badge, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`ws-disc-toggle${open ? ' open' : ''}`} onClick={() => setOpen(o => !o)}>
        <span>
          {label}
          {badge != null && <span className="ws-cnt-badge">{badge}</span>}
        </span>
        <span className="ws-disc-arr">▼</span>
      </button>
      {open && (
        <div className="ws-disc-layer">
          {children}
        </div>
      )}
    </>
  );
}

// ─── LEFT PANEL: MORNING BRIEF ────────────────────────────────────────────────

function BriefPanel({ brief, stories, selectedId, onSelect }) {
  if (!brief) return (
    <aside className="ws-lp">
      <div className="ws-lp-head">
        <div className="ws-lp-eyebrow">Morning Brief</div>
        <div className="ws-lp-headline" style={{ color: 'var(--ws-t3)' }}>No brief available.</div>
      </div>
    </aside>
  );

  const sentClass = `ws-sent-badge ws-s-${brief.sentimentLabel}`;
  const sentLabel = SENT_LABELS[brief.sentimentLabel] || brief.sentimentLabel;
  const themes    = brief.macroNarrative?.dominantThemes || [];
  const narrative = brief.macroNarrative?.narrativeBody || '';
  const headline  = brief.executiveSummary?.headline || '';

  return (
    <aside className="ws-lp" aria-label="Morning Brief">
      <div className="ws-lp-head">
        <div className="ws-lp-eyebrow">Morning Brief</div>
        <div className={sentClass}>{sentLabel}</div>
        <div className="ws-lp-headline">{headline}</div>
      </div>
      <div className="ws-lp-scroll">
        <div className="ws-lp-sec-label">Macro Narrative</div>
        <div className="ws-lp-narrative">
          {narrative.slice(0, 280)}{narrative.length > 280 ? '…' : ''}
        </div>
        <div className="ws-lp-sec-label">Dominant Themes</div>
        <div>
          {themes.map((t, i) => (
            <span key={i} className={`ws-theme-tag${t.strength === 'dominant' ? ' dom' : ''}`}>
              {t.theme}
            </span>
          ))}
        </div>
        <div className="ws-lp-sec-label">Active Stories</div>
        <div>
          {stories.map(s => {
            const isNew = s.versionNumber === 1;
            return (
              <div
                key={s.id}
                className={`ws-story-row${selectedId === s.id ? ' sel' : ''}`}
                onClick={() => onSelect(s.id)}
              >
                <div className={`ws-s-dot ws-d-${s.status}`} />
                <div className="ws-story-row-title">{s.title}</div>
                <span className={isNew ? 'ws-cont-new' : 'ws-cont-ver'}>
                  {isNew ? 'NEW' : `v${s.versionNumber}`}
                </span>
                <div className="ws-story-row-conf">{s.confidence?.overallScore ?? '—'}%</div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

// ─── CENTRE: EMPTY STATE ──────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="ws-empty">
      <div className="ws-empty-ico">
        <svg viewBox="0 0 24 24" strokeWidth="1.5" stroke="var(--ws-cyan)" fill="none">
          <path strokeLinecap="round" strokeLinejoin="round"
            d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V19.5a2.25 2.25 0 002.25 2.25h.75" />
        </svg>
      </div>
      <div className="ws-empty-title">Select a story to understand</div>
      <div className="ws-empty-sub">
        AFIE's conclusions are ready. Choose a story from the left panel to see what it means,
        why AFIE reached that conclusion, and how confident it is.
      </div>
    </div>
  );
}

// ─── CENTRE: DECISION WORKSPACE ───────────────────────────────────────────────

function DecisionWorkspace({ story }) {
  if (!story) return <EmptyState />;

  const conf       = story.confidence || {};
  const score      = conf.overallScore ?? 0;
  const cc         = confColor(score);
  const d          = story.pass2?.detailedAnalysis || {};
  const facts      = story.pass1?.facts || [];
  const contras    = story.pass2?.contradictions || [];
  const watchPoints = story.pass2?.futureWatchPoints || [];
  const sources    = story.sources || [];
  const timeline   = story.timeline || [];

  const officialCount  = facts.filter(f => f.isOfficial).length;
  const officialNote   = officialCount > 0
    ? `${officialCount} fact${officialCount > 1 ? 's' : ''} confirmed by official source${officialCount > 1 ? 's' : ''}`
    : 'No official source confirmation yet';

  const sortedTimeline = [...timeline].sort((a, b) => new Date(a.date) - new Date(b.date));

  return (
    <div className="ws-ws">

      {/* ── Layer 0: Conclusion — always visible ── */}
      <div className="ws-conclusion">
        <div className="ws-c-eyebrow">AFIE Intelligence Assessment</div>
        <div className="ws-c-title">{story.title}</div>
        <div className="ws-c-summary">{story.executiveSummary}</div>
        <div className="ws-c-meta">
          <span className={`ws-status-chip ws-sc-${story.status}`}>
            {(story.status || '').replace(/_/g, ' ')}
          </span>
          <span className="ws-c-meta-dot">·</span>
          <span className="ws-c-meta-txt">{story.pass1?.articleCount ?? 0} sources</span>
          <span className="ws-c-meta-dot">·</span>
          <span className="ws-c-meta-txt">v{story.versionNumber}</span>
          <span className="ws-c-meta-dot">·</span>
          <span className="ws-c-meta-txt">{officialNote}</span>
        </div>
        <div className="ws-conf-arc-row">
          <ConfidenceArc score={score} />
          <div className="ws-conf-text">
            <div className="ws-conf-pct-row">
              <span className="ws-conf-pct" style={{ color: cc }}>{score}</span>
              <span className="ws-conf-word" style={{ color: cc }}>{confWord(score)} Confidence</span>
            </div>
            <div className="ws-conf-expl">{conf.explanation}</div>
          </div>
        </div>
      </div>

      {/* ── What changed ── */}
      {story.whatChangedSinceLastUpdate && (
        <div className="ws-changed-box">
          <div className="ws-changed-label">What Changed Since Last Update</div>
          <div className="ws-changed-text">{story.whatChangedSinceLastUpdate}</div>
        </div>
      )}

      {/* ── Layer 1: Why AFIE concluded this ── */}
      <DisclosureSection label="Why AFIE reached this conclusion">
        <div className="ws-dl-title">Analytical Reasoning</div>
        {d.whatHappened && (
          <div className="ws-dl-text">
            <span className="ws-tag-anal">ANALYSIS</span>{d.whatHappened}
          </div>
        )}
        {d.whyItMatters && (
          <div className="ws-dl-text">
            <span className="ws-tag-anal">WHY IT MATTERS</span>{d.whyItMatters}
          </div>
        )}
        {d.pricedInReasoning && (
          <div className="ws-dl-text">
            <span className={d.isProbablyPricedIn ? 'ws-tag-fact' : 'ws-tag-anal'}>
              {d.isProbablyPricedIn ? 'PRICED IN' : 'NOT PRICED IN'}
            </span>
            {d.pricedInReasoning}
          </div>
        )}
        {d.isLikelyToContinue && d.continuationReasoning && (
          <div className="ws-dl-text">
            <span className="ws-tag-anal">CONTINUING</span>{d.continuationReasoning}
          </div>
        )}
      </DisclosureSection>

      {/* ── Layer 2: Evidence ── */}
      <DisclosureSection label="Supporting evidence" badge={`${facts.length} fact${facts.length !== 1 ? 's' : ''}`}>
        <div className="ws-dl-title">Verified Facts</div>
        {facts.length === 0
          ? <div className="ws-dl-text" style={{ color: 'var(--ws-t3)' }}>No facts extracted for this story.</div>
          : facts.map(f => (
            <div key={f.id} className="ws-fact-row">
              <span className={f.isOfficial ? 'ws-tag-offic' : 'ws-tag-rep'} style={{ flexShrink: 0, marginTop: 2 }}>
                {f.isOfficial ? 'OFFICIAL' : 'REPORTED'}
              </span>
              <div className="ws-fact-body">
                <div className="ws-fact-text">{f.factText}</div>
                {f.isContested && (
                  <div className="ws-fact-contest">⚠ {f.contestNote || 'Sources disagree on this fact.'}</div>
                )}
              </div>
            </div>
          ))
        }
      </DisclosureSection>

      {/* ── Layer 3: Contradictions (only if present) ── */}
      {contras.length > 0 && (
        <DisclosureSection label="Contradicting evidence" badge={contras.length}>
          <div className="ws-dl-title">Where Analysts Disagree</div>
          {contras.map(c => (
            <div key={c.id} className="ws-contra-card">
              <div className="ws-contra-lbl">⚖ Analyst Disagreement</div>
              <div className="ws-contra-desc">{c.description}</div>
              <div className="ws-contra-pair">
                <div className="ws-contra-view">
                  <div className="ws-contra-src">{(c.perspectiveA?.sourceNames || []).join(', ')}</div>
                  <div className="ws-contra-pos">{c.perspectiveA?.position}</div>
                </div>
                <div className="ws-contra-view">
                  <div className="ws-contra-src">{(c.perspectiveB?.sourceNames || []).join(', ')}</div>
                  <div className="ws-contra-pos">{c.perspectiveB?.position}</div>
                </div>
              </div>
              {c.afieNote && <div className="ws-contra-note">{c.afieNote}</div>}
            </div>
          ))}
        </DisclosureSection>
      )}

      {/* ── Layer 4: Timeline ── */}
      <DisclosureSection
        label="Story timeline"
        badge={`${sortedTimeline.length} event${sortedTimeline.length !== 1 ? 's' : ''}`}
      >
        <div className="ws-dl-title">Chronological History</div>
        <ul className="ws-tl">
          {sortedTimeline.map(t => (
            <li key={t.entryId || t.date} className="ws-tl-item">
              <div className={`ws-tl-dot${t.isNew ? ' is-new' : ''}`} />
              <div>
                <div className="ws-tl-date">{formatRelativeDate(t.date)}</div>
                <div className="ws-tl-evt">
                  {t.isNew && <span className="ws-tl-new-tag">NEW</span>}
                  {t.eventText}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </DisclosureSection>

      {/* ── Layer 5: Watch points ── */}
      {watchPoints.length > 0 && (
        <DisclosureSection label="What AFIE is monitoring" badge={watchPoints.length}>
          <div className="ws-dl-title">AFIE Monitoring Items</div>
          {watchPoints.map((wp, i) => (
            <div key={i} className="ws-watch-item">
              <div className="ws-watch-sig ws-ws-high" />
              <div>
                <div className="ws-watch-event">{wp.event}</div>
                {wp.affectedAssets?.length > 0 && (
                  <div className="ws-watch-chips">
                    {wp.affectedAssets.map(a => (
                      <span key={a} className="ws-watch-chip">{a}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </DisclosureSection>
      )}

      {/* ── Layer 6: Sources ── */}
      <DisclosureSection label="Source articles" badge={sources.length}>
        <div className="ws-dl-title">Original Source Articles</div>
        <div className="ws-src-grid">
          {sources.map(src => (
            <a key={src.id} className="ws-src-card" href={src.url || '#'} target="_blank" rel="noopener noreferrer">
              <div className="ws-src-init">
                {(src.publisher || '?').slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="ws-src-pub">{src.publisher}</div>
                <div className="ws-src-title">{src.headline}</div>
                <div className="ws-src-ts">{formatRelativeDate(src.publishedAt)}</div>
              </div>
            </a>
          ))}
        </div>
        <div style={{ marginTop: 10, fontSize: 11, color: 'var(--ws-t3)', lineHeight: 1.5 }}>
          Every analytical conclusion is supported by the articles above. No information has been fabricated.
          Where uncertainty exists, it is explicitly stated.
        </div>
      </DisclosureSection>

    </div>
  );
}

// ─── RIGHT PANEL: ASSET INTELLIGENCE ─────────────────────────────────────────

function AssetPanel({ story }) {
  const [openAsset, setOpenAsset] = useState(null);

  const assets = story?.affectedAssets || [];

  function toggleAsset(sym) {
    setOpenAsset(prev => prev === sym ? null : sym);
  }

  return (
    <aside className="ws-rp" aria-label="Asset Intelligence">
      <div className="ws-rp-head">
        <span>Affected Assets</span>
        <span className="ws-rp-count">{assets.length} asset{assets.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="ws-rp-scroll">
        {assets.length === 0 ? (
          <div style={{ padding: '14px 4px', fontSize: 11, color: 'var(--ws-t3)', fontStyle: 'italic', lineHeight: 1.5 }}>
            No watchlist assets are directly affected by this story according to current intelligence.
          </div>
        ) : (
          assets.map(a => {
            const isOpen  = openAsset === a.symbol;
            const fillCls = confClass(a.confidence);
            return (
              <div
                key={a.symbol}
                className={`ws-a-card${isOpen ? ' open sel' : ''}`}
                onClick={() => toggleAsset(a.symbol)}
              >
                <div className="ws-a-top">
                  <span className="ws-a-sym">{a.symbol}</span>
                  <span className={`ws-a-dir ${DIR_CLASS[a.possibleDirection] || 'ws-ad-min'}`}>
                    {DIR_LABEL[a.possibleDirection] || a.possibleDirection}
                  </span>
                </div>
                <div className="ws-a-snippet">{(a.reasoning || '').slice(0, 110)}…</div>
                <div className="ws-a-tags">
                  <span className="ws-a-tag">{IMPACT_LABEL[a.impactStrength] || a.impactStrength}</span>
                  <span className="ws-a-tag">{a.confidence}% confidence</span>
                </div>
                <div className="ws-a-bar-row">
                  <div className="ws-a-track">
                    <div className={`ws-a-fill ${fillCls}`} style={{ width: `${a.confidence}%` }} />
                  </div>
                  <span className="ws-a-pct">{a.confidence}%</span>
                </div>
                {isOpen && (
                  <div className="ws-a-detail">
                    <div className="ws-a-dl">Full Reasoning</div>
                    <div className="ws-a-dt">{a.reasoning}</div>
                    {a.conditionsToStrengthenImpact && <>
                      <div className="ws-a-dl">What Would Strengthen This Impact</div>
                      <div className="ws-a-cond-item">
                        <span className="ws-a-cond-ico" style={{ color: 'var(--ws-green)' }}>▲</span>
                        <span>{a.conditionsToStrengthenImpact}</span>
                      </div>
                    </>}
                    {a.conditionsToWeakenImpact && <>
                      <div className="ws-a-dl">What Would Weaken This Impact</div>
                      <div className="ws-a-cond-item">
                        <span className="ws-a-cond-ico" style={{ color: 'var(--ws-red)' }}>▼</span>
                        <span>{a.conditionsToWeakenImpact}</span>
                      </div>
                    </>}
                    <div className="ws-a-assess">
                      <div className="ws-a-assess-lbl">AFIE Assessment</div>
                      <div className="ws-a-assess-txt">
                        AFIE assesses this as a {a.impactStrength}-strength impact scenario for {a.symbol}.
                        All directional assessments are probabilistic — not predictions. The user retains
                        full responsibility for all trading decisions.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <div className="ws-disclaimer">
        <strong>Disclaimer:</strong> AFIE provides market context only. No buy, sell, or hold signals
        are generated. All trading decisions remain with you.
      </div>
    </aside>
  );
}

// ─── ROOT VIEW ────────────────────────────────────────────────────────────────

export function WorkspaceView({ stories = [], brief = null, pipeline = null }) {
  const [selectedId, setSelectedId] = useState(stories[0]?.id ?? null);

  const selectedStory = useMemo(
    () => stories.find(s => s.id === selectedId) ?? null,
    [stories, selectedId]
  );

  const syncLabel = pipeline?.lastRunAt
    ? `Last sync: ${timeAgo(pipeline.lastRunAt)}`
    : 'Not yet synced';

  return (
    <div className="ws-shell">

      {/* Sync indicator bar */}
      <div className="ws-sync-bar">
        <span className="ws-sub-label">Decision Intelligence Workspace</span>
        <div className="ws-sync">
          <div className="ws-pulse" />
          <span>{syncLabel}</span>
        </div>
      </div>

      {/* Three-column layout */}
      <div className="ws-columns">
        <BriefPanel
          brief={brief}
          stories={stories}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        <main className="ws-cw" role="main">
          <DecisionWorkspace story={selectedStory} />
        </main>

        <AssetPanel story={selectedStory} />
      </div>

    </div>
  );
}
