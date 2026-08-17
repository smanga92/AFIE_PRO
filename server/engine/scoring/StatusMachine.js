/**
 * AFIE StatusMachine
 *
 * RESPONSIBILITY: Transition validation only.
 *
 * The AI reasoning engine (ReasoningEngine.js) decides what status a story
 * should have. This module's sole job is to validate whether the proposed
 * transition from the existing status to the proposed status is legal.
 *
 * StatusMachine does NOT:
 *   - Reason about stories
 *   - Override AI decisions except when the transition is structurally illegal
 *   - Initiate status changes
 *   - Hold business logic about what "should" happen
 *
 * StatusMachine DOES:
 *   - Define the explicit allowed transition table
 *   - Reject illegal transitions with a clear log entry
 *   - Pass valid transitions through unchanged
 *   - Handle the first-version case (no prior status)
 *
 * Transition table design:
 *   null → any           : First version of a story — always allowed
 *   terminal states      : resolved, cancelled — no further transitions allowed
 *   locked states        : confirmed, implemented — cannot regress to developing
 *   forward-only states  : breaking can move forward but not backward to unknown
 */

import { Logger } from '../core/Logger.js';

const logger = new Logger('StatusMachine');

// All valid status values — must match frontend rendering expectations exactly
const VALID_STATUSES = new Set([
  'breaking',
  'developing',
  'proposal',
  'negotiation',
  'awaiting_decision',
  'confirmed',
  'implemented',
  'continuation',
  'resolved',
  'cancelled',
  'unknown',
]);

// Terminal states — once reached, no further transitions are permitted.
const TERMINAL = new Set(['resolved', 'cancelled']);

// The explicit allowed transition table.
// Key:   current status (or null for new stories)
// Value: Set of statuses the AI is permitted to propose
const ALLOWED_TRANSITIONS = {
  null:              new Set(VALID_STATUSES),           // new story — AI chooses freely
  unknown:           new Set(['developing', 'breaking', 'proposal', 'unknown']),
  breaking:          new Set(['breaking', 'developing', 'confirmed', 'resolved', 'cancelled']),
  developing:        new Set(['developing', 'breaking', 'confirmed', 'awaiting_decision',
                               'proposal', 'negotiation', 'continuation', 'resolved', 'cancelled']),
  proposal:          new Set(['proposal', 'negotiation', 'confirmed', 'developing',
                               'awaiting_decision', 'cancelled']),
  negotiation:       new Set(['negotiation', 'confirmed', 'developing', 'awaiting_decision',
                               'proposal', 'cancelled']),
  awaiting_decision: new Set(['awaiting_decision', 'confirmed', 'developing', 'breaking',
                               'cancelled', 'resolved']),
  confirmed:         new Set(['confirmed', 'implemented', 'resolved', 'continuation', 'breaking']),
  implemented:       new Set(['implemented', 'resolved', 'continuation']),
  continuation:      new Set(['continuation', 'developing', 'confirmed', 'resolved', 'cancelled']),
  resolved:          new Set(),   // terminal
  cancelled:         new Set(),   // terminal
};

/**
 * Validates the AI's proposed status transition.
 *
 * @param {Object}      proposedStory   - Draft story from ReasoningEngine
 * @param {Object|null} existingStory   - Prior version (null for new stories)
 * @returns {{ status: string, wasOverridden: boolean, reason: string }}
 */
export function validateTransition(proposedStory, existingStory) {
  const proposed = (proposedStory.status || 'unknown').toLowerCase();
  const current  = existingStory ? (existingStory.status || 'unknown').toLowerCase() : null;

  // ── Validate the proposed value itself ─────────────────────────────────────
  if (!VALID_STATUSES.has(proposed)) {
    const fallback = current || 'developing';
    logger.warn(
      `[StatusMachine] REJECTED unknown status "${proposed}" for "${proposedStory.slug}". ` +
      `Retaining "${fallback}". ` +
      `Valid statuses: ${[...VALID_STATUSES].join(', ')}`
    );
    return {
      status:        fallback,
      wasOverridden: true,
      reason:        `Unknown status "${proposed}" rejected. Retained "${fallback}".`,
    };
  }

  // ── Terminal state guard ───────────────────────────────────────────────────
  if (current && TERMINAL.has(current)) {
    logger.warn(
      `[StatusMachine] REJECTED transition "${current}" → "${proposed}" for ` +
      `"${proposedStory.slug}". "${current}" is a terminal state. No further transitions permitted.`
    );
    return {
      status:        current,
      wasOverridden: true,
      reason:        `Terminal state "${current}" cannot transition. Story is closed.`,
    };
  }

  // ── Check transition table ─────────────────────────────────────────────────
  const allowed = ALLOWED_TRANSITIONS[current] ?? ALLOWED_TRANSITIONS.unknown;

  if (!allowed.has(proposed)) {
    const fallback = current || 'developing';
    logger.warn(
      `[StatusMachine] REJECTED illegal transition "${current}" → "${proposed}" ` +
      `for "${proposedStory.slug}". Retaining "${fallback}". ` +
      `Allowed from "${current}": ${[...allowed].join(', ')}`
    );
    return {
      status:        fallback,
      wasOverridden: true,
      reason:        `Transition "${current}" → "${proposed}" is not permitted. Retained "${fallback}".`,
    };
  }

  // ── Valid transition ───────────────────────────────────────────────────────
  if (current && current !== proposed) {
    logger.info(`[StatusMachine] ALLOWED transition "${current}" → "${proposed}" for "${proposedStory.slug}"`);
  }

  return {
    status:        proposed,
    wasOverridden: false,
    reason:        proposedStory.statusReason || '',
  };
}
