import {
  EXCHANGES,
  PAIRS,
  type AnalyticsSnapshot,
  type AnalyticsWindow,
  type DailyReportInfo,
  type DistributionSlice,
  type FeedStatus,
  type MonitoredOpportunity,
  type ServerEvent,
} from "@pulseedge/shared";

export const MAX_SERVER_EVENT_BYTES = 512 * 1_024;
const exchanges = new Set<string>(EXCHANGES);
const pairs = new Set<string>(PAIRS);

export function parseServerEvent(raw: unknown): ServerEvent | undefined {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > MAX_SERVER_EVENT_BYTES) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!record(value) || !shortString(value.type, 40)) return undefined;

  switch (value.type) {
    case "hello":
      return (value.mode === "demo" || value.mode === "live") && timestamp(value.serverTime) && timezone(value.timezone)
        ? value as unknown as ServerEvent : undefined;
    case "snapshot":
      return arrayOf(value.opportunities, opportunity, 500) && arrayOf(value.feeds, feed, EXCHANGES.length)
        ? value as unknown as ServerEvent : undefined;
    case "opportunity.upsert":
      return opportunity(value.opportunity) ? value as unknown as ServerEvent : undefined;
    case "opportunity.remove":
      return shortString(value.id, 200) && ["below-threshold", "stale", "invalid"].includes(String(value.reason))
        ? value as unknown as ServerEvent : undefined;
    case "feed.status":
      return feed(value.feed) ? value as unknown as ServerEvent : undefined;
    case "analytics.snapshot":
      return analytics(value.analytics) ? value as unknown as ServerEvent : undefined;
    case "report.ready":
      return report(value.report) ? value as unknown as ServerEvent : undefined;
    case "heartbeat":
      return timestamp(value.serverTime) ? value as unknown as ServerEvent : undefined;
    default:
      return undefined;
  }
}

function opportunity(value: unknown): value is MonitoredOpportunity {
  if (!record(value)) return false;
  return shortString(value.id, 200)
    && pairs.has(String(value.pair))
    && exchanges.has(String(value.exchangeBuy))
    && exchanges.has(String(value.exchangeSell))
    && value.exchangeBuy !== value.exchangeSell
    && positive(value.buyAsk, 1e12)
    && positive(value.sellBid, 1e12)
    && bounded(value.grossSpread, -1, 10)
    && bounded(value.netGain, -1, 10)
    && bounded(value.projectedGain100Usd, -100, 100_000)
    && bounded(value.buyTakerFee, 0, 1)
    && bounded(value.sellTakerFee, 0, 1)
    && bounded(value.buyQuoteAgeMs, 0, 86_400_000)
    && bounded(value.sellQuoteAgeMs, 0, 86_400_000)
    && bounded(value.sourceSkewMs, 0, 86_400_000)
    && timestamp(value.detectedAt)
    && timestamp(value.calculatedAt)
    && (value.status === "active" || value.status === "weakening")
    && integer(value.captureCount, 0, 1e9)
    && bounded(value.cumulativePotentialGain, -1e9, 1e9)
    && bounded(value.averageCaptureGain, -1e6, 1e6)
    && bounded(value.maximumNetGain, -1, 10)
    && (value.lastCaptureAt === null || timestamp(value.lastCaptureAt));
}

function feed(value: unknown): value is FeedStatus {
  if (!record(value)) return false;
  return exchanges.has(String(value.exchange))
    && ["connecting", "connected", "reconnecting", "disconnected", "demo"].includes(String(value.status))
    && optionalShortString(value.message, 300)
    && timestamp(value.updatedAt)
    && optionalTimestamp(value.connectedAt)
    && optionalTimestamp(value.lastMessageAt)
    && optionalTimestamp(value.lastPongAt)
    && optionalBounded(value.heartbeatRttMs, 0, 3_600_000)
    && optionalInteger(value.reconnectCount, 0, 1e9);
}

function analytics(value: unknown): value is AnalyticsSnapshot {
  if (!record(value) || !timezone(value.timezone) || !timestamp(value.generatedAt)) return false;
  if (!window(value.hour) || !window(value.day) || !record(value.distributions)) return false;
  const distributions = value.distributions;
  const groups = ["pairs", "gainBuckets", "buyExchanges", "sellExchanges", "durationBuckets", "freshnessBuckets"];
  if (!groups.every((key) => arrayOf(distributions[key], distribution, 100))) return false;
  return value.latestReport === undefined || report(value.latestReport);
}

function window(value: unknown): value is AnalyticsWindow {
  return record(value) && shortString(value.key, 40)
    && integer(value.uniqueOpportunities, 0, 1e9)
    && integer(value.captureCount, 0, 1e9)
    && bounded(value.averageNetGain, -1, 10)
    && bounded(value.cumulativePotentialGain, -1e12, 1e12);
}

function distribution(value: unknown): value is DistributionSlice {
  return record(value) && shortString(value.label, 100) && integer(value.value, 0, 1e9);
}

function report(value: unknown): value is DailyReportInfo {
  if (!record(value) || !/^\d{4}-\d{2}-\d{2}$/.test(String(value.date)) || !timezone(value.timezone)) return false;
  return [value.opportunitiesCsvUrl, value.hourlyCsvUrl, value.summaryUrl].every(
    (url) => typeof url === "string" && /^\/reports\/[A-Za-z0-9_-]+\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9.-]+$/.test(url),
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function arrayOf<T>(value: unknown, predicate: (item: unknown) => item is T, maximum: number): value is T[] {
  return Array.isArray(value) && value.length <= maximum && value.every(predicate);
}

function shortString(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum;
}

function optionalShortString(value: unknown, maximum: number): boolean {
  return value === undefined || shortString(value, maximum);
}

function bounded(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function positive(value: unknown, maximum: number): value is number {
  return bounded(value, Number.MIN_VALUE, maximum);
}

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && bounded(value, minimum, maximum);
}

function timestamp(value: unknown): value is number {
  return integer(value, 0, Date.now() + 86_400_000);
}

function optionalTimestamp(value: unknown): boolean {
  return value === undefined || timestamp(value);
}

function optionalBounded(value: unknown, minimum: number, maximum: number): boolean {
  return value === undefined || bounded(value, minimum, maximum);
}

function optionalInteger(value: unknown, minimum: number, maximum: number): boolean {
  return value === undefined || integer(value, minimum, maximum);
}

function timezone(value: unknown): value is string {
  if (!shortString(value, 64)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
