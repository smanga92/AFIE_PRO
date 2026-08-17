/**
 * AFIE Icon Set
 *
 * All SVG icons used in the navigation and UI.
 * Inline SVG keeps the bundle self-contained with no external icon dependency.
 * Each icon is a functional component that renders a 16×16 SVG.
 */

export const Icons = {
  Feed:      () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="2" y="2" width="12" height="3" rx="1"/><rect x="2" y="7" width="8" height="3" rx="1"/><rect x="2" y="12" width="10" height="2" rx="1"/></svg>,
  Brief:     () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><circle cx="8" cy="8" r="5"/><path d="M8 5v3l2 1"/></svg>,
  Assets:    () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>,
  Explorer:  () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><circle cx="7" cy="7" r="4"/><path d="M10.5 10.5 13 13"/></svg>,
  Archive:   () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="2" y="2" width="12" height="3" rx="1"/><path d="M3 5v8a1 1 0 001 1h8a1 1 0 001-1V5"/><path d="M6 8h4"/></svg>,
  Watch:     () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><polygon points="8,2 10,6 14,6.5 11,9.5 11.8,14 8,12 4.2,14 5,9.5 2,6.5 6,6"/></svg>,
  Source:    () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><ellipse cx="8" cy="5" rx="5" ry="2"/><path d="M3 5v3c0 1.1 2.24 2 5 2s5-.9 5-2V5"/><path d="M3 8v3c0 1.1 2.24 2 5 2s5-.9 5-2V8"/></svg>,
  AI:        () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="3" y="3" width="10" height="10" rx="2"/><circle cx="6" cy="6.5" r="1"/><circle cx="10" cy="6.5" r="1"/><path d="M5.5 10s.7 1 2.5 1 2.5-1 2.5-1"/></svg>,
  Bell:      () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><path d="M8 2a4 4 0 00-4 4v3l-1 2h10l-1-2V6a4 4 0 00-4-4z"/><path d="M6.5 12.5a1.5 1.5 0 003 0"/></svg>,
  Settings:  () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><circle cx="8" cy="8" r="2"/><path d="M8 2v1M8 13v1M2 8h1M13 8h1M3.5 3.5l.7.7M11.8 11.8l.7.7M3.5 12.5l.7-.7M11.8 4.2l.7-.7"/></svg>,
  Back:      () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{width:12,height:12,display:'inline'}}><path d="M10 3L5 8l5 5"/></svg>,
  More:      () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><circle cx="8" cy="4" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="8" cy="12" r="1"/></svg>,
  Workspace: () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="2" y="3" width="12" height="9" rx="1.5"/><path d="M5 12v1M11 12v1M4 15h8"/><path d="M5 7h2M9 7h2M5 9.5h6"/></svg>,
  Monitor:   () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><circle cx="8" cy="8" r="2"/><path d="M8 2v1M8 13v1M2 8h1M13 8h1M3.8 3.8l.7.7M11.5 11.5l.7.7M3.8 12.2l.7-.7M11.5 4.5l.7-.7"/></svg>,
  Admin:     () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="nav-icon"><rect x="5" y="1" width="6" height="6" rx="1"/><path d="M8 7v2"/><rect x="3" y="9" width="10" height="6" rx="1.5"/><path d="M6 12h4"/></svg>,
};
