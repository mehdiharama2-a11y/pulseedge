import { EXCHANGES, PAIRS, type Exchange, type Quote } from "@pulseedge/shared";

const BASE_PRICES = [64_000, 3_400, 145, 0.58, 0.14, 0.36, 27, 14, 72, 410];
const EXCHANGE_PHASE: Record<Exchange, number> = {
  binance: 0,
  okx: 1.1,
  bybit: 2.2,
  kraken: 3.3,
  coinbase: 4.4,
  kucoin: 5.5,
};

export class DemoFeed {
  private timer?: NodeJS.Timeout;
  private tick = 0;

  constructor(private readonly onQuote: (quote: Quote) => void) {}

  start(): void {
    // Seed every market synchronously so the first snapshot is immediately useful.
    for (let pairIndex = 0; pairIndex < PAIRS.length; pairIndex += 1) {
      this.publishPair(pairIndex);
    }
    this.timer = setInterval(() => {
      this.publishPair(this.tick % PAIRS.length);
      this.tick += 1;
    }, 90);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private publishPair(pairIndex: number): void {
    const now = Date.now();
    const marketWave = Math.sin(this.tick / 24 + pairIndex * 0.61) * 0.002;
    for (let exchangeIndex = 0; exchangeIndex < EXCHANGES.length; exchangeIndex += 1) {
      const exchange = EXCHANGES[exchangeIndex];
      const venueWave = Math.sin(this.tick / 15 + EXCHANGE_PHASE[exchange] + pairIndex * 0.29) * 0.0065;
      const microNoise = Math.sin(this.tick * 1.7 + exchangeIndex * 2.3 + pairIndex) * 0.00015;
      const mid = BASE_PRICES[pairIndex] * (1 + marketWave + venueWave + microNoise);
      const halfSpread = mid * (exchange === "coinbase" || exchange === "kraken" ? 0.00018 : 0.00008);
      this.onQuote({
        exchange,
        pair: PAIRS[pairIndex],
        bid: mid - halfSpread,
        ask: mid + halfSpread,
        sourceTimestamp: now,
        receivedAt: Date.now(),
      });
    }
  }
}
