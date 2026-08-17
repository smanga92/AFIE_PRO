/**
 * AFIE MorningBrief
 *
 * Renders the structured brief produced by MorningBriefGenerator.js.
 *
 * Brief schema (from server/engine/MorningBriefGenerator.js):
 *   sentimentLabel, executiveSummary, macroNarrative,
 *   marketExpectations, storiesBeingMonitored, assetSentiment,
 *   generatedAt, storyCount
 */

import { useState } from 'react';

// ── Sentiment colours ─────────────────────────────────────────────────────────

const SENTIMENT_STYLES = {
  risk_on:                 { label: 'Risk On',                color: '#4DAA7A' },
  risk_off:                { label: 'Risk Off',               color: '#C84B31' },
  mixed:                   { label: 'Mixed',                  color: '#C8943B' },
  high_uncertainty:        { label: 'High Uncertainty',       color: '#9B59B6' },
  policy_dependent:        { label: 'Policy Dependent',       color: '#5B8DB8' },
  awaiting_catalyst:       { label: 'Awaiting Catalyst',      color: '#7F8C8D' },
  cautiously_constructive: { label: 'Cautiously Constructive', color: '#4DAA7A' },
  cautiously_defensive:    { label: 'Cautiously Defensive',   color: '#C84B31' },
};

const SEVERITY_COLOR = { high: '#C84B31', medium: '#C8943B', low: '#4DAA7A' };
const STRENGTH_COLOR  = { dominant: '#C84B31', significant: '#C8943B', moderate: '#4DAA7A', minor: '#7F8C8D' };

// ── Sub-components ────────────────────────────────────────────────────────────

function SentimentBadge({ label }) {
  const style = SENTIMENT_STYLES[label] || { label: label ?? 'Unknown', color: '#7F8C8D' };
  return (
    <span style={{
      display:       'inline-block',
      padding:       '3px 10px',
      borderRadius:  2,
      fontSize:      10,
      fontFamily:    'var(--font-mono)',
      fontWeight:    700,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
      color:         style.color,
      border:        `1px solid ${style.color}`,
      background:    `${style.color}18`,
    }}>
      {style.label}
    </span>
  );
}

function SectionHeading({ children }) {
  return (
    <div style={{
      fontSize:      10,
      fontFamily:    'var(--font-mono)',
      fontWeight:    700,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color:         'var(--text-muted)',
      marginBottom:  12,
      paddingBottom: 6,
      borderBottom:  '1px solid var(--border)',
    }}>
      {children}
    </div>
  );
}

function Card({ children, style = {} }) {
  return (
    <div style={{
      background:   'var(--surface-2, var(--surface))',
      border:       '1px solid var(--border)',
      borderRadius: 4,
      padding:      20,
      marginBottom: 16,
      ...style,
    }}>
      {children}
    </div>
  );
}

function Pill({ children, color }) {
  return (
    <span style={{
      display:       'inline-block',
      padding:       '2px 8px',
      fontSize:      10,
      fontFamily:    'var(--font-mono)',
      letterSpacing: '0.06em',
      borderRadius:  2,
      color,
      border:        `1px solid ${color}`,
      background:    `${color}14`,
      marginRight:   4,
      marginBottom:  4,
    }}>
      {children}
    </span>
  );
}

// ── Section components ────────────────────────────────────────────────────────

function ExecutiveSummary({ data, sentimentLabel }) {
  return (
    <Card style={{ borderLeft: `3px solid ${SENTIMENT_STYLES[sentimentLabel]?.color ?? 'var(--accent)'}` }}>
      <SectionHeading>Executive Summary</SectionHeading>
      <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 12, lineHeight: 1.4 }}>
        {data.headline || 'No headline generated.'}
      </div>
      {data.keyThemes?.length > 0 && (
        <div>
          {data.keyThemes.map((t, i) => <Pill key={i} color="var(--accent)">{t}</Pill>)}
        </div>
      )}
    </Card>
  );
}

