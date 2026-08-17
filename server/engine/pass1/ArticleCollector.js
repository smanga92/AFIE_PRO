/**
 * AFIE ArticleCollector (Pass 1, Stage 1)
 *
 * Collects raw articles from all enabled sources.
 *
 * Sources:
 *   - RSS feeds: parsed via fast-xml-parser
 *   - NewsAPI:   fetched via NewsAPI.org (requires NEWSAPI_KEY)
 *
 * Returns a flat array of raw Article objects.
 * No cleaning, dedup, or clustering at this stage.
 *
 * Each article includes:
 *   id, headline, body, url, publishedAt, sourceId, sourceName, reliabilityTier
 *
 * Collection errors per source are logged and skipped —
 * a failed source never stops the pipeline.
 */

import { Logger }          from '../core/Logger.js';
import { EventBus }        from '../core/EventBus.js';
import { getActiveSources, getSourcesByType } from '../config/sources.config.js';
import { recordSuccess, recordFailure } from '../core/SourceStats.js';

const logger = new Logger('ArticleCollector');

// Lazy-loaded to avoid import errors if packages not installed yet
let XMLParser = null;
async function getXMLParser() {
  if (!XMLParser) {
    const mod = await import('fast-xml-parser');
    XMLParser = mod.XMLParser;
  }
  return XMLParser;
}

/**
 * Collects articles from all enabled sources.
 *
 * @param {Object}   options
 * @param {Date}     [options.since]         - Only include articles after this date
 * @param {Object[]} [options.sources]       - Source list from admin config (overrides settings)
 * @param {Object}   [options.newsSourceSettings] - Legacy: user enable/disable settings
 * @returns {Promise<Article[]>}
 */
export async function collectArticles({ since, sources: adminSources, newsSourceSettings = {}, newsApiKey } = {}) {
  // Admin-managed sources take precedence; fall back to legacy settings-based filtering
  const sources = adminSources
    ? adminSources.filter(s => s.enabled && s.status === 'active')
    : getActiveSources(newsSourceSettings);

  logger.info(`Collecting from ${sources.length} active sources...`);
  EventBus.emit('collection:start', { sourceCount: sources.length });

  const results = await Promise.allSettled(
    sources.map(source => collectFromSource(source, since, newsApiKey))
  );

  const articles = [];
  let failCount = 0;

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const source = sources[i];

    if (result.status === 'fulfilled') {
      const collected = result.value || [];
      logger.info(`  ${source.name}: ${collected.length} articles`);
      articles.push(...collected);
    } else {
      failCount++;
      const errMsg = result.reason?.message || 'unknown error';
      logger.warn(`  ${source.name}: FAILED — ${errMsg}`);
      EventBus.emit('collection:source:error', { sourceId: source.id, error: errMsg });
    }
  }

  logger.info(`Collection complete: ${articles.length} total articles, ${failCount} source failures`);
  EventBus.emit('collection:complete', { articleCount: articles.length, failCount });

  return articles;
}

// ─── Per-source collection ────────────────────────────────────────────────────

async function collectFromSource(source, since, newsApiKey) {
  const t0 = Date.now();
  try {
    let articles;
    switch (source.type) {
      case 'rss':     articles = await collectRSS(source, since); break;
      case 'newsapi': articles = await collectNewsAPI(source, since, newsApiKey); break;
      default:
        logger.warn(`Unknown source type "${source.type}" for ${source.id}. Skipping.`);
        return [];
    }
    recordSuccess(source.id, articles.length, Date.now() - t0);
    return articles;
  } catch (err) {
    recordFailure(source.id, err.message, Date.now() - t0);
    throw err;
  }
}

// ── RSS Collection ─────────────────────────────────────────────────────────────

async function collectRSS(source, since) {
  // Build ordered list of URLs to try: primary first, then backups
  const urls = [source.url || source.rssUrl, ...(source.backupUrls || [])].filter(Boolean);

  let lastError = null;
  for (const url of urls) {
    try {
      const articles = await fetchRSSUrl(url, source, since);
      if (url !== (source.url || source.rssUrl)) {
        logger.warn(`  ${source.name}: primary URL failed, using backup: ${url}`);
        recordSuccess(source.id, articles.length, 0); // timing recorded by collectFromSource
      }
      return articles;
    } catch (err) {
      lastError = err;
      logger.debug(`  ${source.name}: URL failed (${url}): ${err.message}`);
    }
  }
  throw lastError || new Error('All URLs failed');
}

