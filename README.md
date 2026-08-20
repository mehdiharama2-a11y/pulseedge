# PulseEdge

**Real-time cross-exchange arbitrage opportunity monitoring.**

PulseEdge monitors bid/ask price gaps across six centralized exchanges. V1 identifies indicative opportunities with a net gain of at least 0.50% after taker fees. It does not place orders.

## Quick start

Requirement: Node.js 22 or later.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The gateway listens on `ws://localhost:8787` and exposes a public health check at [http://localhost:8787/health](http://localhost:8787/health).

Demo mode is enabled by default. It produces a deterministic, realistic feed so the application can be evaluated without depending on CEX API availability or geographic restrictions.

The dashboard automatically detects the browser's IANA time zone (`Africa/Casablanca`, `Asia/Tokyo`, and others) and sends it to the gateway. No manual time-zone configuration is required.

The security model and production checklist are documented in [`SECURITY.md`](SECURITY.md). In production, `NEXT_PUBLIC_GATEWAY_URL` must use `wss://`, and `ALLOWED_ORIGINS` must contain the dashboard's exact HTTPS origin.

The interface also detects the browser language on first launch. The header selector switches instantly between English, Español, Français, and Deutsch, and stores the preference locally.

## Live mode

```bash
DATA_MODE=live npm run dev
```

To enable only selected exchanges:

```bash
DATA_MODE=live ENABLED_EXCHANGES=binance,okx,bybit npm run dev
```

Each adapter opens a public connection and subscribes to the ten configured markets. The connection manager implements exchange-specific heartbeats, silence detection, and exponential reconnection. Exchange listings and API formats may change, so symbol mappings and fee assumptions should be verified before any live demonstration.

## Architecture

```text
6 public CEX feeds ──► quote normalization ──► incremental engine
                                                    │
                                         net gain ≥ 0.50%
                                                    │
                                           gateway WebSocket
                                                    │
                                           Next.js dashboard
```

The engine recalculates only the directions affected by each incoming quote. It does not wait for a publication interval. The browser processes every event and applies visual updates on the next `requestAnimationFrame`; this rendering optimization is not part of the monitoring critical path.

Stability rules:

- enter at a net gain of 0.50%;
- remain visible down to 0.40%;
- remove after 750 ms below the exit threshold;
- expire when either quote is older than 1,500 ms;
- reject comparisons when quote reception times differ by more than 1,000 ms;
- keep a stable ID in the form `pair:buy_exchange->sell_exchange`.

The engine retains every eligible opportunity in memory, while the dashboard displays only the top 20 after filtering.

## Simulation and analytics

V1 uses a fixed reference capital of USD 100, theoretically reused without compounding. A simulated capture is counted only when both quotes have changed since the previous capture, the net gain remains at least 0.50%, and at least one second has elapsed. This counter does not represent real order execution or realized profit.

Statistics are calculated for the current local hour and finalized whenever the hour changes. Six donut charts show distributions by pair, gain range, buy exchange, sell exchange, opportunity lifetime, and quote freshness.

Captures and opportunity lifecycles are persisted under `data/`. At midnight in every active time zone, the gateway automatically generates:

```text
data/reports/<time-zone>/<date>/
├── opportunities.csv
├── hourly-summary.csv
└── daily-report.md
```

Report generation is idempotent. If the gateway was offline at midnight, it generates the missing report on the next startup. Download links are exposed in the dashboard.

## Explicit assumptions and limitations

- Capital is assumed to be pre-positioned on every exchange.
- Coinbase USD markets are normalized to USDT without a dynamic USD/USDT adjustment.
- Opportunities use the best ask for buying and the best bid for selling.
- The USD 100 projection is linear and does not model order-book depth, slippage, account balances, or partial fills.
- Fees are conservative taker-fee assumptions configured in `apps/gateway/src/config.ts`.
- PulseEdge is a monitoring tool, not financial advice or an execution engine.

## Connection health

Each adapter maintains its connection using the heartbeat mechanism required by its CEX. A watchdog closes only a feed that remains silent beyond its allowed timeout, then applies exponential reconnection. KuCoin uses the `pingInterval` and `pingTimeout` values returned by its bootstrap endpoint.

The public `/health` endpoint exposes only availability and operating mode. Detailed diagnostics are available at `/internal/health` and require `Authorization: Bearer <HEALTH_TOKEN>`.

## Commands

```bash
npm run dev        # gateway and frontend
npm run test       # engine, protocol, and security checks
npm run typecheck  # full TypeScript validation
npm run build      # production builds
```

## Project structure

```text
apps/gateway/      CEX ingestion, engine, demo mode, and public WebSocket
apps/web/          Next.js dashboard
packages/shared/   shared TypeScript contracts
```

V2 may add order-book depth simulation, authenticated balance tracking, and controlled execution. These capabilities are intentionally excluded from V1.
