/**
 * AFIE Story Detail
 *
 * Full-screen view for a single AnalysedStory.
 * Implements the five-tab structure specified in the blueprint:
 *   Overview · Facts · Analysis · Sources · Timeline
 *
 * The tab components (OverviewTab, FactsTab, AnalysisTab, SourcesTab, TimelineTab)
 * are private to this file — they are internal implementation of StoryDetail,
 * not reusable components, so they are not exported.
 *
 * Props:
 *   story        — AnalysedStory object
 *   onBack       — called when the user returns to the feed
 *   onAssetClick — called with a symbol string when an asset is clicked
 */

import { useState } from 'react';
import { TOKENS } from '../tokens.js';
import { timeAgo, formatDate, directionArrow } from '../utils.js';
import { Icons } from '../Icons.jsx';
import { StatusBadge, ConfidenceIndicator } from './Atoms.jsx';

// ─── STORY DETAIL SHELL ───────────────────────────────────────────────────────

export function StoryDetail({ story, onBack, onAssetClick }) {
  const [activeTab, setActiveTab] = useState('overview');
  const tabs = ['overview', 'facts', 'analysis', 'sources', 'timeline'];

  return (
    <div className="story-detail">
      <div className="detail-header">
        <div className="detail-back" onClick={onBack}>
          <Icons.Back /> Feed
        </div>
        <div className="detail-title-row">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <StatusBadge status={story.status} />
            <span className="detail-title">{story.title}</span>
          </div>
          <div className="detail-meta-row">
            <ConfidenceIndicator confidence={story.confidence} />
            <span className="detail-meta-item">Updated <strong>{timeAgo(story.updatedAt)}</strong></span>
            <span className="detail-meta-item">Version <strong>{story.versionNumber}</strong></span>
            <span className="detail-meta-item"><strong>{story.pass1.articleCount}</strong> sources</span>
            <span className="detail-meta-item" style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>
              {story.metadata?.aiModelUsed}
            </span>
          </div>
        </div>
        <div className="detail-tabs">
          {tabs.map(t => (
            <button key={t} className={`detail-tab${activeTab === t ? ' active' : ''}`} onClick={() => setActiveTab(t)}>
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="detail-body">
        {activeTab === 'overview'  && <OverviewTab  story={story} onAssetClick={onAssetClick} />}
        {activeTab === 'facts'     && <FactsTab     story={story} />}
        {activeTab === 'analysis'  && <AnalysisTab  story={story} />}
        {activeTab === 'sources'   && <SourcesTab   story={story} />}
        {activeTab === 'timeline'  && <TimelineTab  story={story} />}
      </div>
    </div>
  );
}

// ─── OVERVIEW TAB ─────────────────────────────────────────────────────────────

function OverviewTab({ story, onAssetClick }) {
  return (
    <div className="overview-grid">
      <div className="overview-main">
        <div className="detail-section">
          <div className="detail-section-label">Executive Summary</div>
          <div className="detail-section-text">{story.executiveSummary}</div>
        </div>

        {story.whatChangedSinceLastUpdate && (
          <div className="what-changed">
            <div className="what-changed-label">What Changed — v{story.versionNumber - 1} → v{story.versionNumber}</div>
            <div className="what-changed-text">{story.whatChangedSinceLastUpdate}</div>
          </div>
        )}

        <div className="detail-section">
          <div className="detail-section-label">Story Status</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <StatusBadge status={story.status} />
          </div>
          {story.statusReason && (
            <div className="detail-section-text" style={{ marginTop: 8, fontSize: 12 }}>{story.statusReason}</div>
          )}
        </div>
      </div>

      <div className="overview-side">
        <div className="detail-section">
          <div className="detail-section-label">Affected Assets</div>
          <div className="affected-assets-list">
            {story.affectedAssets.map(a => {
              const dirColour = TOKENS.direction[a.possibleDirection];
              const arrow = directionArrow(a.possibleDirection);
              return (
                <div key={a.symbol} className="affected-asset-row" onClick={() => onAssetClick?.(a.symbol)}>
                  <span className="aa-symbol">{a.symbol}</span>
                  <span className="aa-impact" style={{ color: TOKENS.impact[a.impactStrength] }}>
                    {a.impactStrength.toUpperCase()}
                  </span>
                  <span className="aa-dir" style={{ color: dirColour }}>{arrow}</span>
                  <span className="aa-conf">{a.confidence}%</span>
                </div>
              );
            })}
          </div>
        </div>

        {story.pass2.futureWatchPoints?.length > 0 && (
          <div className="detail-section">
            <div className="detail-section-label">Watch Points</div>
            <div className="watch-points">
              {story.pass2.futureWatchPoints.map((wp, i) => (
                <div key={i} className="watch-point">
                  <div className="wp-event">{wp.event}</div>
                  {wp.expectedDate && <div className="wp-date">{wp.expectedDate}</div>}
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6, lineHeight: 1.5 }}>{wp.significance}</div>
                  <div className="wp-assets">
                    {wp.affectedAssets?.map(s => <span key={s} className="wp-asset">{s}</span>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="detail-section" style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', lineHeight: 1.8 }}>
          <div className="detail-section-label">Evidence</div>
          <div>Sources: <strong style={{ color: 'var(--text-secondary)' }}>{story.pass1.articleCount}</strong></div>
          <div>Publishers: <strong style={{ color: 'var(--text-secondary)' }}>{story.pass1.publishersSeen.length}</strong></div>
          <div style={{ marginTop: 8, fontSize: 10 }}>{story.pass1.publishersSeen.join(' · ')}</div>
        </div>
      </div>
    </div>
  );
}

// ─── FACTS TAB ────────────────────────────────────────────────────────────────

function FactsTab({ story }) {
  const facts = story.pass1.facts || [];
  return (
    <div>
      <div className="fact-panel-notice">
        VERIFIED FACTS — Pass 1 output. These statements are sourced directly from published articles.
        They contain no AI interpretation. Contested facts are flagged.
      </div>
      {facts.map(f => (
        <div key={f.id} className={`fact-item ${f.isOfficial ? 'official' : ''} ${f.isContested ? 'contested' : ''}`}>
          <div className="fact-id">{f.id}</div>
          <div className="fact-category">{f.category.replace(/_/g, ' ')}</div>
          <div className="fact-text">{f.factText}</div>
          <div className="fact-badges">
            {f.isOfficial && (
              <span className="fact-badge official">Official — {f.officialBody}</span>
            )}
            {f.isContested && (
              <span className="fact-badge contested">⚠ Contested</span>
            )}
          </div>
          {f.isContested && f.contestNote && (
            <div className="fact-contest-note">{f.contestNote}</div>
          )}
          {f.dateReported && (
            <div className="fact-sources">Reported: {formatDate(f.dateReported)}</div>
          )}
        </div>
      ))}
      {facts.length === 0 && (
        <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No facts extracted for this story.</div>
      )}
    </div>
  );
}

// ─── ANALYSIS TAB ─────────────────────────────────────────────────────────────

function AnalysisTab({ story }) {
  const a = story.pass2.detailedAnalysis;
  const contradictions = story.pass2.contradictions || [];

  const boolFlag = (val) => {
    if (val === true)  return <span className="flag-value yes">Yes</span>;
    if (val === false) return <span className="flag-value no">No</span>;
    return <span className="flag-value na">Unknown</span>;
  };

  return (
    <div>
      <div className="analysis-notice">
        AI MARKET ANALYSIS — Pass 2 output. This analysis was generated by{' '}
        <strong style={{ color: 'var(--text-secondary)' }}>{story.metadata?.aiModelUsed || 'AFIE Reasoning Engine'}</strong>{' '}
        from the verified facts above. It is interpretation, not fact.
      </div>

      <div className="analysis-section">
        <div className="detail-section-label">What Happened</div>
        <div className="detail-section-text">{a.whatHappened}</div>
      </div>

      <div className="analysis-section">
        <div className="detail-section-label">Why It Matters</div>
        <div className="detail-section-text">{a.whyItMatters}</div>
      </div>

      <div className="analysis-section">
        <div className="detail-section-label">Announced By</div>
        <div className="detail-section-text" style={{ marginBottom: 12 }}>{a.whoAnnounced}</div>
        <div className="analysis-flag-row">
          <span className="analysis-flag"><span className="flag-label">Official</span>{boolFlag(a.isOfficialAnnouncement)}</span>
          <span className="analysis-flag"><span className="flag-label">Proposal Only</span>{boolFlag(a.isProposalOnly)}</span>
          <span className="analysis-flag"><span className="flag-label">Market Expected</span>{boolFlag(a.wasMarketExpecting)}</span>
          <span className="analysis-flag"><span className="flag-label">Market Surprise</span>{boolFlag(a.didMarketSurprise)}</span>
          <span className="analysis-flag"><span className="flag-label">Priced In</span>{boolFlag(a.isProbablyPricedIn)}</span>
          <span className="analysis-flag"><span className="flag-label">Likely Continues</span>{boolFlag(a.isLikelyToContinue)}</span>
        </div>
      </div>

      {story.affectedAssets.map(asset => (
        <div key={asset.symbol} className="analysis-section">
          <div className="detail-section-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 500 }}>{asset.symbol}</span>
            <span style={{ color: TOKENS.direction[asset.possibleDirection] }}>{directionArrow(asset.possibleDirection)}</span>
            <span style={{ color: TOKENS.impact[asset.impactStrength], fontSize: 9, textTransform: 'uppercase' }}>{asset.impactStrength} impact</span>
            <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>{asset.confidence}% confidence</span>
          </div>
          <div className="detail-section-text" style={{ marginBottom: 8 }}>{asset.reasoning}</div>
          {asset.directionCaveats && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-raised)', padding: '8px 10px', borderRadius: 3, marginBottom: 6, lineHeight: 1.6 }}>
              <strong style={{ color: 'var(--text-secondary)' }}>Caveats: </strong>{asset.directionCaveats}
            </div>
          )}
          {asset.conditionsToStrengthenImpact && (
            <div style={{ fontSize: 11, color: '#4DAA7A', background: '#0A2018', padding: '6px 10px', borderRadius: 3, marginBottom: 4, lineHeight: 1.6 }}>
              <strong>Strengthens if: </strong>{asset.conditionsToStrengthenImpact}
            </div>
          )}
          {asset.conditionsToWeakenImpact && (
            <div style={{ fontSize: 11, color: '#D4993A', background: '#2D1F06', padding: '6px 10px', borderRadius: 3, lineHeight: 1.6 }}>
              <strong>Weakens if: </strong>{asset.conditionsToWeakenImpact}
            </div>
          )}
        </div>
      ))}

      {contradictions.length > 0 && (
        <>
          <div style={{ marginTop: 24, marginBottom: 12 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 9, fontWeight: 600, letterSpacing: '0.15em', textTransform: 'uppercase', color: '#E87B5F', marginBottom: 8 }}>
              Analyst Disagreements ({contradictions.length})
            </div>
          </div>
          {contradictions.map(c => (
            <div key={c.id} className="contradiction-item">
              <div className="contradiction-desc">{c.description}</div>
              <div className="perspective-grid">
                <div className="perspective">
                  <div className="perspective-label">Perspective A</div>
                  <div className="perspective-position">{c.perspectiveA?.position}</div>
                  <div className="perspective-sources">{c.perspectiveA?.sourceNames?.join(', ')}</div>
                </div>
                <div className="perspective">
                  <div className="perspective-label">Perspective B</div>
                  <div className="perspective-position">{c.perspectiveB?.position}</div>
                  <div className="perspective-sources">{c.perspectiveB?.sourceNames?.join(', ')}</div>
                </div>
              </div>
              <div className="afie-note">AFIE: {c.afieNote}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ─── SOURCES TAB ──────────────────────────────────────────────────────────────

const TIER_LABELS = ['', 'Official Source', 'Established Publisher', 'Industry Press', 'General News', 'Unverified'];

function SourcesTab({ story }) {
  const sources = story.sources || [];
  return (
    <div>
      {sources.map(src => {
        const tierClass = `tier-${Math.min(src.reliabilityTier, 4)}`;
        return (
          <div key={src.id} className="source-item">
            <div className={`source-tier ${tierClass}`} title={TIER_LABELS[src.reliabilityTier]}>
              T{src.reliabilityTier}
            </div>
            <div className="source-body">
              <div className="source-headline">
                {src.url
                  ? <a href={src.url} target="_blank" rel="noopener noreferrer">{src.headline}</a>
                  : src.headline
                }
                {src.isAddedInCurrentVersion && <span className="source-new-badge" style={{ marginLeft: 8 }}>New</span>}
              </div>
              <div className="source-meta">
                <span className="source-publisher">{src.publisher}</span>
                {src.author && <span>{src.author}</span>}
                <span>{formatDate(src.publishedAt)}</span>
                {src.contributedFacts?.length > 0 && (
                  <span>{src.contributedFacts.length} fact{src.contributedFacts.length !== 1 ? 's' : ''}</span>
                )}
                <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)' }}>{TIER_LABELS[src.reliabilityTier]}</span>
              </div>
            </div>
          </div>
        );
      })}
      {sources.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No sources recorded.</div>}
    </div>
  );
}

// ─── TIMELINE TAB ─────────────────────────────────────────────────────────────

function TimelineTab({ story }) {
  const entries = [...(story.timeline || [])].reverse();
  return (
    <div className="timeline-list">
      {entries.map((entry, i) => (
        <div key={entry.entryId} className="timeline-entry">
          <div className="timeline-spine">
            <div className={`timeline-dot ${entry.isNew ? 'new' : ''}`} />
            {i < entries.length - 1 && <div className="timeline-line" />}
          </div>
          <div className="timeline-content">
            <div>
              <span className="timeline-type">{entry.type.replace(/_/g, ' ')}</span>
              {entry.isNew && <span className="timeline-new-tag">New</span>}
            </div>
            <div className="timeline-date">{formatDate(entry.date)}</div>
            <div className="timeline-text">{entry.eventText}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
