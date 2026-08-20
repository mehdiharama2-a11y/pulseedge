import {
  EXCHANGES,
  type CanonicalPair,
  type Exchange,
  type MonitoredOpportunity,
  type OpportunityCapture,
  type OpportunityLifecycle,
  type Quote,
} from "@pulseedge/shared";
import { ENGINE_CONFIG, TAKER_FEES } from "./config.js";

type EngineEvent =
  | { type: "upsert"; opportunity: MonitoredOpportunity }
  | { type: "remove"; id: string; reason: "below-threshold" | "stale" | "invalid" }
  | { type: "capture"; capture: OpportunityCapture }
  | { type: "lifecycle.closed"; lifecycle: OpportunityLifecycle };

interface LifecycleState {
  lifecycleId: string;
  firstSeenAt: number;
  entryNetGain: number;
  maximumNetGain: number;
  finalNetGain: number;
  captureCount: number;
  cumulativePotentialGain: number;
  captureNetGainTotal: number;
  lastCaptureAt: number | null;
  lastCaptureBuyVersion: number;
  lastCaptureSellVersion: number;
  updateCount: number;
  quoteAgeTotalMs: number;
  maximumSourceSkewMs: number;
}

export class OpportunityEngine {
  private readonly quotes = new Map<string, Quote>();
  private readonly opportunities = new Map<string, MonitoredOpportunity>();
  private readonly lifecycleStates = new Map<string, LifecycleState>();
  private readonly quoteVersions = new Map<string, number>();
  private readonly exitTimers = new Map<string, NodeJS.Timeout>();
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private readonly staleTimer: NodeJS.Timeout;

  constructor() {
    this.staleTimer = setInterval(() => this.sweepStale(), ENGINE_CONFIG.staleSweepMs);
    this.staleTimer.unref();
  }

  onEvent(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  ingest(quote: Quote): void {
    if (!Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) || quote.bid <= 0 || quote.ask <= 0 || quote.ask < quote.bid) {
      return;
    }

    const key = this.quoteKey(quote.exchange, quote.pair);
    this.quotes.set(key, quote);
    this.quoteVersions.set(key, (this.quoteVersions.get(key) ?? 0) + 1);
    for (const other of EXCHANGES) {
      if (other === quote.exchange) continue;
      this.evaluate(quote.pair, quote.exchange, other);
      this.evaluate(quote.pair, other, quote.exchange);
    }
  }

  snapshot(): MonitoredOpportunity[] {
    return [...this.opportunities.values()].sort((a, b) => b.netGain - a.netGain);
  }

  stop(): void {
    clearInterval(this.staleTimer);
    for (const timer of this.exitTimers.values()) clearTimeout(timer);
  }

  private evaluate(pair: CanonicalPair, buyExchange: Exchange, sellExchange: Exchange): void {
    const id = this.opportunityId(pair, buyExchange, sellExchange);
    const buy = this.quotes.get(this.quoteKey(buyExchange, pair));
    const sell = this.quotes.get(this.quoteKey(sellExchange, pair));
    const now = Date.now();

    if (!buy || !sell || !this.quotesAreComparable(buy, sell, now)) {
      this.remove(id, "invalid");
      return;
    }

    const grossSpread = sell.bid / buy.ask - 1;
    const buyFee = TAKER_FEES[buyExchange];
    const sellFee = TAKER_FEES[sellExchange];
    const netGain = (sell.bid * (1 - sellFee)) / (buy.ask * (1 + buyFee)) - 1;
    const existing = this.opportunities.get(id);
    const shouldEnter = netGain >= ENGINE_CONFIG.entryThreshold;
    const shouldRemain = Boolean(existing) && netGain >= ENGINE_CONFIG.exitThreshold;

    if (!shouldEnter && !shouldRemain) {
      if (existing) this.beginExit(existing);
      return;
    }

    this.cancelExit(id);
    const buyVersion = this.quoteVersions.get(this.quoteKey(buyExchange, pair)) ?? 0;
    const sellVersion = this.quoteVersions.get(this.quoteKey(sellExchange, pair)) ?? 0;
    const state = this.lifecycleStates.get(id) ?? this.createLifecycleState(id, now, netGain);
    state.maximumNetGain = Math.max(state.maximumNetGain, netGain);
    state.finalNetGain = netGain;
    state.updateCount += 1;
    state.quoteAgeTotalMs += Math.max(now - buy.receivedAt, now - sell.receivedAt);
    state.maximumSourceSkewMs = Math.max(state.maximumSourceSkewMs, Math.abs(buy.sourceTimestamp - sell.sourceTimestamp));

    if (shouldEnter && this.canCapture(state, buyVersion, sellVersion, now)) {
      const gainUsd = ENGINE_CONFIG.capitalReferenceUsd * netGain;
      state.captureCount += 1;
      state.cumulativePotentialGain += gainUsd;
      state.captureNetGainTotal += netGain;
      state.lastCaptureAt = now;
      state.lastCaptureBuyVersion = buyVersion;
      state.lastCaptureSellVersion = sellVersion;
      this.emit({
        type: "capture",
        capture: {
          lifecycleId: state.lifecycleId,
          opportunityId: id,
          capturedAt: now,
          pair,
          exchangeBuy: buyExchange,
          exchangeSell: sellExchange,
          netGain,
          gainUsd,
          capitalReferenceUsd: 100,
          buyQuoteAgeMs: now - buy.receivedAt,
          sellQuoteAgeMs: now - sell.receivedAt,
          sourceSkewMs: Math.abs(buy.sourceTimestamp - sell.sourceTimestamp),
          captureIndex: state.captureCount,
        },
      });
    }

    const opportunity: MonitoredOpportunity = {
      id,
      pair,
      exchangeBuy: buyExchange,
      exchangeSell: sellExchange,
      buyAsk: buy.ask,
      sellBid: sell.bid,
      grossSpread,
      netGain,
      projectedGain100Usd: netGain * 100,
      buyTakerFee: buyFee,
      sellTakerFee: sellFee,
      buyQuoteAgeMs: now - buy.receivedAt,
      sellQuoteAgeMs: now - sell.receivedAt,
      sourceSkewMs: Math.abs(buy.sourceTimestamp - sell.sourceTimestamp),
      detectedAt: state.firstSeenAt,
      calculatedAt: now,
      status: shouldEnter ? "active" : "weakening",
      captureCount: state.captureCount,
      cumulativePotentialGain: state.cumulativePotentialGain,
      averageCaptureGain: state.captureCount ? state.cumulativePotentialGain / state.captureCount : 0,
      maximumNetGain: state.maximumNetGain,
      lastCaptureAt: state.lastCaptureAt,
    };

    this.opportunities.set(id, opportunity);
    this.emit({ type: "upsert", opportunity });
  }

