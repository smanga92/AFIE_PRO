/**
 * AFIE Mock Data
 *
 * Sample AnalysedStory objects conforming to the engine schema.
 * These are used in development and while the live engine is not connected.
 *
 * To connect to the live engine, replace the exports below with a fetch:
 *   export async function fetchStories() {
 *     const res = await fetch('/data/output/latest.json');
 *     const data = await res.json();
 *     return { stories: data.stories, pipeline: data.metrics };
 *   }
 */

// Realistic sample AnalysedStory objects conforming to the engine schema.
// In production, replace with: fetch('./data/output/latest.json')

export const MOCK_STORIES = [
  {
    id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    slug: "fed-rate-pause-signal-2026",
    schemaVersion: "1.0",
    title: "Federal Reserve Signals Extended Pause in Rate Cycle",
    status: "confirmed",
    statusReason: "Fed Chair confirmed in official statement that no rate changes are expected this quarter.",
    createdAt: "2026-07-28T14:30:00Z",
    updatedAt: "2026-07-31T06:15:00Z",
    versionNumber: 3,
    isFirstVersion: false,
    executiveSummary: "Federal Reserve Chair Jerome Powell confirmed in a prepared statement that the FOMC sees no justification for rate changes in Q3 2026. The decision follows stronger-than-expected employment data and persistent core PCE readings above the 2% target. Markets had widely anticipated a hold, though the language around future cuts was notably more cautious than the June statement.",
    whatChangedSinceLastUpdate: "Powell's July 30 statement explicitly removed forward guidance language about 'possible rate reductions in 2026,' replacing it with 'data-dependent assessment.' Two Fed governors dissented, preferring to signal a cut pathway. This is the first dissent since March 2025.",
    pass1: {
      facts: [
        { id: "f001", factText: "FOMC voted 10-2 to hold the federal funds rate at 5.25-5.50%", category: "interest_rate_decision", sourceArticleIds: ["art001", "art002"], isOfficial: true, officialBody: "Federal Reserve", isContested: false, dateReported: "2026-07-30T18:00:00Z" },
        { id: "f002", factText: "June core PCE came in at 2.6%, above the Fed's 2% target for the 26th consecutive month", category: "inflation_data", sourceArticleIds: ["art003"], isOfficial: true, officialBody: "Bureau of Economic Analysis", isContested: false, dateReported: "2026-07-29T12:30:00Z" },
        { id: "f003", factText: "Two Fed governors dissented, preferring to signal a rate reduction pathway in H2 2026", category: "central_bank_speech", sourceArticleIds: ["art001", "art004"], isOfficial: true, officialBody: "Federal Reserve", isContested: false, dateReported: "2026-07-30T18:30:00Z" },
        { id: "f004", factText: "Powell's statement removed forward guidance language on 2026 rate reductions", category: "central_bank_speech", sourceArticleIds: ["art001"], isOfficial: true, officialBody: "Federal Reserve", isContested: false, dateReported: "2026-07-30T18:00:00Z" },
        { id: "f005", factText: "July NFP came in at 187,000 jobs added, above the 150,000 consensus estimate", category: "employment_data", sourceArticleIds: ["art005"], isOfficial: true, officialBody: "Bureau of Labor Statistics", isContested: false, dateReported: "2026-07-03T12:30:00Z" },
      ],
      articleCount: 12,
      publishersSeen: ["Reuters", "Financial Times", "Wall Street Journal", "Bloomberg", "CNBC", "Federal Reserve"],
      dateRangeOfArticles: { earliest: "2026-07-28T10:00:00Z", latest: "2026-07-31T05:45:00Z" }
    },
    pass2: {
      detailedAnalysis: {
        whatHappened: "The Federal Reserve held rates steady as widely expected, but the tone of the statement shifted more hawkish than the market anticipated. The removal of forward guidance language on cuts, combined with two governor dissents in the opposite direction, creates an asymmetric policy signal: the Fed is not moving, and the majority does not want to signal when it will.",
        whyItMatters: "Rate expectations are the primary driver of dollar strength, gold positioning, and risk asset valuations. A Fed that removes cut guidance reduces the probability of near-term USD weakness, pressures gold's thesis as a rate-cut hedge, and raises the discount rate applied to growth stocks. The dissents add uncertainty — markets cannot be confident the pause is durable.",
        whoAnnounced: "Federal Reserve Chair Jerome Powell via official prepared statement, July 30 2026",
        isOfficialAnnouncement: true,
        isProposalOnly: false,
        wasMarketExpecting: true,
        didMarketSurprise: true,
        isProbablyPricedIn: false,
        isLikelyToContinue: true,
      },
      contradictions: [
        {
          id: "c001",
          description: "Two sources disagree on whether the dissenting governors' views represent a meaningful shift in FOMC direction.",
          perspectiveA: { position: "Dissents are a minority signal and carry no policy weight — the hold decision is unanimous in effect", sourceNames: ["Wall Street Journal"], articleIds: ["art006"] },
          perspectiveB: { position: "Two dissents indicate growing internal pressure to cut, and the September meeting is live", sourceNames: ["Goldman Sachs Research", "Bloomberg Economics"], articleIds: ["art007", "art008"] },
          afieNote: "AFIE does not resolve this disagreement. The dissents are confirmed fact. Their policy significance is contested between sources. Users should monitor August CPI and Jackson Hole commentary as potential resolution catalysts."
        }
      ],
      futureWatchPoints: [
        { event: "August CPI release", expectedDate: "2026-08-13", significance: "A CPI print below 2.5% would increase pressure for September cut discussion", affectedAssets: ["XAUUSD", "USDJPY", "NAS100", "EURUSD"] },
        { event: "Jackson Hole Symposium", expectedDate: "2026-08-22", significance: "Powell's keynote typically signals Fed direction for the next quarter", affectedAssets: ["XAUUSD", "USDJPY", "NAS100", "EURUSD", "DXY"] },
        { event: "FOMC Minutes release", expectedDate: "2026-08-20", significance: "Full record of July meeting will reveal how heated the dissent discussion was", affectedAssets: ["XAUUSD", "USDJPY"] },
      ]
    },
    affectedAssets: [
      { symbol: "XAUUSD", impactStrength: "high", possibleDirection: "potentially_bearish", directionCaveats: "Bearish pressure from reduced cut expectations, partially offset by geopolitical safe-haven demand from ongoing US-China tensions.", reasoning: "Gold's primary macro driver in 2026 has been rate-cut expectations. Removal of forward guidance removes a key bullish catalyst. However, safe-haven demand from trade tensions provides a floor.", isImpactImmediate: true, timingNote: "Impact already partially reflected in price action following statement. Full repricing may take 24-48 hours.", conditionsToStrengthenImpact: "CPI above 2.7% in August would reinforce the no-cut narrative and add further selling pressure.", conditionsToWeakenImpact: "Deterioration in geopolitical conditions or a risk-off event would increase safe-haven demand and absorb the bearish pressure.", confidence: 78, supportingFactIds: ["f001", "f002", "f004"] },
      { symbol: "USDJPY", impactStrength: "high", possibleDirection: "potentially_bullish", directionCaveats: "Dollar bullish vs yen under rate differential logic, but BoJ's July normalisation creates opposing force.", reasoning: "Sustained high US rates widen the US-Japan rate differential, supporting USD strength against JPY. However, BoJ's ongoing normalisation process introduces uncertainty on the JPY side.", isImpactImmediate: true, timingNote: "Rate differential repricing typically happens within the trading session.", conditionsToStrengthenImpact: "BoJ pausing its normalisation path would amplify USD/JPY upside.", conditionsToWeakenImpact: "BoJ rate hike or strong Japanese CPI print would compress the differential.", confidence: 72, supportingFactIds: ["f001", "f004"] },
      { symbol: "NAS100", impactStrength: "medium", possibleDirection: "mixed", directionCaveats: "Higher-for-longer rates raise discount rates on growth stocks, creating headwinds. But strong employment data supporting this decision signals economic health, which benefits corporate earnings.", reasoning: "The Fed's rate hold with hawkish language is a mixed signal for tech equities: it raises the cost of capital but confirms economic resilience.", isImpactImmediate: false, timingNote: "Rate environment effects on equity valuations typically play out over weeks, not days.", conditionsToStrengthenImpact: "If the hawkish tone translates to meaningful yield rises across the curve, growth stock pressure would increase.", conditionsToWeakenImpact: "Strong Q2 earnings results could offset valuation headwinds.", confidence: 55, supportingFactIds: ["f001", "f002", "f005"] },
    ],
    confidence: {
      overallScore: 91,
      label: "very_high",
      breakdown: { sourceCount: 12, independentSourceCount: 6, hasOfficialSource: true, publisherReliabilityScore: 0.88, crossSourceConsistency: 0.82, storyMaturity: "mature", missingKeyInformation: false, hasContradictions: true },
      explanation: "Confidence is very high because the core facts — the rate decision, the vote count, and the statement language — come directly from official Federal Reserve sources. The contradiction identified (significance of dissents) is an interpretive dispute, not a factual one. All major financial publishers corroborate the core facts."
    },
    timeline: [
      { entryId: "t001", date: "2026-07-28T14:30:00Z", eventText: "First pre-FOMC positioning articles appear. Market widely expecting hold. Futures pricing 97% probability of no change.", type: "initial", sourceArticleIds: ["art009"], isNew: false },
      { entryId: "t002", date: "2026-07-29T12:30:00Z", eventText: "BEA releases June core PCE at 2.6%. Higher than 2.5% consensus. Reinforces Fed's 'not yet' stance on cuts.", type: "data_release", sourceArticleIds: ["art003"], isNew: false },
      { entryId: "t003", date: "2026-07-30T18:00:00Z", eventText: "FOMC decision announced: rates held at 5.25-5.50%. Vote 10-2. Two dissents in favour of signalling cut pathway.", type: "confirmation", sourceArticleIds: ["art001", "art002"], isNew: false },
      { entryId: "t004", date: "2026-07-30T18:30:00Z", eventText: "Powell statement released. Forward guidance language on 2026 cuts removed. Statement characterised as 'more hawkish than expected' by major analysts.", type: "policy_change", sourceArticleIds: ["art001", "art004"], isNew: false },
      { entryId: "t005", date: "2026-07-31T06:15:00Z", eventText: "Overnight analysis: Goldman Sachs and Bloomberg Economics argue dissents make September meeting 'live'. WSJ pushes back. Story updated to version 3 to reflect contradiction.", type: "update", sourceArticleIds: ["art007", "art008", "art006"], isNew: true },
    ],
    sources: [
      { id: "art001", headline: "Federal Reserve holds rates, removes cut guidance in hawkish pivot", publisher: "Federal Reserve", url: "https://federalreserve.gov/monetarypolicy/fomcpresconf20260730.htm", publishedAt: "2026-07-30T18:00:00Z", reliabilityTier: 1, contributedFacts: ["f001", "f003", "f004"], isAddedInCurrentVersion: false },
      { id: "art002", headline: "FOMC Statement July 2026 — Full Text", publisher: "Reuters", url: "https://reuters.com/markets/rates-bonds/fomc-july-2026", publishedAt: "2026-07-30T18:02:00Z", reliabilityTier: 1, contributedFacts: ["f001", "f003"], isAddedInCurrentVersion: false },
      { id: "art003", headline: "Core PCE inflation June 2026: 2.6%", publisher: "Bureau of Economic Analysis", url: "https://bea.gov/data/personal-consumption-expenditures-price-index", publishedAt: "2026-07-29T12:30:00Z", reliabilityTier: 1, contributedFacts: ["f002"], isAddedInCurrentVersion: false },
      { id: "art006", headline: "Fed dissents unlikely to shift the balance on rate cuts — WSJ analysis", publisher: "Wall Street Journal", url: "https://wsj.com/articles/fed-dissents-2026", publishedAt: "2026-07-31T04:00:00Z", reliabilityTier: 2, contributedFacts: [], isAddedInCurrentVersion: true },
      { id: "art007", headline: "Goldman: September FOMC now a live meeting after dissent surprise", publisher: "Goldman Sachs Research", url: "https://goldmansachs.com/insights/pages/fomc-2026.html", publishedAt: "2026-07-31T05:00:00Z", reliabilityTier: 2, contributedFacts: [], isAddedInCurrentVersion: true },
    ],
    versionHistory: [
      { versionNumber: 1, updatedAt: "2026-07-28T14:35:00Z", summaryAtVersion: "Pre-FOMC story: market expects hold, rate decision pending.", statusAtVersion: "developing", confidenceAtVersion: 55, triggerArticleCount: 4, whatChanged: "Story first detected." },
      { versionNumber: 2, updatedAt: "2026-07-30T18:35:00Z", summaryAtVersion: "FOMC confirms hold 10-2. Two dissents. Powell removes cut guidance language.", statusAtVersion: "confirmed", confidenceAtVersion: 88, triggerArticleCount: 6, whatChanged: "Decision confirmed. Vote count and dissent information added. Status changed from developing to confirmed." },
      { versionNumber: 3, updatedAt: "2026-07-31T06:15:00Z", summaryAtVersion: "Contradiction added: disagreement on significance of dissents between GS/Bloomberg and WSJ.", statusAtVersion: "confirmed", confidenceAtVersion: 91, triggerArticleCount: 12, whatChanged: "Three new analysis articles added. Contradiction f001 registered. Confidence updated upward due to source volume despite contradiction." },
    ],
    metadata: { engineVersion: "1.0", pass1DurationMs: 12400, pass2DurationMs: 8900, totalArticlesProcessed: 47, duplicatesRemoved: 12, clusteredFromStories: 1, aiModelUsed: "claude-opus-4-6", isTestOutput: false }
  },
  {
    id: "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    slug: "us-china-trade-tariff-escalation-2026",
    schemaVersion: "1.0",
    title: "US-China Tariff Escalation: New 35% Levy on EV Components Announced",
    status: "developing",
    statusReason: "Announcement confirmed but implementation date not yet set. China retaliation expected but unannounced.",
    createdAt: "2026-07-25T09:00:00Z",
    updatedAt: "2026-07-30T21:45:00Z",
    versionNumber: 5,
    isFirstVersion: false,
    executiveSummary: "The Biden-Harris administration announced a new 35% tariff on Chinese electric vehicle battery components, effective Q4 2026. The announcement expands existing EV tariffs to cover upstream battery supply chain components. China's Ministry of Commerce called the measure 'provocative and in violation of WTO principles.' No retaliation announcement has been made yet, but trade sources indicate a response targeting US agricultural exports is under consideration.",
    whatChangedSinceLastUpdate: "China's Ministry of Commerce issued an official statement calling the tariff 'provocative.' Previous version (v4) noted only that a statement was expected. Additionally, Reuters sources indicate potential agricultural export retaliation is being evaluated.",
    pass1: {
      facts: [
        { id: "f010", factText: "US announced 35% tariff on Chinese EV battery components, effective Q4 2026", category: "tariff_announcement", sourceArticleIds: ["art010", "art011"], isOfficial: true, officialBody: "Office of the United States Trade Representative", isContested: false, dateReported: "2026-07-25T14:00:00Z" },
        { id: "f011", factText: "China's Ministry of Commerce called the tariff 'provocative and in violation of WTO principles'", category: "government_policy", sourceArticleIds: ["art012"], isOfficial: true, officialBody: "Ministry of Commerce of the People's Republic of China", isContested: false, dateReported: "2026-07-30T16:00:00Z" },
        { id: "f012", factText: "Reuters sources report China is evaluating retaliation targeting US agricultural exports", category: "tariff_announcement", sourceArticleIds: ["art013"], isOfficial: false, isContested: true, contestNote: "Two Reuters sources cited anonymously. MOFCOM has not confirmed any retaliation plan.", dateReported: "2026-07-30T20:00:00Z" },
      ],
      articleCount: 18,
      publishersSeen: ["Reuters", "Financial Times", "CNBC", "South China Morning Post", "Wall Street Journal", "AP", "Bloomberg"],
      dateRangeOfArticles: { earliest: "2026-07-25T09:00:00Z", latest: "2026-07-30T21:30:00Z" }
    },
    pass2: {
      detailedAnalysis: {
        whatHappened: "The US expanded its tariff regime against Chinese goods into the upstream EV supply chain, targeting battery components. This is distinct from and in addition to existing finished EV tariffs. The scope of the new measure suggests a strategic intent to pressure China's dominant position in battery manufacturing.",
        whyItMatters: "Chinese battery manufacturers hold approximately 70% of global EV battery production capacity. Tariffs on these components raise costs for US EV producers, but they also signal a broader decoupling intent. If China retaliates against agricultural exports, it would create economic pressure in US farm states.",
        whoAnnounced: "Office of the United States Trade Representative, official announcement July 25 2026",
        isOfficialAnnouncement: true,
        isProposalOnly: false,
        wasMarketExpecting: false,
        didMarketSurprise: true,
        isProbablyPricedIn: false,
        isLikelyToContinue: true,
      },
      contradictions: [
        { id: "c010", description: "Sources disagree on whether China's agricultural retaliation is imminent or under distant consideration.", perspectiveA: { position: "Retaliation is imminent — China has already identified specific agricultural targets", sourceNames: ["Reuters (anonymous sources)"], articleIds: ["art013"] }, perspectiveB: { position: "Agricultural retaliation is one of several options under review with no decision made", sourceNames: ["South China Morning Post"], articleIds: ["art014"] }, afieNote: "The retaliation scenario is unconfirmed. AFIE treats it as a watch point rather than a confirmed fact. Only the official MOFCOM statement (f011) is treated as confirmed." }
      ],
      futureWatchPoints: [
        { event: "China MOFCOM official retaliation announcement", expectedDate: null, significance: "Confirmation would materially escalate the situation and pressure USD/CNH, commodities, and agricultural proxies", affectedAssets: ["USDCNH", "XAUUSD", "CORN", "SOYB"] },
        { event: "US Q4 implementation date confirmation", expectedDate: "2026-09-01", significance: "Official implementation details will determine which specific battery chemistries and manufacturers are covered", affectedAssets: ["NAS100"] },
      ]
    },
    affectedAssets: [
      { symbol: "XAUUSD", impactStrength: "medium", possibleDirection: "potentially_bullish", directionCaveats: "Safe-haven demand from trade war escalation is supportive, but the Fed's hawkish hold (separate story) creates a competing bearish force.", reasoning: "Trade war escalation historically increases demand for safe-haven assets. Gold benefits if the situation deteriorates beyond tariff announcements into broader economic confrontation.", isImpactImmediate: false, timingNote: "Safe-haven effects typically emerge if the situation escalates. Current impact is moderate and indirect.", conditionsToStrengthenImpact: "Confirmed Chinese agricultural retaliation would escalate the situation meaningfully.", conditionsToWeakenImpact: "WTO filing or bilateral talks beginning would reduce escalation risk.", confidence: 60, supportingFactIds: ["f010", "f011"] },
      { symbol: "NAS100", impactStrength: "medium", possibleDirection: "mixed", directionCaveats: "Technology companies with significant Chinese manufacturing exposure face supply chain cost pressure. But US EV producers may benefit from domestic alternatives.", reasoning: "Mixed: tech supply chain disruption is negative; reduced Chinese EV competition is positive for US manufacturers. Net effect depends on sector composition.", isImpactImmediate: false, timingNote: "Supply chain repricing takes quarters, not days.", confidence: 48, supportingFactIds: ["f010"] },
    ],
    confidence: {
      overallScore: 71,
      label: "high",
      breakdown: { sourceCount: 18, independentSourceCount: 8, hasOfficialSource: true, publisherReliabilityScore: 0.76, crossSourceConsistency: 0.68, storyMaturity: "developing", missingKeyInformation: true, hasContradictions: true },
      explanation: "High confidence on the confirmed facts (US announcement, China official response). Confidence is reduced because the retaliation scenario — a key factor in impact assessment — is unconfirmed and comes from anonymous sources. Story is still developing."
    },
    timeline: [
      { entryId: "t010", date: "2026-07-25T09:00:00Z", eventText: "First reports of new EV battery tariff under consideration.", type: "initial", sourceArticleIds: ["art015"], isNew: false },
      { entryId: "t011", date: "2026-07-25T14:00:00Z", eventText: "USTR officially announces 35% tariff on EV battery components, Q4 2026 effective date.", type: "confirmation", sourceArticleIds: ["art010", "art011"], isNew: false },
      { entryId: "t012", date: "2026-07-30T16:00:00Z", eventText: "China MOFCOM issues official protest statement calling tariff 'provocative.'", type: "escalation", sourceArticleIds: ["art012"], isNew: false },
      { entryId: "t013", date: "2026-07-30T20:00:00Z", eventText: "Reuters reports anonymous Chinese sources discussing agricultural export retaliation.", type: "update", sourceArticleIds: ["art013"], isNew: true },
    ],
    sources: [
      { id: "art010", headline: "USTR Announces 35% Tariff on Chinese EV Battery Components", publisher: "Office of the USTR", url: "https://ustr.gov/about-us/policy-offices/press-office/press-releases/2026/july/35-percent-tariff", publishedAt: "2026-07-25T14:00:00Z", reliabilityTier: 1, contributedFacts: ["f010"], isAddedInCurrentVersion: false },
      { id: "art012", headline: "MOFCOM Statement on US EV Battery Tariffs — Full Text", publisher: "Ministry of Commerce PRC", url: "https://mofcom.gov.cn/article/ae/ah/202607/tariff-statement", publishedAt: "2026-07-30T16:00:00Z", reliabilityTier: 1, contributedFacts: ["f011"], isAddedInCurrentVersion: false },
      { id: "art013", headline: "China weighing agricultural export curbs in response to US tariffs, sources say", publisher: "Reuters", url: "https://reuters.com/world/china/china-agricultural-retaliation-sources-2026", publishedAt: "2026-07-30T20:00:00Z", reliabilityTier: 2, contributedFacts: ["f012"], isAddedInCurrentVersion: true },
    ],
    versionHistory: [],
    metadata: { engineVersion: "1.0", pass1DurationMs: 9800, pass2DurationMs: 7200, totalArticlesProcessed: 34, duplicatesRemoved: 8, clusteredFromStories: 2, aiModelUsed: "claude-opus-4-6", isTestOutput: false }
  },
  {
    id: "c3d4e5f6-a7b8-9012-cdef-123456789012",
    slug: "boj-normalisation-july-2026",
    schemaVersion: "1.0",
    title: "Bank of Japan Continues Gradual Policy Normalisation — Rate Raised to 0.5%",
    status: "confirmed",
    statusReason: "BoJ officially announced rate increase at July MPM. Decision is in effect.",
    createdAt: "2026-07-24T03:00:00Z",
    updatedAt: "2026-07-24T08:30:00Z",
    versionNumber: 1,
    isFirstVersion: true,
    executiveSummary: "The Bank of Japan raised its policy rate from 0.25% to 0.50% at its July Monetary Policy Meeting, the second increase of 2026. Governor Ueda described the move as part of 'gradual normalisation' and indicated the pace will remain data-dependent. Japan's June core CPI came in at 2.3%, above the BoJ's 2% target for the 27th consecutive month.",
    pass1: {
      facts: [
        { id: "f020", factText: "BoJ raised policy rate from 0.25% to 0.50% at the July 2026 MPM", category: "interest_rate_decision", sourceArticleIds: ["art020"], isOfficial: true, officialBody: "Bank of Japan", isContested: false, dateReported: "2026-07-24T03:00:00Z" },
        { id: "f021", factText: "Japan June core CPI at 2.3%, above BoJ's 2% target", category: "inflation_data", sourceArticleIds: ["art021"], isOfficial: true, officialBody: "Statistics Bureau of Japan", isContested: false, dateReported: "2026-07-23T23:30:00Z" },
      ],
      articleCount: 9,
      publishersSeen: ["Bank of Japan", "Reuters", "FT", "Nikkei Asia", "Bloomberg"],
      dateRangeOfArticles: { earliest: "2026-07-23T23:30:00Z", latest: "2026-07-24T08:00:00Z" }
    },
    pass2: {
      detailedAnalysis: {
        whatHappened: "BoJ continued its normalisation from negative rates, raising to 0.5% — a level not seen since 2008. The move was in line with market expectations after Ueda's cautious June communication.",
        whyItMatters: "JPY appreciation pressure increases as the rate differential with the US narrows. This directly impacts USDJPY and creates carry trade unwinding risk. It also affects global liquidity as Japanese investors holding US Treasuries assess hedging costs.",
        whoAnnounced: "Bank of Japan Governor Kazuo Ueda, July 24 2026 press conference",
        isOfficialAnnouncement: true, isProposalOnly: false, wasMarketExpecting: true, didMarketSurprise: false, isProbablyPricedIn: true, isLikelyToContinue: true,
      },
      contradictions: [],
      futureWatchPoints: [
        { event: "BoJ September MPM", expectedDate: "2026-09-19", significance: "Next rate decision. Ueda's guidance suggests data-dependency; another hike requires CPI persistence above 2%.", affectedAssets: ["USDJPY", "XAUUSD"] }
      ]
    },
    affectedAssets: [
      { symbol: "USDJPY", impactStrength: "high", possibleDirection: "potentially_bearish", directionCaveats: "Narrowing rate differential pushes USD/JPY lower, but the Fed's hold (separate story) counteracts with sustained US rate support.", reasoning: "Rate increases from BoJ compress the US-Japan rate differential, reducing the carry trade incentive and supporting JPY strength against USD.", isImpactImmediate: true, timingNote: "Rate differential repricing was partially pre-positioned. Residual movement expected in the 24-48 hours post-announcement.", conditionsToStrengthenImpact: "Faster-than-expected BoJ normalisation (another hike at September meeting) would amplify JPY strength.", conditionsToWeakenImpact: "US rate cut expectations resurfacing would reduce the differential compression.", confidence: 80, supportingFactIds: ["f020", "f021"] },
    ],
    confidence: { overallScore: 95, label: "very_high", breakdown: { sourceCount: 9, independentSourceCount: 5, hasOfficialSource: true, publisherReliabilityScore: 0.91, crossSourceConsistency: 0.94, storyMaturity: "mature", missingKeyInformation: false, hasContradictions: false }, explanation: "Confidence is very high. Official BoJ announcement with full policy statement. No contradictions. All major financial publishers confirm the rate decision consistently. Event is confirmed and in effect." },
    timeline: [
      { entryId: "t020", date: "2026-07-23T23:30:00Z", eventText: "Japan June CPI released at 2.3% — above 2% target. Reinforces case for BoJ rate hike.", type: "data_release", sourceArticleIds: ["art021"], isNew: false },
      { entryId: "t021", date: "2026-07-24T03:00:00Z", eventText: "BoJ raises policy rate to 0.50%. Decision described as 'gradual normalisation.'", type: "confirmation", sourceArticleIds: ["art020"], isNew: false },
    ],
    sources: [
      { id: "art020", headline: "Bank of Japan Monetary Policy Meeting Statement — July 2026", publisher: "Bank of Japan", url: "https://boj.or.jp/mopo/mpmjl/mpmjl2607.pdf", publishedAt: "2026-07-24T03:00:00Z", reliabilityTier: 1, contributedFacts: ["f020"], isAddedInCurrentVersion: false },
      { id: "art021", headline: "Japan CPI June 2026 — Full Release", publisher: "Statistics Bureau of Japan", url: "https://stat.go.jp/data/cpi/sokuhou/tsuki", publishedAt: "2026-07-23T23:30:00Z", reliabilityTier: 1, contributedFacts: ["f021"], isAddedInCurrentVersion: false },
    ],
    versionHistory: [],
    metadata: { engineVersion: "1.0", pass1DurationMs: 5200, pass2DurationMs: 4100, totalArticlesProcessed: 15, duplicatesRemoved: 3, clusteredFromStories: 1, aiModelUsed: "claude-opus-4-6", isTestOutput: false }
  }
];

