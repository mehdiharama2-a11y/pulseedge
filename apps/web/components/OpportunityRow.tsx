"use client";

import { memo } from "react";
import { EXCHANGE_LABELS, type MonitoredOpportunity } from "@pulseedge/shared";
import type { Translator } from "../lib/i18n";

export const OpportunityRow = memo(function OpportunityRow({
  opportunity,
  rank,
  now,
  locale,
  t,
}: {
  opportunity: MonitoredOpportunity;
  rank: number;
  now: number;
  locale: string;
  t: Translator;
}) {
  const currentAge = Math.max(opportunity.buyQuoteAgeMs, opportunity.sellQuoteAgeMs) + Math.max(0, now - opportunity.calculatedAt);
  return (
    <tr className="opportunity-row" data-status={opportunity.status}>
      <td className="rank-col"><span>{String(rank).padStart(2, "0")}</span></td>
      <td><strong className="pair">{opportunity.pair.replace("-", " / ")}</strong></td>
      <td>
        <div className="venue"><span className={`venue-icon ${opportunity.exchangeBuy}`}>{EXCHANGE_LABELS[opportunity.exchangeBuy].at(0)}</span><strong>{EXCHANGE_LABELS[opportunity.exchangeBuy]}</strong></div>
        <small className="price">Ask {formatPrice(opportunity.buyAsk)}</small>
      </td>
      <td>
        <div className="venue"><span className={`venue-icon ${opportunity.exchangeSell}`}>{EXCHANGE_LABELS[opportunity.exchangeSell].at(0)}</span><strong>{EXCHANGE_LABELS[opportunity.exchangeSell]}</strong></div>
        <small className="price">Bid {formatPrice(opportunity.sellBid)}</small>
      </td>
      <td className="numeric muted-number">{formatPercent(opportunity.grossSpread, locale)}</td>
      <td className="numeric gain">+{formatPercent(opportunity.netGain, locale)}</td>
      <td className="numeric projection">+{formatUsd(opportunity.projectedGain100Usd, locale)}</td>
      <td className="numeric capture-count">{opportunity.captureCount}×</td>
      <td className="numeric projection">+{formatUsd(opportunity.cumulativePotentialGain, locale)}</td>
      <td className="numeric freshness">{formatDuration(now - opportunity.detectedAt)}</td>
      <td className="numeric freshness" data-stale={currentAge > 1_000}>{currentAge < 1_000 ? `${Math.round(currentAge)} ms` : `${(currentAge / 1_000).toFixed(1)} s`}</td>
      <td><span className="status-pill" data-status={opportunity.status}><i />{opportunity.status === "active" ? t("active") : t("weakening")}</span></td>
    </tr>
  );
});

function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatUsd(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatPrice(value: number): string {
  const decimals = value >= 1_000 ? 2 : value >= 1 ? 4 : 6;
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: decimals }).format(value);
}

function formatDuration(value: number): string {
  if (value < 1_000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1_000).toFixed(1)} s`;
  return `${Math.floor(value / 60_000)}m ${Math.floor((value % 60_000) / 1_000)}s`;
}
