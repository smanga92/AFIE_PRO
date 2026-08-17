/**
 * AFIE SchemaValidator
 *
 * Validates an AnalysedStory object against the required schema.
 * Returns a validation result rather than throwing.
 *
 * Critical fields = story is rejected if missing
 * Warning fields  = logged but story is kept
 */

const CRITICAL_FIELDS = ['id', 'slug', 'title', 'status', 'confidence', 'pass1', 'pass2'];
const WARNING_FIELDS  = ['executiveSummary', 'affectedAssets', 'timeline', 'sources'];

/**
 * @param {Object} story
 * @returns {{ valid: boolean, critical: boolean, errors: string[] }}
 */
export function validateOutput(story) {
  const errors   = [];
  let critical   = false;

  for (const field of CRITICAL_FIELDS) {
    if (!story[field]) {
      errors.push(`Missing critical field: ${field}`);
      critical = true;
    }
  }

  for (const field of WARNING_FIELDS) {
    if (!story[field]) {
      errors.push(`Missing optional field: ${field}`);
    }
  }

  if (story.confidence && typeof story.confidence.overallScore !== 'number') {
    errors.push('confidence.overallScore must be a number');
    critical = true;
  }

  return {
    valid:    errors.length === 0,
    critical,
    errors,
  };
}
