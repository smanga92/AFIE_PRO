/**
 * AFIE Design Tokens
 *
 * Single source of truth for all colour decisions.
 * Every component that needs a colour imports from here.
 * Nothing in the component tree uses hardcoded colour values.
 *
 * CSS custom properties (--bg-base, --accent, etc.) are defined in index.css
 * and are used for structural layout. These JS tokens are used wherever
 * colour must be applied programmatically via inline style (status badges,
 * direction indicators, confidence levels).
 */

export const TOKENS = {
  bg: {
    base:     '#0E1117',
    surface:  '#161B25',
    raised:   '#1E2535',
    overlay:  '#0A0D14',
  },
  border:     '#2A3347',
  text: {
    primary:   '#E8EDF5',
    secondary: '#8A9AB5',
    muted:     '#4A5568',
    accent:    '#4A9EBF',
  },
  accent:     '#4A9EBF',
  accentDim:  '#1E3A4A',
  factTint:   '#111827',
  analysisTint: '#161420',
  status: {
    breaking:          { bg: '#3D1209', text: '#E87B5F', border: '#7A2510' },
    developing:        { bg: '#2D1F06', text: '#D4993A', border: '#6B4A10' },
    proposal:          { bg: '#1A1330', text: '#9B87D4', border: '#3D2A7A' },
    negotiation:       { bg: '#1A1330', text: '#9B87D4', border: '#3D2A7A' },
    awaiting_decision: { bg: '#1F1A08', text: '#C9A84C', border: '#5C4A15' },
    confirmed:         { bg: '#0A2018', text: '#4DAA7A', border: '#1A5C3A' },
    implemented:       { bg: '#0A2018', text: '#4DAA7A', border: '#1A5C3A' },
    continuation:      { bg: '#15202B', text: '#6B9EBF', border: '#2A4A6B' },
    resolved:          { bg: '#1A2030', text: '#5A7090', border: '#2A3A5A' },
    cancelled:         { bg: '#1A1A1A', text: '#5A5A6A', border: '#2A2A3A' },
    unknown:           { bg: '#1A1A1A', text: '#5A5A6A', border: '#2A2A3A' },
  },
  direction: {
    potentially_bullish: '#4DAA7A',
    potentially_bearish: '#C84B31',
    mixed:               '#D4993A',
    minimal:             '#5A7090',
  },
  impact: {
    high:   '#E87B5F',
    medium: '#D4993A',
    low:    '#5A7090',
  },
  confidence: {
    very_high:         '#4DAA7A',
    high:              '#6BB58A',
    medium:            '#D4993A',
    low:               '#C88A50',
    very_low:          '#C84B31',
    insufficient_data: '#5A7090',
  },
};
