/**
 * AFIE Asset Registry
 *
 * Complete registry of all assets AFIE can analyse.
 * Used by ReasoningEngine to provide context about each asset
 * and by Pass 2 to filter FKOs to watchlist-relevant stories.
 *
 * macroContext: fed into the AI prompt to explain the asset's sensitivity
 * sensitivity:  list of macro factors that move this asset
 */

export const ASSET_REGISTRY = {
  BTCUSD: {
    symbol: 'BTCUSD', name: 'Bitcoin / USD', category: 'Crypto',
    macroContext: 'Bitcoin is a risk-on asset sensitive to liquidity conditions, regulatory developments, ETF flows, and institutional adoption sentiment. It often leads the broader crypto market.',
    sensitivity: ['regulatory_news', 'etf_flows', 'fed_policy', 'risk_appetite', 'institutional_adoption'],
  },
  ETHUSD: {
    symbol: 'ETHUSD', name: 'Ethereum / USD', category: 'Crypto',
    macroContext: 'Ethereum is sensitive to DeFi activity, ETF developments, network upgrade narratives, and broader crypto regulatory environment.',
    sensitivity: ['regulatory_news', 'etf_flows', 'defi_activity', 'network_upgrades', 'risk_appetite'],
  },
  XAUUSD: {
    symbol: 'XAUUSD', name: 'Gold / USD', category: 'Metals',
    macroContext: 'Gold is the primary safe-haven asset. It rises on geopolitical risk, dollar weakness, real yield declines, and central bank buying. It falls on dollar strength and rising real yields.',
    sensitivity: ['fed_policy', 'real_yields', 'usd_strength', 'geopolitical_risk', 'inflation', 'central_bank_buying'],
  },
  XAGUSD: {
    symbol: 'XAGUSD', name: 'Silver / USD', category: 'Metals',
    macroContext: 'Silver combines safe-haven properties with industrial demand sensitivity. It tracks gold but with higher volatility and additional sensitivity to manufacturing and green energy trends.',
    sensitivity: ['fed_policy', 'industrial_demand', 'gold_correlation', 'green_energy', 'usd_strength'],
  },
  EURUSD: {
    symbol: 'EURUSD', name: 'Euro / USD', category: 'Forex',
    macroContext: 'EURUSD is driven by the interest rate differential between the Fed and ECB, European growth data, and risk sentiment. Political risk in the EU also moves this pair.',
    sensitivity: ['fed_policy', 'ecb_policy', 'eu_growth', 'rate_differentials', 'risk_sentiment', 'eu_politics'],
  },
  GBPUSD: {
    symbol: 'GBPUSD', name: 'Pound / USD', category: 'Forex',
    macroContext: 'GBPUSD tracks BoE vs Fed policy divergence, UK inflation, employment data, and fiscal credibility. Brexit-related trade developments still occasionally affect this pair.',
    sensitivity: ['boe_policy', 'fed_policy', 'uk_inflation', 'uk_growth', 'fiscal_credibility'],
  },
  GBPJPY: {
    symbol: 'GBPJPY', name: 'Pound / Yen', category: 'Forex',
    macroContext: 'GBPJPY is a high-volatility pair driven by BoE vs BoJ divergence. The yen leg is particularly sensitive to BoJ intervention risk and global risk-off events.',
    sensitivity: ['boe_policy', 'boj_policy', 'risk_sentiment', 'boj_intervention', 'carry_trade'],
  },
  USDJPY: {
    symbol: 'USDJPY', name: 'Dollar / Yen', category: 'Forex',
    macroContext: 'USDJPY tracks the Fed vs BoJ interest rate differential closely. Yen strength typically signals risk-off. BoJ yield curve control policy changes are major catalysts.',
    sensitivity: ['fed_policy', 'boj_policy', 'rate_differentials', 'risk_off', 'boj_intervention', 'us_yields'],
  },
  AUDUSD: {
    symbol: 'AUDUSD', name: 'Aussie / USD', category: 'Forex',
    macroContext: 'AUDUSD is a commodity currency sensitive to China growth, iron ore prices, RBA policy, and global risk appetite. It is often used as a China proxy.',
    sensitivity: ['china_growth', 'commodity_prices', 'rba_policy', 'risk_appetite', 'iron_ore'],
  },
  NAS100: {
    symbol: 'NAS100', name: 'NASDAQ 100', category: 'Indices',
    macroContext: 'NAS100 is dominated by large-cap technology. It is highly sensitive to Fed rate expectations (via discount rate effect on growth valuations), AI sentiment, and big tech earnings.',
    sensitivity: ['fed_policy', 'rate_expectations', 'tech_earnings', 'ai_sentiment', 'risk_appetite', 'trade_policy'],
  },
  US30: {
    symbol: 'US30', name: 'Dow Jones', category: 'Indices',
    macroContext: 'US30 reflects industrial and financial stocks. More sensitive to economic growth and trade policy than NAS100. Tracks corporate earnings and consumer sentiment.',
    sensitivity: ['economic_growth', 'trade_policy', 'corporate_earnings', 'consumer_sentiment', 'fed_policy'],
  },
  SPX500: {
    symbol: 'SPX500', name: 'S&P 500', category: 'Indices',
    macroContext: 'SPX500 is the broadest US equity benchmark. Sensitive to Fed policy, earnings cycles, geopolitical risk, and liquidity conditions. Tracks risk appetite comprehensively.',
    sensitivity: ['fed_policy', 'earnings_cycle', 'liquidity', 'geopolitical_risk', 'risk_appetite'],
  },
  OIL: {
    symbol: 'OIL', name: 'Crude Oil (WTI)', category: 'Energy',
    macroContext: 'WTI crude is driven by OPEC+ supply decisions, US inventory data, global demand expectations (especially China), and geopolitical risk in oil-producing regions.',
    sensitivity: ['opec_policy', 'china_demand', 'us_inventories', 'geopolitical_risk', 'usd_strength', 'global_growth'],
  },
  NATGAS: {
    symbol: 'NATGAS', name: 'Natural Gas', category: 'Energy',
    macroContext: 'Natural gas is highly seasonal and weather-sensitive. European energy security concerns post-2022 added a geopolitical layer. Storage levels and LNG export capacity are key drivers.',
    sensitivity: ['weather', 'storage_levels', 'european_demand', 'lng_exports', 'geopolitical_risk'],
  },
};

/**
 * Returns all asset symbols in the registry.
 */
export function getAllSymbols() {
  return Object.keys(ASSET_REGISTRY);
}

/**
 * Returns asset config for a symbol, or null if not found.
 */
export function getAsset(symbol) {
  return ASSET_REGISTRY[symbol] ?? null;
}