  private beginExit(opportunity: MonitoredOpportunity): void {
    if (this.exitTimers.has(opportunity.id)) return;
    const weakening = { ...opportunity, status: "weakening" as const, calculatedAt: Date.now() };
    this.opportunities.set(opportunity.id, weakening);
    this.emit({ type: "upsert", opportunity: weakening });

    const timer = setTimeout(() => {
      this.exitTimers.delete(opportunity.id);
      this.remove(opportunity.id, "below-threshold");
    }, ENGINE_CONFIG.exitDelayMs);
    this.exitTimers.set(opportunity.id, timer);
  }

  private sweepStale(): void {
    const now = Date.now();
    for (const opportunity of this.opportunities.values()) {
      const buy = this.quotes.get(this.quoteKey(opportunity.exchangeBuy, opportunity.pair));
      const sell = this.quotes.get(this.quoteKey(opportunity.exchangeSell, opportunity.pair));
      if (!buy || !sell || now - buy.receivedAt > ENGINE_CONFIG.maxQuoteAgeMs || now - sell.receivedAt > ENGINE_CONFIG.maxQuoteAgeMs) {
        this.remove(opportunity.id, "stale");
      }
    }
  }

  private quotesAreComparable(buy: Quote, sell: Quote, now: number): boolean {
    return now - buy.receivedAt <= ENGINE_CONFIG.maxQuoteAgeMs
      && now - sell.receivedAt <= ENGINE_CONFIG.maxQuoteAgeMs
      && Math.abs(buy.receivedAt - sell.receivedAt) <= ENGINE_CONFIG.maxReceivedSkewMs;
  }

  private remove(id: string, reason: "below-threshold" | "stale" | "invalid"): void {
    const opportunity = this.opportunities.get(id);
    if (!opportunity) return;
    this.cancelExit(id);
    this.opportunities.delete(id);
    const state = this.lifecycleStates.get(id);
    if (state) {
      const now = Date.now();
      this.emit({
        type: "lifecycle.closed",
        lifecycle: {
          lifecycleId: state.lifecycleId,
          opportunityId: id,
          firstSeenAt: state.firstSeenAt,
          lastSeenAt: now,
          durationMs: now - state.firstSeenAt,
          pair: opportunity.pair,
          exchangeBuy: opportunity.exchangeBuy,
          exchangeSell: opportunity.exchangeSell,
          captureCount: state.captureCount,
          cumulativePotentialGain: state.cumulativePotentialGain,
          averageCaptureGain: state.captureCount ? state.cumulativePotentialGain / state.captureCount : 0,
          entryNetGain: state.entryNetGain,
          maximumNetGain: state.maximumNetGain,
          finalNetGain: state.finalNetGain,
          averageQuoteAgeMs: state.updateCount ? state.quoteAgeTotalMs / state.updateCount : 0,
          maximumSourceSkewMs: state.maximumSourceSkewMs,
          updateCount: state.updateCount,
          exitReason: reason,
        },
      });
      this.lifecycleStates.delete(id);
    }
    this.emit({ type: "remove", id, reason });
  }

  private createLifecycleState(id: string, now: number, netGain: number): LifecycleState {
    const state: LifecycleState = {
      lifecycleId: `${id}:${now}`,
      firstSeenAt: now,
      entryNetGain: netGain,
      maximumNetGain: netGain,
      finalNetGain: netGain,
      captureCount: 0,
      cumulativePotentialGain: 0,
      captureNetGainTotal: 0,
      lastCaptureAt: null,
      lastCaptureBuyVersion: -1,
      lastCaptureSellVersion: -1,
      updateCount: 0,
      quoteAgeTotalMs: 0,
      maximumSourceSkewMs: 0,
    };
    this.lifecycleStates.set(id, state);
    return state;
  }

  private canCapture(state: LifecycleState, buyVersion: number, sellVersion: number, now: number): boolean {
    if (state.captureCount === 0) return true;
    return now - (state.lastCaptureAt ?? 0) >= ENGINE_CONFIG.simulatedCaptureIntervalMs
      && buyVersion > state.lastCaptureBuyVersion
      && sellVersion > state.lastCaptureSellVersion;
  }

  private cancelExit(id: string): void {
    const timer = this.exitTimers.get(id);
    if (timer) clearTimeout(timer);
    this.exitTimers.delete(id);
  }

  private emit(event: EngineEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private quoteKey(exchange: Exchange, pair: CanonicalPair): string {
    return `${exchange}:${pair}`;
  }

  private opportunityId(pair: CanonicalPair, buy: Exchange, sell: Exchange): string {
    return `${pair}:${buy}->${sell}`;
  }
}
