/**
 * AFIE Configuration Seeds
 *
 * Default sources and providers used to initialise admin-config.json
 * on first startup. After that, admin-config.json is the authoritative
 * registry and these seeds are never read again.
 *
 * To reset to defaults: delete data/admin-config.json and restart.
 */

// Detect which provider to activate based on available env vars.
// This means fresh deploys automatically use whatever key you've set,
// without needing to open the Admin Panel first.
function detectDefaultProvider() {
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.LOCAL_API_KEY)     return 'local';
  if (process.env.OPENAI_API_KEY)    return 'openai';
  if (process.env.GEMINI_API_KEY)    return 'gemini';
  return 'gemini'; // last resort — user will see the "no key" abort and know what to set
}

export const SEED_PROVIDERS = {
  active: detectDefaultProvider(),
  registry: {
    anthropic: {
      id:               'anthropic',
      name:             'Anthropic Claude',
      enabled:          true,
      endpoint:         'https://api.anthropic.com',
      defaultModel:     'claude-opus-4-6',
      fastModel:        'claude-haiku-4-5-20251001',
      fallbackModel:    'claude-sonnet-4-6',
      maxTokens:        8000,
      temperature:      0.2,
      timeoutMs:        120000,
      retryCount:       2,
      interCallDelayMs: 2000,   // Base delay between sequential AI calls — generous limits on paid tier
      notes:            '',
    },
    openai: {
      id:               'openai',
      name:             'OpenAI',
      enabled:          true,
      endpoint:         'https://api.openai.com/v1',
      defaultModel:     'gpt-4o',
      fastModel:        'gpt-4o-mini',
      fallbackModel:    '',
      maxTokens:        8000,
      temperature:      0.2,
      timeoutMs:        120000,
      retryCount:       2,
      interCallDelayMs: 2000,   // Base delay between sequential AI calls — generous limits on paid tier
      notes:            '',
    },
    gemini: {
      id:               'gemini',
      name:             'Google Gemini',
      enabled:          true,
      endpoint:         'https://generativelanguage.googleapis.com/v1beta/openai',
      defaultModel:     'gemini-2.0-flash',
      fastModel:        'gemini-2.0-flash',
      fallbackModel:    '',
      maxTokens:        8000,
      temperature:      0.2,
      timeoutMs:        120000,
      retryCount:       2,
      interCallDelayMs: 3000,   // Base delay between sequential AI calls — Flash free tier RPM limit
      notes:            '',
    },
    local: {
      id:               'local',
      name:             'Local / Custom Provider',
      enabled:          true,
      // Default to Groq (free tier, fast, OpenAI-compatible).
      // Change endpoint + model in Admin Panel for Ollama, LM Studio, Together, etc.
      endpoint:         'https://api.groq.com/openai/v1',
      defaultModel:     'llama-3.3-70b-versatile',
      fastModel:        'llama-3.1-8b-instant',
      fallbackModel:    '',
      maxTokens:        3500,   // Output token budget — calibrated for Groq free tier (12k TPM).
                                // Increase if using a paid tier or different provider.
      temperature:      0.2,
      timeoutMs:        60000,
      retryCount:       2,
      interCallDelayMs: 12000,  // Base delay between sequential AI calls — practical pacing for Groq
                                // free tier. Combined with retry/backoff this is not a hard guarantee.
                                // Increase toward 25s for zero-429 operation; reduce with a paid key.
      notes:            'Any OpenAI-compatible endpoint — Groq, Ollama, LM Studio, Together, etc. Use plain model names (not provider/model paths).',
    },
  },
};

