import type { CanonicalPair, Exchange } from "@pulseedge/shared";

export const ENGINE_CONFIG = {
  entryThreshold: 0.005,
  exitThreshold: 0.004,
  exitDelayMs: 750,
  maxQuoteAgeMs: 1_500,
  maxReceivedSkewMs: 1_000,
  staleSweepMs: 250,
  simulatedCaptureIntervalMs: 1_000,
  capitalReferenceUsd: 100,
} as const;

// Conservative public base-tier taker fees. Keep the date visible in the UI.
export const FEE_SCHEDULE_UPDATED_AT = "2026-08-20";

export const TAKER_FEES: Record<Exchange, number> = {
  binance: 0.001,
  okx: 0.001,
  bybit: 0.001,
  kraken: 0.004,
  coinbase: 0.006,
  kucoin: 0.001,
};

export const SYMBOLS: Record<Exchange, Record<CanonicalPair, string>> = {
  binance: {
    "BTC-USDT": "BTCUSDT", "ETH-USDT": "ETHUSDT", "SOL-USDT": "SOLUSDT",
    "XRP-USDT": "XRPUSDT", "DOGE-USDT": "DOGEUSDT", "ADA-USDT": "ADAUSDT",
    "AVAX-USDT": "AVAXUSDT", "LINK-USDT": "LINKUSDT", "LTC-USDT": "LTCUSDT",
    "BCH-USDT": "BCHUSDT",
  },
  okx: {
    "BTC-USDT": "BTC-USDT", "ETH-USDT": "ETH-USDT", "SOL-USDT": "SOL-USDT",
    "XRP-USDT": "XRP-USDT", "DOGE-USDT": "DOGE-USDT", "ADA-USDT": "ADA-USDT",
    "AVAX-USDT": "AVAX-USDT", "LINK-USDT": "LINK-USDT", "LTC-USDT": "LTC-USDT",
    "BCH-USDT": "BCH-USDT",
  },
  bybit: {
    "BTC-USDT": "BTCUSDT", "ETH-USDT": "ETHUSDT", "SOL-USDT": "SOLUSDT",
    "XRP-USDT": "XRPUSDT", "DOGE-USDT": "DOGEUSDT", "ADA-USDT": "ADAUSDT",
    "AVAX-USDT": "AVAXUSDT", "LINK-USDT": "LINKUSDT", "LTC-USDT": "LTCUSDT",
    "BCH-USDT": "BCHUSDT",
  },
  kraken: {
    "BTC-USDT": "BTC/USDT", "ETH-USDT": "ETH/USDT", "SOL-USDT": "SOL/USDT",
    "XRP-USDT": "XRP/USDT", "DOGE-USDT": "DOGE/USDT", "ADA-USDT": "ADA/USDT",
    "AVAX-USDT": "AVAX/USDT", "LINK-USDT": "LINK/USDT", "LTC-USDT": "LTC/USDT",
    "BCH-USDT": "BCH/USDT",
  },
  coinbase: {
    "BTC-USDT": "BTC-USD", "ETH-USDT": "ETH-USD", "SOL-USDT": "SOL-USD",
    "XRP-USDT": "XRP-USD", "DOGE-USDT": "DOGE-USD", "ADA-USDT": "ADA-USD",
    "AVAX-USDT": "AVAX-USD", "LINK-USDT": "LINK-USD", "LTC-USDT": "LTC-USD",
    "BCH-USDT": "BCH-USD",
  },
  kucoin: {
    "BTC-USDT": "BTC-USDT", "ETH-USDT": "ETH-USDT", "SOL-USDT": "SOL-USDT",
    "XRP-USDT": "XRP-USDT", "DOGE-USDT": "DOGE-USDT", "ADA-USDT": "ADA-USDT",
    "AVAX-USDT": "AVAX-USDT", "LINK-USDT": "LINK-USDT", "LTC-USDT": "LTC-USDT",
    "BCH-USDT": "BCH-USDT",
  },
};

export function reverseSymbols(exchange: Exchange): Map<string, CanonicalPair> {
  return new Map(
    Object.entries(SYMBOLS[exchange]).map(([pair, symbol]) => [symbol, pair as CanonicalPair]),
  );
}
