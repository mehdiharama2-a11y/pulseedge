"use client";

import type { AnalyticsSnapshot, DistributionSlice } from "@pulseedge/shared";
import type { Translator } from "../lib/i18n";

const COLOR_COUNT = 6;

export function AnalyticsSection({ analytics, reportBaseUrl, locale, t }: { analytics: AnalyticsSnapshot; reportBaseUrl: string; locale: string; t: Translator }) {
  const hour = analytics.hour;
  const localized = (slices: DistributionSlice[]) => slices.map((slice) => ({ ...slice, label: translateSlice(slice.label, t) }));
  return (
    <section className="analytics-section">
      <div className="analytics-heading">
        <div>
          <p className="eyebrow">{t("hourlyAnalysis")}</p>
          <h2>{t("currentWindow")}</h2>
        </div>
        <div className="analytics-clock">
          <span>{analytics.timezone}</span>
          <strong>{hour.key.replace("T", " · ")}h</strong>
          <small>{t("continuousUpdate")}</small>
        </div>
      </div>

      <div className="donut-grid">
        <Donut
          title={t("byPair")}
          slices={localized(analytics.distributions.pairs)}
          center={[
            `${formatInteger(hour.uniqueOpportunities, locale)}`,
            t("opportunities"),
            `${formatPercent(hour.averageNetGain, locale)} ${t("averageSuffix")}`,
            `${formatUsd(hour.cumulativePotentialGain, locale)} ${t("cumulativeSuffix")}`,
          ]}
        />
        <Donut title={t("gainLevel")} slices={localized(analytics.distributions.gainBuckets)} center={[formatPercent(hour.averageNetGain, locale), t("averageNetGain"), t("fixed100")]} />
        <Donut title={t("buyExchanges")} slices={localized(analytics.distributions.buyExchanges)} center={[String(hour.captureCount), t("simulatedCaptures"), t("buyDirection")]} />
        <Donut title={t("sellExchanges")} slices={localized(analytics.distributions.sellExchanges)} center={[String(hour.captureCount), t("simulatedCaptures"), t("sellDirection")]} />
        <Donut title={t("gapLifetime")} slices={localized(analytics.distributions.durationBuckets)} center={[String(hour.uniqueOpportunities), t("uniqueCycles"), t("closedThisHour")]} />
        <Donut title={t("dataFreshness")} slices={localized(analytics.distributions.freshnessBuckets)} center={[String(hour.captureCount), t("captures"), t("comparableQuotes")]} />
      </div>

      <div className="daily-tape">
        <div><span>{t("today")}</span><strong>{t("uniqueOpportunities", { count: analytics.day.uniqueOpportunities })}</strong></div>
        <div><span>{t("simulatedCaptures")}</span><strong>{analytics.day.captureCount}</strong></div>
        <div><span>{t("theoreticalCumulative")}</span><strong className="positive">+{formatUsd(analytics.day.cumulativePotentialGain, locale)}</strong></div>
        <div><span>{t("theoreticalBalance")}</span><strong>{formatUsd(100 + analytics.day.cumulativePotentialGain, locale)}</strong></div>
      </div>

      {analytics.latestReport && (
        <div className="report-links">
          <span>{t("reportOf", { date: analytics.latestReport.date })}</span>
          <a href={`${reportBaseUrl}${analytics.latestReport.opportunitiesCsvUrl}`}>{t("opportunitiesCsv")}</a>
          <a href={`${reportBaseUrl}${analytics.latestReport.hourlyCsvUrl}`}>{t("hourlyCsv")}</a>
          <a href={`${reportBaseUrl}${analytics.latestReport.summaryUrl}`}>{t("dailyReport")}</a>
        </div>
      )}
    </section>
  );
}

function Donut({ title, slices, center }: { title: string; slices: DistributionSlice[]; center: string[] }) {
  const total = slices.reduce((sum, item) => sum + item.value, 0);
  let cursor = 0;
  const segments = slices.map((slice, index) => {
    const percentage = total ? (slice.value / total) * 100 : 0;
    const offset = -cursor;
    cursor += percentage;
    return { ...slice, percentage, offset, color: index % COLOR_COUNT };
  });

  return (
    <article className="donut-card">
      <div className="donut-copy">
        <p>{title}</p>
        <div className="donut-legend">
          {slices.map((slice, index) => (
            <span key={slice.label}><i className={`chart-color-${index % COLOR_COUNT}`} />{slice.label}<strong>{total ? Math.round((slice.value / total) * 100) : 0} %</strong></span>
          ))}
          {!slices.length && <small>—</small>}
        </div>
      </div>
      <div className="donut">
        <svg className="donut-chart" viewBox="0 0 100 100" aria-hidden="true">
          <circle className="donut-track" cx="50" cy="50" r="44" pathLength="100" />
          {segments.map((segment) => (
            <circle
              className={`donut-segment chart-stroke-${segment.color}`}
              cx="50"
              cy="50"
              r="44"
              pathLength="100"
              strokeDasharray={`${segment.percentage} ${100 - segment.percentage}`}
              strokeDashoffset={segment.offset}
              key={segment.label}
            />
          ))}
        </svg>
        <div>
          {center.map((line, index) => index === 0 ? <strong key={line}>{line}</strong> : <span key={`${line}-${index}`}>{line}</span>)}
        </div>
      </div>
    </article>
  );
}

function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatUsd(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(value);
}

function formatInteger(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

function translateSlice(label: string, t: Translator): string {
  const keys = new Set([
    "other", "gain_050_060", "gain_060_080", "gain_080_100", "gain_gt_100",
    "duration_lt_1s", "duration_1_3s", "duration_3_10s", "duration_10_30s", "duration_gt_30s",
    "fresh_lt_100", "fresh_100_250", "fresh_250_500", "fresh_500_1000", "fresh_gt_1000",
  ]);
  return keys.has(label) ? t(label as Parameters<Translator>[0]) : label;
}
