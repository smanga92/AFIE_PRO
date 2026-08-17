/**
 * AFIE Utility Functions
 *
 * Pure formatting functions with no JSX or side effects.
 * Imported by any component that needs to format dates, labels, or directions.
 */

export function timeAgo(isoString) {
  const diff = (Date.now() - new Date(isoString)) / 1000;
  if (diff < 60)    return `${Math.floor(diff)}s ago`;
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function formatDate(isoString) {
  return new Date(isoString).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function statusLabel(status) {
  return status.replace(/_/g, ' ').toUpperCase();
}

export function directionArrow(dir) {
  return { potentially_bullish: '↑', potentially_bearish: '↓', mixed: '↔', minimal: '—' }[dir] || '—';
}

export function formatRelativeDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (isNaN(d)) return isoString;
  const diff = (Date.now() - d) / 3600000;
  if (diff < 1)  return 'Less than 1h ago';
  if (diff < 24) return `${Math.round(diff)}h ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