export const MOCK_PIPELINE_STATUS = {
  lastRunAt: new Date(Date.now() - 14 * 60 * 1000).toISOString(),
  nextRunIn: 1,
  fkosLastRun: 23,
  status: "live",
  engineVersion: "1.0",
};

export const MOCK_WATCHLIST = ["XAUUSD", "USDJPY", "NAS100", "EURUSD", "BTCUSD", "GBPUSD"];

export const MOCK_BRIEF = {
  sentimentLabel: 'high_uncertainty',
  executiveSummary: {
    headline: 'US-China technology friction and Federal Reserve policy uncertainty are the dominant themes shaping the current macro environment.',
    keyThemes: ['US-China Technology Trade Policy', 'Federal Reserve Rate Path Uncertainty', 'Safe-Haven Demand Elevated'],
  },
  macroNarrative: {
    dominantThemes: [
      { theme: 'Technology Sector & Regulatory Environment', strength: 'dominant' },
      { theme: 'Monetary Policy & Interest Rate Expectations', strength: 'significant' },
    ],
    narrativeBody: 'The current macro environment is characterised by the simultaneous escalation of two dominant narratives. US-China technology friction introduces a direct earnings headwind for major technology companies while simultaneously driving safe-haven flows into Gold. Concurrently, Federal Reserve rate path uncertainty continues to function as the primary pricing variable for interest-rate-sensitive assets, with September remaining a contested decision point.',
  },
};
