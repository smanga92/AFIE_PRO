/**
 * AFIE Atomic Components
 *
 * The smallest reusable display units in the component hierarchy.
 * Each renders a single piece of data from the AnalysedStory schema.
 * Used by StoryCard, StoryDetail, IntelligenceFeed, AssetViews, and Navigation.
 *
 * Components:
 *   StatusBadge         — story lifecycle state (breaking / developing / confirmed …)
 *   ConfidenceIndicator — information quality score with segmented bar
 *   AssetImpactBadge    — symbol + direction arrow + impact strength bar
 */

import { TOKENS } from '../tokens.js';
import { statusLabel, directionArrow } from '../utils.js';

// ─── STATUS BADGE ─────────────────────────────────────────────────────────────

export function StatusBadge({ status }) {
  const s = TOKENS.status[status] || TOKENS.status.unknown;
  return (
    <span className="status-badge" style={{ background: s.bg, color: s.text, borderColor: s.border }}>
      {statusLabel(status)}
    </span>
  );
}

// ─── CONFIDENCE INDICATOR ─────────────────────────────────────────────────────

export function ConfidenceIndicator({ confidence, showLabel = true }) {
  const { overallScore, label } = confidence;
  const colour = TOKENS.confidence[label] || TOKENS.confidence.medium;
  const segments = 5;
  const filled = Math.round((overallScore / 100) * segments);
  return (
    <span className="confidence-indicator" style={{ color: colour }}>
      <span className="confidence-score" title={confidence.explanation}>{overallScore}</span>
      <span className="confidence-segments">
        {Array.from({ length: segments }, (_, i) => (
          <span key={i} className={`confidence-seg ${i < filled ? 'filled' : ''}`} />
        ))}
      </span>
      {showLabel && <span className="confidence-label">{label.replace(/_/g, ' ')}</span>}
    </span>
  );
}

// ─── ASSET IMPACT BADGE ───────────────────────────────────────────────────────

export function AssetImpactBadge({ asset, onClick }) {
  const dirColour = TOKENS.direction[asset.possibleDirection] || TOKENS.text.muted;
  const bars = { high: 3, medium: 2, low: 1 }[asset.impactStrength] || 1;
  const arrow = directionArrow(asset.possibleDirection);
  return (
    <span
      className="asset-badge"
      onClick={e => { e.stopPropagation(); onClick?.(asset.symbol); }}
      title={`${asset.symbol}: ${asset.possibleDirection} (${asset.impactStrength} impact, ${asset.confidence}% confidence)`}
    >
      <span className="ab-symbol">{asset.symbol}</span>
      <span className="ab-dir" style={{ color: dirColour }}>{arrow}</span>
      <span className="ab-bars" style={{ color: dirColour }}>
        {[1, 2, 3].map(n => <span key={n} className={`ab-bar ${n <= bars ? 'filled' : ''}`} />)}
      </span>
    </span>
  );
}