async function fetchRSSUrl(url, source, since) {
  const response = await fetchWithTimeout(url, 12_000);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }

  const xml = await response.text();
  const Parser = await getXMLParser();
  const parser = new Parser({ ignoreAttributes: false, parseTagValue: true });
  const parsed = parser.parse(xml);

  const channel = parsed?.rss?.channel || parsed?.feed;
  if (!channel) {
    logger.warn(`${source.name}: No channel/feed element found in RSS`);
    return [];
  }

  const rawItems = channel.item || channel.entry || [];
  const items = Array.isArray(rawItems) ? rawItems : [rawItems];

  return items
    .map(item => parseRSSItem(item, source))
    .filter(Boolean)
    .filter(a => !since || new Date(a.publishedAt) > since)
    .slice(0, 50);
}

function parseRSSItem(item, source) {
  try {
    const headline = stripHtml(
      item.title || item['title'] || ''
    ).trim();

    if (!headline) return null;

    // RSS 2.0 / Atom date fields
    const rawDate = item.pubDate || item.published || item.updated || item['dc:date'];
    const publishedAt = rawDate ? new Date(rawDate).toISOString() : new Date().toISOString();

    const url = extractUrl(item);
    const body = stripHtml(
      item.description || item.summary || item.content || item['content:encoded'] || ''
    ).slice(0, 2000);

    return {
      id:              generateArticleId(url || headline),
      headline,
      body:            body || headline,
      url:             url || '',
      publishedAt,
      sourceId:        source.id,
      sourceName:      source.name,
      reliabilityTier: source.reliabilityTier,
      isOfficial:      source.reliabilityTier === 1,
    };
  } catch {
    return null;
  }
}

function extractUrl(item) {
  if (typeof item.link === 'string') return item.link;
  if (item.link?.['#text']) return item.link['#text'];
  if (item.link?.['@_href']) return item.link['@_href'];
  if (item.id && item.id.startsWith('http')) return item.id;
  return '';
}

// ── NewsAPI Collection ─────────────────────────────────────────────────────────

async function collectNewsAPI(source, since, newsApiKey) {
  const apiKey = newsApiKey || process.env.NEWSAPI_KEY;
  if (!apiKey) {
    logger.debug(`NewsAPI key not set — skipping ${source.name}`);
    return [];
  }

  // Support both legacy params object and admin-config params field
  const newsapiSource = source.params?.newsapiSource || source.newsapiSource;
  const newsapiQuery  = source.params?.newsapiQuery  || source.newsapiQuery;
  const newsapiCat    = source.params?.newsapiCategory || source.newsapiCategory;

  const params = new URLSearchParams({
    apiKey,
    language: 'en',
    pageSize: '50',
    sortBy:   'publishedAt',
  });

  if (newsapiSource) {
    params.set('sources', newsapiSource);
  } else if (newsapiQuery) {
    params.set('q', newsapiQuery);
    if (newsapiCat) params.set('category', newsapiCat);
  }

  if (since) params.set('from', since.toISOString().slice(0, 19));

  const endpoint = newsapiSource
    ? 'https://newsapi.org/v2/top-headlines'
    : 'https://newsapi.org/v2/everything';

  const response = await fetchWithTimeout(`${endpoint}?${params}`, 12_000);
  const data = await response.json();

  if (!response.ok || data.status !== 'ok') {
    throw new Error(data.message || `NewsAPI error: ${response.status}`);
  }

  return (data.articles || [])
    .filter(a => a.title && a.title !== '[Removed]')
    .map(a => ({
      id:              generateArticleId(a.url || a.title),
      headline:        a.title,
      body:            a.description || a.content || a.title,
      url:             a.url || '',
      publishedAt:     a.publishedAt || new Date().toISOString(),
      sourceId:        source.id,
      sourceName:      a.source?.name || source.name,
      reliabilityTier: source.reliabilityTier,
      isOfficial:      false,
    }));
}

// ─── Utilities ────────────────────────────────────────────────────────────────

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'AFIE-Intelligence-Engine/1.0' },
    });
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(html) {
  return (html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function generateArticleId(seed) {
  // Deterministic ID from URL or headline — avoids duplicates across runs
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  return `art_${Math.abs(hash).toString(36)}`;
}