export const SEED_SOURCES = {
  federal_reserve: {
    id: 'federal_reserve', name: 'Federal Reserve',
    url: 'https://www.federalreserve.gov/feeds/press_all.xml',
    backupUrls: [], type: 'rss', category: 'central_bank',
    reliabilityTier: 1, trustWeight: 1.0, priority: 1,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['monetary_policy', 'interest_rates', 'banking'], notes: '',
    params: {},
  },
  ecb: {
    id: 'ecb', name: 'European Central Bank',
    url: 'https://www.ecb.europa.eu/rss/press.html',
    backupUrls: [], type: 'rss', category: 'central_bank',
    reliabilityTier: 1, trustWeight: 1.0, priority: 1,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['monetary_policy', 'interest_rates', 'eu_economy'], notes: '',
    params: {},
  },
  bank_of_england: {
    id: 'bank_of_england', name: 'Bank of England',
    url: 'https://www.bankofengland.co.uk/rss/news',
    backupUrls: [], type: 'rss', category: 'central_bank',
    reliabilityTier: 1, trustWeight: 1.0, priority: 1,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['monetary_policy', 'interest_rates', 'uk_economy'], notes: '',
    params: {},
  },
  bank_of_japan: {
    id: 'bank_of_japan', name: 'Bank of Japan',
    url: 'https://www.boj.or.jp/en/feed/news.rss',
    backupUrls: [], type: 'rss', category: 'central_bank',
    reliabilityTier: 1, trustWeight: 1.0, priority: 1,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['monetary_policy', 'yen', 'japan_economy'], notes: '',
    params: {},
  },
  bls_gov: {
    id: 'bls_gov', name: 'Bureau of Labor Statistics',
    url: 'https://www.bls.gov/feed/bls_latest.rss',
    backupUrls: [], type: 'rss', category: 'government',
    reliabilityTier: 1, trustWeight: 1.0, priority: 1,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['employment', 'inflation', 'cpi', 'economic_data'], notes: '',
    params: {},
  },
  reuters_markets: {
    id: 'reuters_markets', name: 'Reuters Markets',
    url: 'reuters', backupUrls: [], type: 'newsapi', category: 'wire_service',
    reliabilityTier: 2, trustWeight: 1.0, priority: 2,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'economy', 'finance', 'trade'], notes: '',
    params: { newsapiSource: 'reuters' },
  },
  bloomberg_markets: {
    id: 'bloomberg_markets', name: 'Bloomberg Markets',
    url: 'bloomberg', backupUrls: [], type: 'newsapi', category: 'wire_service',
    reliabilityTier: 2, trustWeight: 1.0, priority: 2,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'economy', 'finance'], notes: '',
    params: { newsapiSource: 'bloomberg' },
  },
  financial_times: {
    id: 'financial_times', name: 'Financial Times',
    url: 'financial-times', backupUrls: [], type: 'newsapi', category: 'wire_service',
    reliabilityTier: 2, trustWeight: 1.0, priority: 2,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'economy', 'finance', 'politics'], notes: '',
    params: { newsapiSource: 'financial-times' },
  },
  newsapi_financial: {
    id: 'newsapi_financial', name: 'NewsAPI (Financial)',
    url: '', backupUrls: [], type: 'newsapi', category: 'aggregator',
    reliabilityTier: 2, trustWeight: 0.8, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'economy', 'crypto', 'forex', 'commodities'], notes: '',
    params: { newsapiQuery: 'financial markets forex gold bitcoin interest rates', newsapiCategory: 'business' },
  },
  cnbc_markets: {
    id: 'cnbc_markets', name: 'CNBC Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.8, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'economy', 'stocks'], notes: '',
    params: {},
  },
  marketwatch: {
    id: 'marketwatch', name: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.8, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'stocks', 'economy'], notes: '',
    params: {},
  },
  forexlive: {
    id: 'forexlive', name: 'ForexLive',
    url: 'https://www.forexlive.com/feed/news',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.8, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['forex', 'central_banks', 'economy'], notes: '',
    params: {},
  },
  coindesk: {
    id: 'coindesk', name: 'CoinDesk',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.7, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['crypto', 'bitcoin', 'ethereum', 'regulation'], notes: '',
    params: {},
  },
  kitco_news: {
    id: 'kitco_news', name: 'Kitco News',
    url: 'https://www.kitco.com/rss/',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.8, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['gold', 'silver', 'commodities', 'metals'], notes: '',
    params: {},
  },
  investing_com: {
    id: 'investing_com', name: 'Investing.com',
    url: 'https://www.investing.com/rss/news.rss',
    backupUrls: [], type: 'rss', category: 'financial_media',
    reliabilityTier: 3, trustWeight: 0.7, priority: 3,
    enabled: true, status: 'active', isBuiltin: true,
    topics: ['markets', 'forex', 'commodities', 'stocks'], notes: '',
    params: {},
  },
};

export const SEED_PIPELINE = {
  maxArticleAgeHours:   72,
  maxArticlesPerSource: 50,
  fetchTimeoutMs:       12000,
  clusteringThreshold:  0.35,
  minFactConfidence:    0.4,
  storyTtlDays:         14,
  minStoryConfidence:   30,
};
