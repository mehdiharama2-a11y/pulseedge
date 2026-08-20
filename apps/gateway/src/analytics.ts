import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXCHANGE_LABELS,
  type AnalyticsSnapshot,
  type AnalyticsWindow,
  type DailyReportInfo,
  type DistributionSlice,
  type OpportunityCapture,
  type OpportunityLifecycle,
} from "@pulseedge/shared";

const DATA_ROOT = process.env.NET_EDGE_DATA_DIR
  ? path.resolve(process.env.NET_EDGE_DATA_DIR)
  : fileURLToPath(new URL("../../../data", import.meta.url));
const REPORT_ROOT = path.join(DATA_ROOT, "reports");
const CAPTURE_LOG = path.join(DATA_ROOT, "captures.jsonl");
const LIFECYCLE_LOG = path.join(DATA_ROOT, "lifecycles.jsonl");
const RETENTION_MS = 3 * 24 * 60 * 60 * 1_000;
const SNAPSHOT_LOOKBACK_MS = 30 * 60 * 60 * 1_000;
const REPORT_LOOKBACK_MS = 72 * 60 * 60 * 1_000;
const MAX_ACTIVE_TIMEZONES = 32;
const PRIVATE_DIRECTORY_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;
const MAX_MEMORY_EVENTS = 250_000;

export class AnalyticsStore {
  private captures: OpportunityCapture[] = [];
  private lifecycles: OpportunityLifecycle[] = [];
  private readonly timezones = new Set<string>();
  private readonly latestReports = new Map<string, DailyReportInfo>();
  private readonly formatters = new Map<string, Intl.DateTimeFormat>();
  private readonly minutePartsCache = new Map<string, { date: string; hour: string; minute: string; isoMinute: string }>();
  private readonly snapshotCache = new Map<string, { expiresAt: number; value: AnalyticsSnapshot }>();
  private scheduler?: NodeJS.Timeout;

