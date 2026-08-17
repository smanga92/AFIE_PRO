/**
 * AFIE Source Registry
 *
 * Defines all news sources AFIE can collect from.
 * The active set is filtered by user settings (enabled/disabled).
 *
 * Source types:
 *   rss       — public RSS feed, no credentials required
 *   newsapi   — NewsAPI.org (free tier: 100 req/day, requires NEWSAPI_KEY)
 *   web       — direct web scraping (future)
 *   official  — official institutional feeds (always enabled if source is enabled)
 *
 * reliabilityTier:
 *   1 = Official government / central bank
 *   2 = Tier 1 wire service / major financial press
 *   3 = Financial media
 *   4 = Aggregator
 *   5 = Unverified / social
 */

export const SOURCE_REGISTRY = {

  // ── Tier 1: Official Sources ───────────────────────────────────────────────
  // These are RSS feeds from official institutional sources.
  // No credentials required. Always authoritative.

  federal_reserve: {
    id:              'federal_reserve',
    name:            'Federal Reserve',
    type:            'rss',
    reliabilityTier: 1,
    active:          true,
    rssUrl:          'https://www.federalreserve.gov/feeds/press_all.xml',
    topics:          ['monetary_policy', 'interest_rates', 'banking'],
  },

  ecb: {
    id:              'ecb',
    name:            'European Central Bank',
    type:            'rss',
    reliabilityTier: 1,
    active:          true,
    rssUrl:          'https://www.ecb.europa.eu/rss/press.html',
    topics:          ['monetary_policy', 'interest_rates', 'eu_economy'],
  },

  bank_of_england: {
    id:              'bank_of_england',
    name:            'Bank of England',
    type:            'rss',
    reliabilityTier: 1,
    active:          true,
    rssUrl:          'https://www.bankofengland.co.uk/rss/news',
    topics:          ['monetary_policy', 'interest_rates', 'uk_economy'],
  },

  bank_of_japan: {
    id:              'bank_of_japan',
    name:            'Bank of Japan',
    type:            'rss',
    reliabilityTier: 1,
    active:          true,
    rssUrl:          'https://www.boj.or.jp/en/feed/news.rss',
    topics:          ['monetary_policy', 'yen', 'japan_economy'],
  },

  bls_gov: {
    id:              'bls_gov',
    name:            'Bureau of Labor Statistics',
    type:            'rss',
    reliabilityTier: 1,
    active:          true,
    rssUrl:          'https://www.bls.gov/feed/bls_latest.rss',
    topics:          ['employment', 'inflation', 'cpi', 'economic_data'],
  },

  // ── Tier 2: Wire Services via NewsAPI ─────────────────────────────────────
  // These use the NewsAPI.org API. Requires NEWSAPI_KEY env variable.
  // Free tier: 100 requests/day, headlines only (no full article text).

  reuters_markets: {
    id:              'reuters_markets',
    name:            'Reuters Markets',
    type:            'newsapi',
    reliabilityTier: 2,
    active:          true,
    newsapiSource:   'reuters',
    topics:          ['markets', 'economy', 'finance', 'trade'],
  },

  bloomberg_markets: {
    id:              'bloomberg_markets',
    name:            'Bloomberg Markets',
    type:            'newsapi',
    reliabilityTier: 2,
    active:          true,
    newsapiSource:   'bloomberg',
    topics:          ['markets', 'economy', 'finance'],
  },

  financial_times: {
    id:              'financial_times',
    name:            'Financial Times',
    type:            'newsapi',
    reliabilityTier: 2,
    active:          true,
    newsapiSource:   'financial-times',
    topics:          ['markets', 'economy', 'finance', 'politics'],
  },

  newsapi_financial: {
    id:              'newsapi_financial',
    name:            'NewsAPI (Financial)',
    type:            'newsapi',
    reliabilityTier: 2,
    active:          true,
    newsapiQuery:    'financial markets forex gold bitcoin interest rates',
    newsapiCategory: 'business',
    topics:          ['markets', 'economy', 'crypto', 'forex', 'commodities'],
  },

  // ── Tier 3: Financial Media RSS ──────────────────────────────────────────

  cnbc_markets: {
    id:              'cnbc_markets',
    name:            'CNBC Markets',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
    topics:          ['markets', 'economy', 'stocks'],
  },

  marketwatch: {
    id:              'marketwatch',
    name:            'MarketWatch',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines',
    topics:          ['markets', 'stocks', 'economy'],
  },

  forexlive: {
    id:              'forexlive',
    name:            'ForexLive',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://www.forexlive.com/feed/news',
    topics:          ['forex', 'central_banks', 'economy'],
  },

  coindesk: {
    id:              'coindesk',
    name:            'CoinDesk',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://www.coindesk.com/arc/outboundfeeds/rss/',
    topics:          ['crypto', 'bitcoin', 'ethereum', 'regulation'],
  },

  kitco_news: {
    id:              'kitco_news',
    name:            'Kitco News',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://www.kitco.com/rss/',
    topics:          ['gold', 'silver', 'commodities', 'metals'],
  },

  investing_com: {
    id:              'investing_com',
    name:            'Investing.com',
    type:            'rss',
    reliabilityTier: 3,
    active:          true,
    rssUrl:          'https://www.investing.com/rss/news.rss',
    topics:          ['markets', 'forex', 'commodities', 'stocks'],
  },
};

/**
 * Returns all sources filtered by user settings (enabled/disabled).
 * @param {Object} newsSourceSettings - from settings.newsSources
 */
export function getActiveSources(newsSourceSettings = {}) {
  return Object.values(SOURCE_REGISTRY).filter(source => {
    const userPref = newsSourceSettings[source.id];
    // If no user preference, use source default (active)
    return userPref ? userPref.enabled !== false : source.active;
  });
}

/**
 * Returns sources of a specific type that are active.
 */
export function getSourcesByType(type, newsSourceSettings = {}) {
  return getActiveSources(newsSourceSettings).filter(s => s.type === type);
}
