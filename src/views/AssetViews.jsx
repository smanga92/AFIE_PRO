/**
 * AFIE Asset Views
 *
 * Two views combined in one file because they share:
 *   - the same data shape (watchlist assets + stories)
 *   - the same ASSET_CATEGORIES lookup
 *   - the same routing context in App.jsx
 *   - a direct navigation relationship (Overview → Detail → back to Overview)
 *
 * Exported components:
 *   AssetOverview  — grid of watchlist asset cards showing active story counts
 *   AssetDetail    — single asset view showing all active stories and impact analysis
 *
 * Blueprint reference: §4.4 — Asset Detail Layout (Desktop)
 */

import { TOKENS } from '../tokens.js';
import { directionArrow } from '../utils.js';
import { Icons } from '../Icons.jsx';
import { StatusBadge, AssetImpactBadge } from '../components/Atoms.jsx';

// Extend this map as new assets are added to the watchlist
const ASSET_CATEGORIES = {
  XAUUSD: 'Commodity · Precious Metal',
  USDJPY: 'Forex · USD/JPY',
  NAS100: 'Index · US Tech',
  EURUSD: 'Forex · EUR/USD',
  BTCUSD: 'Crypto · Bitcoin',
  GBPUSD: 'Forex · GBP/USD',
  USDCNH: 'Forex · USD/CNH',
  USDCAD: 'Forex · USD/CAD',
  GBPJPY: 'Forex · GBP/JPY',
  SPX500: 'Index · US Large Cap',
  GER40:  'Index · German',
  US30:   'Index · US Blue Chip',
};

// ─── ASSET OVERVIEW ───────────────────────────────────────────────────────────

export function AssetOverview({ stories, watchlist, onAssetClick }) {
  const assetMap = {};
  watchlist.forEach(sym => { assetMap[sym] = []; });
  stories.forEach(story => {
    story.affectedAssets.forEach(a => {
      if (assetMap[a.symbol]) {
        assetMap[a.symbol].push({ ...a, storyTitle: story.title, storyId: story.id });
      }
    });
  });

  return (
    <div style={{ flex: 1, overflow: 'auto' }}>
      <div className="page-header">
        <div className="page-title">Asset Intelligence</div>
        <div className="page-heading">Asset Overview</div>
      </div>
      <div className="asset-grid">
        {watchlist.map(symbol => {
          const impacts = assetMap[symbol];
          const hasStories = impacts.length > 0;
          return (
            <div key={symbol} className="asset-card" onClick={() => onAssetClick(symbol)}>
              <div>
                <div className="asset-card-symbol">{symbol}</div>
                <div className="asset-card-category">{ASSET_CATEGORIES[symbol] || 'Asset'}</div>
              </div>
              <div className="asset-card-stories">
                {hasStories
                  ? <><span className="story-count">{impacts.length}</span> active {impacts.length === 1 ? 'story' : 'stories'}</>
                  : <span style={{ color: 'var(--text-muted)' }}>No active stories</span>
                }
              </div>
              {hasStories && (
                <div className="asset-card-directions">
                  {impacts.slice(0, 3).map((imp, i) => (
                    <AssetImpactBadge key={i} asset={imp} onClick={() => {}} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── ASSET DETAIL ─────────────────────────────────────────────────────────────

export function AssetDetail({ symbol, stories, onBack, onStoryClick }) {
  const impacts = [];
  stories.forEach(story => {
    story.affectedAssets.forEach(a => {
      if (a.symbol === symbol) impacts.push({ ...a, story });
    });
  });

  return (
    <div style={{ flex: 1, overflow: 'auto' }}>
      <div className="page-header">
        <button
          className="detail-back"
          onClick={onBack}
          style={{ paddingLeft: 0, paddingBottom: 10, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
        >
          <Icons.Back /> Assets
        </button>
        <div className="page-title">{ASSET_CATEGORIES[symbol] || 'Asset'}</div>
        <div className="page-heading">{symbol}</div>
      </div>

      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 900 }}>
        {impacts.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            No active stories currently affecting {symbol}.
          </div>
        ) : (
          <>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 9, fontWeight: 600, letterSpacing: '0.15em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              Active Stories ({impacts.length})
            </div>
            {impacts.map((imp, i) => {
              const dirColour = TOKENS.direction[imp.possibleDirection];
              const arrow = directionArrow(imp.possibleDirection);
              return (
                <div
                  key={i}
                  className="detail-section"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onStoryClick(imp.story)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                    <StatusBadge status={imp.story.status} />
                    <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', flex: 1 }}>{imp.story.title}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10 }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: dirColour }}>
                      {arrow} {imp.possibleDirection.replace(/_/g, ' ')}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: TOKENS.impact[imp.impactStrength] }}>
                      {imp.impactStrength} impact
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>
                      {imp.confidence}% confidence
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: imp.directionCaveats ? 8 : 0 }}>
                    {imp.reasoning}
                  </div>
                  {imp.directionCaveats && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      {imp.directionCaveats}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
