export const EXCHANGES = [
  "binance",
  "okx",
  "bybit",
  "kraken",
  "coinbase",
  "kucoin",
] as const;

export type Exchange = (typeof EXCHANGES)[number];

export const PAIRS = [
  "BTC-USDT",
  "ETH-USDT",
  "SOL-USDT",
  "XRP-USDT",
  "DOGE-USDT",
  "ADA-USDT",
  "AVAX-USDT",
  "LINK-USDT",
  "LTC-USDT",
  "BCH-USDT",
] as const;

export type CanonicalPair = (typeof PAIRS)[number];
export type OpportunityStatus = "active" | "weakening";

export interface Quote {
  exchange: Exchange;
  pair: CanonicalPair;
  bid: number;
  ask: number;
  sourceTimestamp: number;
  receivedAt: number;
}

export interface MonitoredOpportunity {
  id: string;
  pair: CanonicalPair;
  exchangeBuy: Exchange;
  exchangeSell: Exchange;
  buyAsk: number;
  sellBid: number;
  grossSpread: number;
  netGain: number;
  projectedGain100Usd: number;
  buyTakerFee: number;
  sellTakerFee: number;
  buyQuoteAgeMs: number;
  sellQuoteAgeMs: number;
  sourceSkewMs: number;
  detectedAt: number;
  calculatedAt: number;
  status: OpportunityStatus;
  captureCount: number;
  cumulativePotentialGain: number;
  averageCaptureGain: number;
  maximumNetGain: number;
  lastCaptureAt: number | null;
}

export interface OpportunityCapture {
  lifecycleId: string;
  opportunityId: string;
  capturedAt: number;
  pair: CanonicalPair;
  exchangeBuy: Exchange;
  exchangeSell: Exchange;
  netGain: number;
  gainUsd: number;
  capitalReferenceUsd: 100;
  buyQuoteAgeMs: number;
  sellQuoteAgeMs: number;
  sourceSkewMs: number;
  captureIndex: number;
}

export interface OpportunityLifecycle {
  lifecycleId: string;
  opportunityId: string;
  firstSeenAt: number;
  lastSeenAt: number;
  durationMs: number;
  pair: CanonicalPair;
  exchangeBuy: Exchange;
  exchangeSell: Exchange;
  captureCount: number;
  cumulativePotentialGain: number;
  averageCaptureGain: number;
  entryNetGain: number;
  maximumNetGain: number;
  finalNetGain: number;
  averageQuoteAgeMs: number;
  maximumSourceSkewMs: number;
  updateCount: number;
  exitReason: "below-threshold" | "stale" | "invalid";
}

export interface DistributionSlice {
  label: string;
  value: number;
}

export interface AnalyticsWindow {
  key: string;
  uniqueOpportunities: number;
  captureCount: number;
  averageNetGain: number;
  cumulativePotentialGain: number;
}

export interface DailyReportInfo {
  date: string;
  timezone: string;
  opportunitiesCsvUrl: string;
  hourlyCsvUrl: string;
  summaryUrl: string;
}

export interface AnalyticsSnapshot {
  timezone: string;
  generatedAt: number;
  hour: AnalyticsWindow;
  day: AnalyticsWindow;
  distributions: {
    pairs: DistributionSlice[];
    gainBuckets: DistributionSlice[];
    buyExchanges: DistributionSlice[];
    sellExchanges: DistributionSlice[];
    durationBuckets: DistributionSlice[];
    freshnessBuckets: DistributionSlice[];
  };
  latestReport?: DailyReportInfo;
}

export interface FeedStatus {
  exchange: Exchange;
  status: "connecting" | "connected" | "reconnecting" | "disconnected" | "demo";
  message?: string;
  updatedAt: number;
  connectedAt?: number;
  lastMessageAt?: number;
  lastPongAt?: number;
  heartbeatRttMs?: number;
  reconnectCount?: number;
}

export type ServerEvent =
  | { type: "hello"; mode: "demo" | "live"; serverTime: number; timezone: string }
  | { type: "snapshot"; opportunities: MonitoredOpportunity[]; feeds: FeedStatus[] }
  | { type: "opportunity.upsert"; opportunity: MonitoredOpportunity }
  | { type: "opportunity.remove"; id: string; reason: "below-threshold" | "stale" | "invalid" }
  | { type: "feed.status"; feed: FeedStatus }
  | { type: "analytics.snapshot"; analytics: AnalyticsSnapshot }
  | { type: "report.ready"; report: DailyReportInfo }
  | { type: "heartbeat"; serverTime: number };

export const EXCHANGE_LABELS: Record<Exchange, string> = {
  binance: "Binance",
  okx: "OKX",
  bybit: "Bybit",
  kraken: "Kraken",
  coinbase: "Coinbase",
  kucoin: "KuCoin",
};
