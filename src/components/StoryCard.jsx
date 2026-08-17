/**
 * AFIE Story Card
 *
 * Displays one AnalysedStory in the intelligence feed.
 * Provides enough information to judge relevance without opening the full story.
 *
 * Props:
 *   story        — AnalysedStory object
 *   onClick      — called with the full story object when the card is clicked
 *   onAssetClick — called with a symbol string when an asset badge is clicked
 */

import { StatusBadge, ConfidenceIndicator, AssetImpactBadge } from './Atoms.jsx';
import { timeAgo } from '../utils.js';

export function StoryCard({ story, onClick, onAssetClick }) {
  const isNew = story.isFirstVersion || story.versionNumber === 1;
  return (
    <div className={`story-card${isNew ? ' new-entry' : ''}`} onClick={() => onClick(story)}>
      <div className="card-header">
        <StatusBadge status={story.status} />
        <span className="card-title">{story.title}</span>
      </div>
      <p className="card-summary">{story.executiveSummary}</p>
      <div className="card-footer">
        <div className="card-assets">
          {story.affectedAssets.slice(0, 4).map(a => (
            <AssetImpactBadge key={a.symbol} asset={a} onClick={onAssetClick} />
          ))}
          {story.affectedAssets.length > 4 && (
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              +{story.affectedAssets.length - 4} more
            </span>
          )}
        </div>
        <div className="card-meta">
          <ConfidenceIndicator confidence={story.confidence} showLabel={false} />
          <span>{story.pass1.articleCount} sources</span>
          <span>{timeAgo(story.updatedAt)}</span>
          {story.versionNumber > 1 && <span>v{story.versionNumber}</span>}
        </div>
      </div>
    </div>
  );
}