function MacroNarrative({ data }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <Card>
      <SectionHeading>
        <span style={{ cursor: 'pointer' }} onClick={() => setExpanded(e => !e)}>
          Macro Narrative {expanded ? '▾' : '▸'}
        </span>
      </SectionHeading>

      {expanded && (
        <>
          {data.narrativeBody && (
            <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: 16 }}>
              {data.narrativeBody.split('\n').map((p, i) => p.trim() && <p key={i} style={{ marginBottom: 8 }}>{p}</p>)}
            </div>
          )}

          {data.dominantThemes?.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Dominant Themes</div>
              {data.dominantThemes.map((t, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 8, padding: '8px 12px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 3 }}>
                  <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: STRENGTH_COLOR[t.strength] ?? '#7F8C8D', textTransform: 'uppercase', fontWeight: 700, minWidth: 80, marginTop: 1 }}>{t.strength}</span>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2 }}>{t.theme}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t.description}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.keyRisks?.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Key Risks</div>
              {data.keyRisks.map((r, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 6, padding: '7px 12px', background: 'var(--surface)', border: `1px solid ${SEVERITY_COLOR[r.severity] ?? 'var(--border)'}22`, borderRadius: 3 }}>
                  <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: SEVERITY_COLOR[r.severity] ?? '#7F8C8D', textTransform: 'uppercase', fontWeight: 700, minWidth: 44, marginTop: 1 }}>{r.severity}</span>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{r.risk}</span>
                    {r.affectedAssets?.length > 0 && (
                      <span style={{ marginLeft: 8 }}>{r.affectedAssets.map((a, j) => <Pill key={j} color="#7F8C8D">{a}</Pill>)}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function MarketExpectations({ data }) {
  return (
    <Card>
      <SectionHeading>Market Expectations &amp; Watch Points</SectionHeading>
      {data.summary && (
        <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.6, marginBottom: 16 }}>{data.summary}</div>
      )}
      {data.watchPoints?.length > 0 && (
        <div>
          {data.watchPoints.map((w, i) => (
            <div key={i} style={{ marginBottom: 8, padding: '10px 14px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 3 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', fontWeight: 700, color: SEVERITY_COLOR[w.significance] ?? '#7F8C8D', textTransform: 'uppercase' }}>{w.significance}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{w.event}</span>
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {w.affectedAssets?.map((a, j) => <Pill key={j} color="var(--accent)">{a}</Pill>)}
                {w.storyContext && <span style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic', marginLeft: 4 }}>via {w.storyContext}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function MonitoredStories({ stories }) {
  if (!stories?.length) return null;
  return (
    <Card>
      <SectionHeading>Stories Being Monitored ({stories.length})</SectionHeading>
      {stories.map((s, i) => (
        <div key={i} style={{ marginBottom: 10, padding: '10px 14px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 3 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4, gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>{s.title}</span>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <Pill color="#7F8C8D">{s.status}</Pill>
              {s.confidenceScore > 0 && <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{s.confidenceScore}%</span>}
            </div>
          </div>
          {s.keyDevelopment && <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>{s.keyDevelopment}</div>}
          {s.nextCatalyst && <div style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic' }}>Next: {s.nextCatalyst}</div>}
        </div>
      ))}
    </Card>
  );
}

function AssetSentimentPanel({ data }) {
  const entries = Object.entries(data || {});
  if (!entries.length) return null;
  return (
    <Card>
      <SectionHeading>Asset Sentiment</SectionHeading>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {entries.map(([symbol, sentiment]) => (
          <div key={symbol} style={{ padding: '8px 14px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 3, textAlign: 'center', minWidth: 90 }}>
            <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--text-primary)', marginBottom: 3 }}>{symbol}</div>
            <SentimentBadge label={sentiment} />
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Empty / loading states ────────────────────────────────────────────────────

function EmptyBrief() {
  return (
    <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
      <div style={{ fontSize: 28, marginBottom: 16 }}>☀</div>
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
        No Morning Brief yet
      </div>
      <div style={{ fontSize: 12, maxWidth: 340, margin: '0 auto', lineHeight: 1.6 }}>
        The brief is generated at the end of each pipeline run. Trigger a pipeline run
        from the Monitor tab and it will appear here once complete.
      </div>
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────

export function MorningBrief({ brief }) {
  if (!brief || !brief.executiveSummary?.headline) {
    return <EmptyBrief />;
  }

  const generatedAt = brief.generatedAt
    ? new Date(brief.generatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : null;

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: '20px 16px 40px' }}>

      {/* Header row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>Morning Intelligence Brief</div>
          {generatedAt && (
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', marginTop: 3 }}>
              Generated {generatedAt} · {brief.storyCount ?? '?'} stories
            </div>
          )}
        </div>
        <SentimentBadge label={brief.sentimentLabel} />
      </div>

      {/* Sections */}
      <ExecutiveSummary  data={brief.executiveSummary}        sentimentLabel={brief.sentimentLabel} />
      <MacroNarrative    data={brief.macroNarrative    ?? {}} />
      <MarketExpectations data={brief.marketExpectations ?? {}} />
      <MonitoredStories  stories={brief.storiesBeingMonitored} />
      <AssetSentimentPanel data={brief.assetSentiment} />

    </div>
  );
}