  constructor(private readonly onReport: (report: DailyReportInfo) => void) {
    mkdirSync(REPORT_ROOT, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
    this.captures = this.loadJsonLines<OpportunityCapture>(CAPTURE_LOG)
      .filter((item) => item.capturedAt >= Date.now() - RETENTION_MS)
      .slice(-MAX_MEMORY_EVENTS);
    this.lifecycles = this.loadJsonLines<OpportunityLifecycle>(LIFECYCLE_LOG)
      .filter((item) => item.lastSeenAt >= Date.now() - RETENTION_MS)
      .slice(-MAX_MEMORY_EVENTS);
  }

  start(): void {
    this.registerTimezone(systemTimezone());
    this.scheduler = setInterval(() => this.runScheduledReports(), 30_000);
    this.scheduler.unref();
  }

  stop(): void {
    if (this.scheduler) clearInterval(this.scheduler);
  }

  recordCapture(capture: OpportunityCapture): void {
    this.captures.push(capture);
    appendFileSync(CAPTURE_LOG, `${JSON.stringify(capture)}\n`, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
    this.pruneMemory();
  }

  recordLifecycle(lifecycle: OpportunityLifecycle): void {
    this.lifecycles.push(lifecycle);
    appendFileSync(LIFECYCLE_LOG, `${JSON.stringify(lifecycle)}\n`, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
    this.pruneMemory();
  }

  registerTimezone(requested: string | undefined): string {
    let timezone = validTimezone(requested) ? requested : systemTimezone();
    if (!this.timezones.has(timezone) && this.timezones.size >= MAX_ACTIVE_TIMEZONES) timezone = systemTimezone();
    if (!this.timezones.has(timezone)) {
      this.timezones.add(timezone);
      this.discoverLatestReport(timezone);
      this.ensurePreviousDayReport(timezone);
    }
    return timezone;
  }

  snapshot(timezone: string): AnalyticsSnapshot {
    const now = Date.now();
    const cached = this.snapshotCache.get(timezone);
    if (cached && cached.expiresAt > now) return cached.value;
    const local = this.localParts(now, timezone);
    const hourKey = `${local.date}T${local.hour}`;
    const recentCaptures = this.captures.filter((item) => item.capturedAt >= now - SNAPSHOT_LOOKBACK_MS);
    const dayCaptures: OpportunityCapture[] = [];
    const hourCaptures: OpportunityCapture[] = [];
    for (const item of recentCaptures) {
      const parts = this.localParts(item.capturedAt, timezone);
      if (parts.date !== local.date) continue;
      dayCaptures.push(item);
      if (parts.hour === local.hour) hourCaptures.push(item);
    }
    const hourLifecycles = this.lifecycles.filter((item) => item.lastSeenAt >= now - SNAPSHOT_LOOKBACK_MS && (() => {
      const parts = this.localParts(item.lastSeenAt, timezone);
      return parts.date === local.date && parts.hour === local.hour;
    })());

    const value: AnalyticsSnapshot = {
      timezone,
      generatedAt: now,
      hour: analyticsWindow(hourKey, hourCaptures),
      day: analyticsWindow(local.date, dayCaptures),
      distributions: {
        pairs: distribution(hourCaptures.map((item) => item.pair), 5),
        gainBuckets: bucketDistribution(hourCaptures.map((item) => item.netGain), [
          ["gain_050_060", (value) => value < 0.006],
          ["gain_060_080", (value) => value < 0.008],
          ["gain_080_100", (value) => value < 0.01],
          ["gain_gt_100", () => true],
        ]),
        buyExchanges: distribution(hourCaptures.map((item) => EXCHANGE_LABELS[item.exchangeBuy])),
        sellExchanges: distribution(hourCaptures.map((item) => EXCHANGE_LABELS[item.exchangeSell])),
        durationBuckets: bucketDistribution(hourLifecycles.map((item) => item.durationMs), [
          ["duration_lt_1s", (value) => value < 1_000],
          ["duration_1_3s", (value) => value < 3_000],
          ["duration_3_10s", (value) => value < 10_000],
          ["duration_10_30s", (value) => value < 30_000],
          ["duration_gt_30s", () => true],
        ]),
        freshnessBuckets: bucketDistribution(hourCaptures.map((item) => Math.max(item.buyQuoteAgeMs, item.sellQuoteAgeMs)), [
          ["fresh_lt_100", (value) => value < 100],
          ["fresh_100_250", (value) => value < 250],
          ["fresh_250_500", (value) => value < 500],
          ["fresh_500_1000", (value) => value < 1_000],
          ["fresh_gt_1000", () => true],
        ]),
      },
      latestReport: this.latestReports.get(timezone),
    };
    this.snapshotCache.set(timezone, { expiresAt: now + 5_000, value });
    return value;
  }

  resolveReportPath(urlPath: string): string | undefined {
    const match = /^\/reports\/([A-Za-z0-9_-]+)\/(\d{4}-\d{2}-\d{2})\/(opportunities\.csv|hourly-summary\.csv|daily-report\.md)$/.exec(urlPath);
    if (!match) return undefined;
    const resolved = path.resolve(REPORT_ROOT, match[1], match[2], match[3]);
    return resolved.startsWith(`${path.resolve(REPORT_ROOT)}${path.sep}`) && existsSync(resolved) ? resolved : undefined;
  }

  private runScheduledReports(): void {
    for (const timezone of this.timezones) {
      const local = this.localParts(Date.now(), timezone);
      if (local.hour === "00" && Number(local.minute) < 2) this.ensurePreviousDayReport(timezone);
    }
  }

  private ensurePreviousDayReport(timezone: string): void {
    const today = this.localParts(Date.now(), timezone).date;
    const targetDate = previousDate(today);
    const reportDir = path.join(REPORT_ROOT, timezoneSlug(timezone), targetDate);
    const summaryPath = path.join(reportDir, "daily-report.md");
    if (existsSync(summaryPath)) {
      this.latestReports.set(timezone, reportInfo(timezone, targetDate));
      return;
    }
    const report = this.generateReport(timezone, targetDate);
    this.latestReports.set(timezone, report);
    this.onReport(report);
  }

  private generateReport(timezone: string, date: string): DailyReportInfo {
    const cutoff = Date.now() - REPORT_LOOKBACK_MS;
    const captures = this.captures.filter((item) => item.capturedAt >= cutoff && this.localParts(item.capturedAt, timezone).date === date);
    const lifecycles = this.lifecycles.filter((item) => item.lastSeenAt >= cutoff && this.localParts(item.lastSeenAt, timezone).date === date);
    const reportDir = path.join(REPORT_ROOT, timezoneSlug(timezone), date);
    mkdirSync(reportDir, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });

    const lifecycleById = new Map(lifecycles.map((item) => [item.lifecycleId, item]));
    const captureHeader = [
      "captured_at", "local_time", "timezone", "pair", "buy_exchange", "sell_exchange",
      "capture_index", "net_gain_pct", "gain_usd", "capital_reference_usd", "lifecycle_duration_ms",
      "buy_quote_age_ms", "sell_quote_age_ms", "source_skew_ms",
    ];
    const captureRows = captures.map((item) => {
      const lifecycle = lifecycleById.get(item.lifecycleId);
      return [
        new Date(item.capturedAt).toISOString(), this.localParts(item.capturedAt, timezone).isoMinute, timezone,
        item.pair, item.exchangeBuy, item.exchangeSell, item.captureIndex, item.netGain * 100,
        item.gainUsd, item.capitalReferenceUsd, lifecycle?.durationMs ?? "", item.buyQuoteAgeMs,
        item.sellQuoteAgeMs, item.sourceSkewMs,
      ];
    });
    writeFileSync(path.join(reportDir, "opportunities.csv"), csv([captureHeader, ...captureRows]), { encoding: "utf8", mode: PRIVATE_FILE_MODE });

    const hourHeader = ["hour", "unique_opportunities", "captures", "average_net_gain_pct", "cumulative_potential_gain_usd", "median_duration_ms"];
    const hourRows = Array.from({ length: 24 }, (_, hour) => {
      const hourText = String(hour).padStart(2, "0");
      const items = captures.filter((item) => this.localParts(item.capturedAt, timezone).hour === hourText);
      const durations = lifecycles
        .filter((item) => this.localParts(item.lastSeenAt, timezone).hour === hourText)
        .map((item) => item.durationMs);
      const aggregate = analyticsWindow(`${date}T${hourText}`, items);
      return [hourText, aggregate.uniqueOpportunities, aggregate.captureCount, aggregate.averageNetGain * 100, aggregate.cumulativePotentialGain, median(durations)];
    });
    writeFileSync(path.join(reportDir, "hourly-summary.csv"), csv([hourHeader, ...hourRows]), { encoding: "utf8", mode: PRIVATE_FILE_MODE });

    const day = analyticsWindow(date, captures);
    const best = [...captures].sort((a, b) => b.netGain - a.netGain)[0];
    const pairCounts = distribution(captures.map((item) => item.pair));
    const durations = lifecycles.map((item) => item.durationMs);
    const markdown = [
      `# Compte rendu PulseEdge — ${date}`,
      "",
      `Fuseau horaire : \`${timezone}\``,
      "",
      `- Opportunités uniques : ${day.uniqueOpportunities}`,
      `- Exploitations simulées : ${day.captureCount}`,
      `- Capital de référence : 100,00 USD`,
      `- Gain net moyen potentiel : ${formatPercent(day.averageNetGain)}`,
      `- Gain cumulé théorique : ${formatUsd(day.cumulativePotentialGain)}`,
      `- Solde théorique : ${formatUsd(100 + day.cumulativePotentialGain)}`,
      `- Durée médiane : ${formatDuration(median(durations))}`,
      `- Meilleure opportunité : ${best ? `${best.pair} ${best.exchangeBuy} → ${best.exchangeSell}, ${formatPercent(best.netGain)}` : "aucune"}`,
      `- Paire dominante : ${pairCounts[0]?.label ?? "aucune"}`,
      "",
      "> Simulation sur une base fixe de 100 USD réutilisés par opportunité, sans capitalisation, hors profondeur, slippage et exécution réelle.",
      "",
    ].join("\n");
    writeFileSync(path.join(reportDir, "daily-report.md"), markdown, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
    return reportInfo(timezone, date);
  }

  private discoverLatestReport(timezone: string): void {
    const directory = path.join(REPORT_ROOT, timezoneSlug(timezone));
    if (!existsSync(directory)) return;
    const latest = readdirSync(directory).filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item)).sort().at(-1);
    if (latest) this.latestReports.set(timezone, reportInfo(timezone, latest));
  }

  private localParts(timestamp: number, timezone: string): { date: string; hour: string; minute: string; isoMinute: string } {
    const cacheKey = `${timezone}:${Math.floor(timestamp / 60_000)}`;
    const cached = this.minutePartsCache.get(cacheKey);
    if (cached) return cached;
    let formatter = this.formatters.get(timezone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
        hourCycle: "h23",
      });
      this.formatters.set(timezone, formatter);
    }
    const values = Object.fromEntries(formatter.formatToParts(timestamp).map((part) => [part.type, part.value]));
    const date = `${values.year}-${values.month}-${values.day}`;
    const parts = { date, hour: values.hour, minute: values.minute, isoMinute: `${date}T${values.hour}:${values.minute}` };
    if (this.minutePartsCache.size >= 50_000) this.minutePartsCache.clear();
    this.minutePartsCache.set(cacheKey, parts);
    return parts;
  }

  private loadJsonLines<T>(file: string): T[] {
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((line) => {
      try { return [JSON.parse(line) as T]; } catch { return []; }
    });
  }

  private pruneMemory(): void {
    const cutoff = Date.now() - RETENTION_MS;
    if (this.captures.length > 50_000) this.captures = this.captures.filter((item) => item.capturedAt >= cutoff).slice(-MAX_MEMORY_EVENTS);
    if (this.lifecycles.length > 50_000) this.lifecycles = this.lifecycles.filter((item) => item.lastSeenAt >= cutoff).slice(-MAX_MEMORY_EVENTS);
  }
}

