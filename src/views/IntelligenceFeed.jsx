/**
 * AFIE Intelligence Feed
 *
 * The primary dashboard view. Answers the question:
 * "What is the current state of the market?"
 *
 * Implements the three-panel desktop layout:
 *   Feed panel (story cards, sorted by urgency) + Context panel (aggregate status)
 *
 * Blueprint reference: §4.2 — The Intelligence Feed Layout (Desktop Primary)
 * Dashboard philosophy: §3B — The Dashboard is Not a News Page
 *
 * Props:
 *   stories      — AnalysedStory[]
 *   watchlist    — string[] of watched symbols
 *   pipeline     — pipeline status object
 *   onStoryClick — called with a story object when a card is clicked
 *   onAssetClick — called with a symbol string when an asset badge is clicked
 */

import { useState } from 'react';
import { StoryCard } from '../components/StoryCard.jsx';
import { timeAgo } from '../utils.js';

const STATUS_ORDER = [
  'breaking', 'developing', 'awaiting_decision', 'negotiation',
  'proposal', 'confirmed', 'implemented', 'continuation',
  'resolved', 'cancelled', 'unknown',
];

export function IntelligenceFeed({ stories, watchlist, pipeline, onStoryClick, onAssetClick }) {
  const [filter, setFilter] = useState('all');

  const filtered = stories
    .filter(s => {
      if (filter === 'all')       return true;
      if (filter === 'breaking')  return ['breaking', 'developing'].includes(s.status);
      if (filter === 'confirmed') return ['confirmed', 'implemented'].includes(s.status);
      return true;
    })
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));

  const breaking = stories.filter(s => ['breaking', 'developing'].includes(s.status)).length;

  // Build per-symbol story count for the context panel
  const assetStories = {};
  stories.forEach(story => {
    story.affectedAssets.forEach(a => {
      assetStories[a.symbol] = (assetStories[a.symbol] || 0) + 1;
    });
  });

  return (
    <div className="content-area">
      {/* ── FEED PANEL ── */}
      <div className="feed-panel">
        <div className="feed-header">
          <div className="feed-title">Intelligence Feed</div>
          <div className="feed-filters">
            {[['all', 'All Stories'], ['breaking', 'Active'], ['confirmed', 'Confirmed']].map(([val, lbl]) => (
              <button
                key={val}
                className={`feed-filter-btn${filter === val ? ' active' : ''}`}
                onClick={() => setFilter(val)}
              >
                {lbl}
                {val === 'breaking' && breaking > 0 && (
                  <span style={{ marginLeft: 5, fontSize: 9, background: '#C84B31', color: 'white', borderRadius: 2, padding: '1px 4px', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    {breaking}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="feed-body">
          {filtered.length === 0 ? (
            <div className="empty-feed">
              <div className="empty-icon">◎</div>
              <div className="empty-text">No stories match the current filter. All stories will appear here as AFIE processes them.</div>
            </div>
          ) : filtered.map(story => (
            <StoryCard
              key={story.id}
              story={story}
              onClick={onStoryClick}
              onAssetClick={onAssetClick}
            />
          ))}
        </div>
      </div>

      {/* ── CONTEXT PANEL ── */}
      <div className="context-panel">
        <div className="context-section">
          <div className="context-label">Active Stories</div>
          <div className="context-stat-row">
            <span className="context-stat-label">Total</span>
            <span className="context-stat-value">{stories.length}</span>
          </div>
          <div className="context-stat-row">
            <span className="context-stat-label">Breaking / Developing</span>
            <span className={`context-stat-value${breaking > 0 ? ' alert' : ''}`}>{breaking}</span>
          </div>
          <div className="context-stat-row">
            <span className="context-stat-label">Confirmed</span>
            <span className="context-stat-value">{stories.filter(s => s.status === 'confirmed').length}</span>
          </div>
          <div className="context-stat-row">
            <span className="context-stat-label">Resolved</span>
            <span className="context-stat-value">{stories.filter(s => s.status === 'resolved').length}</span>
          </div>
        </div>

        <div className="context-section">
          <div className="context-label">Watchlist Impact</div>
          {watchlist.map(symbol => {
            const count = assetStories[symbol] || 0;
            return (
              <div key={symbol} className="watchlist-impact-row">
                <span className="wl-dot" style={{ background: count > 0 ? 'var(--accent)' : 'var(--border)' }} />
                <span className="wl-symbol">{symbol}</span>
                <span className={`wl-count${count > 0 ? ' has-stories' : ''}`}>
                  {count > 0 ? `${count} stor${count === 1 ? 'y' : 'ies'}` : '—'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="context-section">
          <div className="context-label">Last Pipeline Run</div>
          <div className="pipeline-info">
            <div><span className="pipeline-run-time">{timeAgo(pipeline?.lastRunAt)}</span></div>
            <div>{pipeline?.fkosLastRun ?? '—'} FKOs processed</div>
            <div>Next run in <span className="pipeline-run-time">{pipeline?.nextRunIn ?? '—'}m</span></div>
          </div>
        </div>

        <div className="context-section" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', lineHeight: 1.8 }}>
          <div className="context-label">Engine</div>
          <div>v{pipeline?.engineVersion ?? '1.0'}</div>
          <div style={{ marginTop: 4 }}>
            <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: pipeline ? '#4DAA7A' : '#4A5A72', marginRight: 5, verticalAlign: 'middle' }} />
            {pipeline ? 'Live' : 'Connecting'}
          </div>
        </div>
      </div>
    </div>
  );
}
