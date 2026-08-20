"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EXCHANGE_LABELS,
  PAIRS,
  type AnalyticsSnapshot,
  type Exchange,
  type FeedStatus,
  type MonitoredOpportunity,
} from "@pulseedge/shared";
import { OpportunityRow } from "./OpportunityRow";
import { AnalyticsSection } from "./AnalyticsSection";
import { LANGUAGES, LANGUAGE_LABELS, type Language, useI18n } from "../lib/i18n";
import { parseServerEvent } from "../lib/protocol";

const CONFIGURED_GATEWAY_URL = process.env.NEXT_PUBLIC_GATEWAY_URL ?? "ws://localhost:8787";
const REPORT_BASE_URL = CONFIGURED_GATEWAY_URL.replace(/^ws/, "http").replace(/\/$/, "");

type ConnectionState = "connecting" | "connected" | "disconnected";

export function Dashboard() {
  const { language, locale, setLanguage, t } = useI18n();
  const opportunityMap = useRef(new Map<string, MonitoredOpportunity>());
  const frame = useRef<number | null>(null);
  const [opportunities, setOpportunities] = useState<MonitoredOpportunity[]>([]);
  const [feeds, setFeeds] = useState<FeedStatus[]>([]);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [lastMessageAt, setLastMessageAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [pairFilter, setPairFilter] = useState("all");
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);

  const commitRows = useCallback(() => {
    frame.current = null;
    setOpportunities(
      [...opportunityMap.current.values()].sort((a, b) => b.netGain - a.netGain || a.id.localeCompare(b.id)),
    );
  }, []);

  const schedulePaint = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(commitRows);
  }, [commitRows]);

  useEffect(() => {
    let socket: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let attempt = 0;
    let invalidMessages = 0;

    const connect = () => {
      if (stopped) return;
      setConnection("connecting");
      let gatewayUrl: URL;
      try {
        gatewayUrl = new URL(CONFIGURED_GATEWAY_URL);
        if (gatewayUrl.protocol !== "ws:" && gatewayUrl.protocol !== "wss:") throw new Error("Invalid WebSocket protocol");
        if (window.location.protocol === "https:" && gatewayUrl.protocol === "ws:") gatewayUrl.protocol = "wss:";
      } catch {
        setConnection("disconnected");
        return;
      }
      gatewayUrl.searchParams.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
      socket = new WebSocket(gatewayUrl);

      socket.addEventListener("open", () => {
        attempt = 0;
        setConnection("connected");
      });

      socket.addEventListener("message", (event) => {
        const message = parseServerEvent(event.data);
        if (!message) {
          invalidMessages += 1;
          if (invalidMessages >= 3) socket?.close(1008, "Invalid server protocol");
          return;
        }
        invalidMessages = 0;
        setLastMessageAt(Date.now());
        if (message.type === "hello") setMode(message.mode);
        if (message.type === "snapshot") {
          opportunityMap.current = new Map(message.opportunities.map((item) => [item.id, item]));
          setFeeds(message.feeds);
          schedulePaint();
        }
        if (message.type === "opportunity.upsert") {
          opportunityMap.current.set(message.opportunity.id, message.opportunity);
          schedulePaint();
        }
        if (message.type === "opportunity.remove") {
          opportunityMap.current.delete(message.id);
          schedulePaint();
        }
        if (message.type === "feed.status") {
          setFeeds((current) => {
            const next = new Map(current.map((feed) => [feed.exchange, feed]));
            next.set(message.feed.exchange, message.feed);
            return [...next.values()];
          });
        }
        if (message.type === "analytics.snapshot") setAnalytics(message.analytics);
      });

      socket.addEventListener("close", () => {
        if (stopped) return;
        setConnection("disconnected");
        const delay = Math.min(15_000, 500 * 2 ** Math.min(attempt, 5));
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      });

      socket.addEventListener("error", () => socket?.close());
    };

    connect();
    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      socket?.close();
    };
  }, [schedulePaint]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const filtered = useMemo(
    () => pairFilter === "all" ? opportunities : opportunities.filter((item) => item.pair === pairFilter),
    [opportunities, pairFilter],
  );
  const visibleOpportunities = filtered.slice(0, 20);
  const best = opportunities[0];
  const streamHealthy = connection === "connected" && now - lastMessageAt < 10_000;

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label={t("home")}>
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>PULSEEDGE</span>
        </a>
        <div className="top-actions">
          <label className="language-picker">
            <span>{t("language")}</span>
            <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
              {LANGUAGES.map((item) => <option value={item} key={item}>{LANGUAGE_LABELS[item]}</option>)}
            </select>
          </label>
          <div className="stream-state" data-state={streamHealthy ? "live" : connection}>
            <span className="pulse" />
            {streamHealthy ? t("streamLive") : connection === "connecting" ? t("connecting") : t("offline")}
          </div>
        </div>
      </header>

      <section className="hero" id="top">
        <div>
          <p className="eyebrow">{t("heroKicker")}</p>
          <h1>{t("heroLine1")}<br /><em>{t("heroLine2")}</em></h1>
          <p className="lede">{t("lede")}</p>
        </div>
        <div className="hero-aside">
          <span className="mode-badge">{mode === "demo" ? t("demoMode") : t("liveData")}</span>
          <p>{t("entryThreshold")}</p>
          <strong>≥ 0,50<span>%</span></strong>
          <small>{t("exitThreshold")}</small>
        </div>
      </section>

      <section className="metrics" aria-label={t("monitoringSummary")}>
        <Metric label={t("activeOpportunities")} value={String(opportunities.length).padStart(2, "0")} detail={t("shownTop20", { count: Math.min(filtered.length, 20) })} />
        <Metric label={t("bestNetGain")} value={best ? formatPercent(best.netGain, locale) : "—"} detail={best ? best.pair.replace("-", " / ") : t("waiting")} accent />
        <Metric label={t("hourlyCaptures")} value={analytics ? String(analytics.hour.captureCount) : "—"} detail={analytics ? t("averageNet", { value: formatPercent(analytics.hour.averageNetGain, locale) }) : t("calculating")} />
        <Metric label={t("cumulativeToday")} value={analytics ? formatUsd(analytics.day.cumulativePotentialGain, locale) : "—"} detail={t("fixedBase")} accent />
      </section>

      <section className="feed-strip" aria-label={t("exchangeStatus")}>
        {feeds.map((feed) => (
          <span className="feed" data-status={feed.status} key={feed.exchange} title={feed.message}>
            <i />{EXCHANGE_LABELS[feed.exchange]}
            {feed.heartbeatRttMs !== undefined && <small>{feed.heartbeatRttMs} ms</small>}
          </span>
        ))}
      </section>

      <section className="board">
        <div className="board-heading">
          <div>
            <p className="eyebrow">{t("liveBoard")}</p>
            <h2>{t("detectedOpportunities")}</h2>
          </div>
          <label className="pair-filter">
            <span>{t("pair")}</span>
            <select value={pairFilter} onChange={(event) => setPairFilter(event.target.value)}>
              <option value="all">{t("allPairs")}</option>
              {PAIRS.map((pair) => <option value={pair} key={pair}>{pair.replace("-", " / ")}</option>)}
            </select>
          </label>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="rank-col">#</th>
                <th>{t("pair")}</th>
                <th>{t("buy")}</th>
                <th>{t("sell")}</th>
                <th className="numeric">{t("grossSpread")}</th>
                <th className="numeric">{t("netGain")}</th>
                <th className="numeric">{t("on100")}</th>
                <th className="numeric">{t("captures")}</th>
                <th className="numeric">{t("cumulativeGain")}</th>
                <th className="numeric">{t("duration")}</th>
                <th className="numeric">{t("freshness")}</th>
                <th>{t("status")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleOpportunities.map((opportunity, index) => (
                <OpportunityRow key={opportunity.id} opportunity={opportunity} rank={index + 1} now={now} locale={locale} t={t} />
              ))}
            </tbody>
          </table>
          {visibleOpportunities.length === 0 && (
            <div className="empty-state">
              <span className="radar" />
              <strong>{t("monitoring")}</strong>
              <p>{t("noGap")}</p>
            </div>
          )}
        </div>
        {filtered.length > 20 && <p className="top20-note">{t("top20Note", { count: filtered.length })}</p>}
      </section>

      {analytics && <AnalyticsSection analytics={analytics} reportBaseUrl={REPORT_BASE_URL} locale={locale} t={t} />}

      <footer>
        <p><strong>{t("indicativeData")}</strong> {t("disclaimer")}</p>
        <p>{t("feeDisclosure")}</p>
      </footer>
    </main>
  );
}

function Metric({ label, value, detail, accent = false }: { label: string; value: string; detail: string; accent?: boolean }) {
  return (
    <article className="metric" data-accent={accent}>
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatUsd(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}