function analyticsWindow(key: string, captures: OpportunityCapture[]): AnalyticsWindow {
  return {
    key,
    uniqueOpportunities: new Set(captures.map((item) => item.lifecycleId)).size,
    captureCount: captures.length,
    averageNetGain: captures.length ? captures.reduce((sum, item) => sum + item.netGain, 0) / captures.length : 0,
    cumulativePotentialGain: captures.reduce((sum, item) => sum + item.gainUsd, 0),
  };
}

function distribution(values: string[], limit = 99): DistributionSlice[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const sorted = [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  if (sorted.length <= limit) return sorted;
  return [...sorted.slice(0, limit), { label: "other", value: sorted.slice(limit).reduce((sum, item) => sum + item.value, 0) }];
}

function bucketDistribution(values: number[], buckets: Array<[string, (value: number) => boolean]>): DistributionSlice[] {
  const counts = buckets.map(([label]) => ({ label, value: 0 }));
  for (const value of values) {
    const index = buckets.findIndex(([, accepts]) => accepts(value));
    if (index >= 0) counts[index].value += 1;
  }
  return counts;
}

function csv(rows: Array<Array<string | number>>): string {
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function csvCell(value: string | number): string {
  const raw = String(value);
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function reportInfo(timezone: string, date: string): DailyReportInfo {
  const base = `/reports/${timezoneSlug(timezone)}/${date}`;
  return {
    date,
    timezone,
    opportunitiesCsvUrl: `${base}/opportunities.csv`,
    hourlyCsvUrl: `${base}/hourly-summary.csv`,
    summaryUrl: `${base}/daily-report.md`,
  };
}

function timezoneSlug(timezone: string): string {
  return timezone.replaceAll("/", "__").replace(/[^A-Za-z0-9_-]/g, "_");
}

function previousDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() - 1);
  return parsed.toISOString().slice(0, 10);
}

function validTimezone(value: string | undefined): value is string {
  if (!value || value.length > 64) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); return true; } catch { return false; }
}

export function systemTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(2).replace(".", ",")} %`;
}

function formatUsd(value: number): string {
  return `${value.toFixed(2).replace(".", ",")} USD`;
}

function formatDuration(value: number): string {
  return value >= 1_000 ? `${(value / 1_000).toFixed(1).replace(".", ",")} s` : `${Math.round(value)} ms`;
}
