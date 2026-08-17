/**
 * AFIE ArticleCleaner (Pass 1, Stage 2)
 *
 * Normalises raw articles collected from all sources.
 * Pure function — no I/O, no AI calls.
 *
 * Operations:
 *   - Strips residual HTML
 *   - Normalises whitespace
 *   - Validates minimum body length
 *   - Filters articles with no usable content
 */

import { Logger } from '../core/Logger.js';
const logger = new Logger('ArticleCleaner');

const MIN_BODY_LENGTH = 80;

/**
 * @param {Article[]} articles
 * @returns {Article[]}
 */
export function cleanArticles(articles) {
  const cleaned = articles.map(normalise).filter(isUsable);
  logger.debug(`Cleaned: ${articles.length} in → ${cleaned.length} out`);
  return cleaned;
}

function normalise(article) {
  return {
    ...article,
    headline: normaliseText(article.headline),
    body:     normaliseText(article.body),
    url:      (article.url || '').trim(),
  };
}

function normaliseText(text) {
  if (!text) return '';
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUsable(article) {
  if (!article.headline || article.headline.length < 10) return false;
  if ((article.body || '').length < MIN_BODY_LENGTH &&
      article.headline.length < MIN_BODY_LENGTH) return false;
  return true;
}
