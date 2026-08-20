import WebSocket, { type RawData } from "ws";
import { PAIRS, type CanonicalPair, type Exchange, type FeedStatus, type Quote } from "@pulseedge/shared";
import { reverseSymbols, SYMBOLS } from "./config.js";

type JsonRecord = Record<string, unknown>;

interface FeedSpec {
  exchange: Exchange;
  resolveUrl: () => string | ResolvedConnection | Promise<string | ResolvedConnection>;
  subscribe: (socket: WebSocket) => void;
  parse: (message: JsonRecord, receivedAt: number) => Quote[];
  heartbeat?: (socket: WebSocket) => void;
  heartbeatMs?: number;
}

interface ResolvedConnection {
  url: string;
  heartbeatMs?: number;
  heartbeatTimeoutMs?: number;
}

export class LiveFeedManager {
  private readonly feeds: ManagedFeed[];

  constructor(
    exchanges: Exchange[],
    onQuote: (quote: Quote) => void,
    onStatus: (status: FeedStatus) => void,
  ) {
    const specs = createSpecs();
    this.feeds = exchanges.map((exchange) => new ManagedFeed(specs[exchange], onQuote, onStatus));
  }

  start(): void {
    for (const feed of this.feeds) feed.start();
  }

  stop(): void {
    for (const feed of this.feeds) feed.stop();
  }
}

class ManagedFeed {
  private socket?: WebSocket;
  private reconnectTimer?: NodeJS.Timeout;
  private heartbeatTimer?: NodeJS.Timeout;
  private reconnectAttempt = 0;
  private reconnectCount = 0;
  private stopped = true;
  private connectedAt?: number;
  private lastMessageAt?: number;
  private lastPingAt?: number;
  private lastPongAt?: number;
  private heartbeatRttMs?: number;
  private activeHeartbeatMs = 20_000;
  private activeHeartbeatTimeoutMs = 45_000;

  constructor(
    private readonly spec: FeedSpec,
    private readonly onQuote: (quote: Quote) => void,
    private readonly onStatus: (status: FeedStatus) => void,
  ) {}

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.socket?.close();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.setStatus(this.reconnectAttempt ? "reconnecting" : "connecting");

    try {
      const resolved = await this.spec.resolveUrl();
      const connection = typeof resolved === "string" ? { url: resolved } : resolved;
      const url = connection.url;
      this.activeHeartbeatMs = connection.heartbeatMs ?? this.spec.heartbeatMs ?? 20_000;
      this.activeHeartbeatTimeoutMs = connection.heartbeatTimeoutMs ?? Math.max(this.activeHeartbeatMs * 2.2, 30_000);
      if (this.stopped) return;
      const socket = new WebSocket(url, { handshakeTimeout: 10_000 });
      this.socket = socket;

      socket.on("open", () => {
        this.reconnectAttempt = 0;
        this.connectedAt = Date.now();
        this.lastMessageAt = Date.now();
        this.setStatus("connected");
        this.spec.subscribe(socket);
        this.heartbeatTimer = setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN) return;
          const now = Date.now();
          if (this.lastMessageAt && now - this.lastMessageAt > this.activeHeartbeatTimeoutMs) {
            this.setStatus("reconnecting", `Flux silencieux depuis ${now - this.lastMessageAt} ms`);
            socket.terminate();
            return;
          }
          if (this.spec.heartbeat) {
            this.lastPingAt = now;
            this.spec.heartbeat(socket);
          }
          this.setStatus("connected");
        }, this.activeHeartbeatMs);
      });

      socket.on("message", (raw: RawData) => {
        try {
          const payload = raw.toString();
          this.lastMessageAt = Date.now();
          if (payload === "pong") {
            this.markPong();
            return;
          }
          const message = JSON.parse(payload) as JsonRecord;
          if (isApplicationPong(message)) {
            this.markPong();
            return;
          }
          for (const quote of this.spec.parse(message, Date.now())) this.onQuote(quote);
        } catch (error) {
          this.setStatus("connected", `Message ignoré: ${errorMessage(error)}`);
        }
      });

      socket.on("pong", () => {
        this.lastMessageAt = Date.now();
        this.markPong();
      });

      socket.on("error", (error) => {
        this.setStatus("reconnecting", error.message);
      });

      socket.on("close", () => this.scheduleReconnect());
    } catch (error) {
      this.setStatus("reconnecting", errorMessage(error));
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    const delay = Math.min(30_000, 500 * 2 ** Math.min(this.reconnectAttempt, 6));
    this.reconnectAttempt += 1;
    this.reconnectCount += 1;
    this.setStatus("reconnecting", `Nouvelle tentative dans ${delay} ms`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect();
    }, delay);
  }

  private setStatus(status: FeedStatus["status"], message?: string): void {
    this.onStatus({
      exchange: this.spec.exchange,
      status,
      message,
      updatedAt: Date.now(),
      connectedAt: this.connectedAt,
      lastMessageAt: this.lastMessageAt,
      lastPongAt: this.lastPongAt,
      heartbeatRttMs: this.heartbeatRttMs,
      reconnectCount: this.reconnectCount,
    });
  }

  private markPong(): void {
    const now = Date.now();
    this.lastPongAt = now;
    if (this.lastPingAt) this.heartbeatRttMs = Math.max(0, now - this.lastPingAt);
    this.setStatus("connected");
  }
}

function createSpecs(): Record<Exchange, FeedSpec> {
  const reverse = {
    binance: reverseSymbols("binance"),
    okx: reverseSymbols("okx"),
    bybit: reverseSymbols("bybit"),
    kraken: reverseSymbols("kraken"),
    coinbase: reverseSymbols("coinbase"),
    kucoin: reverseSymbols("kucoin"),
  };

  return {
    binance: {
      exchange: "binance",
      resolveUrl: () => {
        const streams = PAIRS.map((pair) => `${SYMBOLS.binance[pair].toLowerCase()}@bookTicker`).join("/");
        return `wss://stream.binance.com:9443/stream?streams=${streams}`;
      },
      subscribe: () => undefined,
      parse: (message, receivedAt) => {
        const data = asRecord(message.data);
        const pair = reverse.binance.get(asString(data.s));
        return pair ? [quote("binance", pair, data.b, data.a, data.E, receivedAt)] : [];
      },
      heartbeat: (socket) => socket.ping(),
    },
    okx: {
      exchange: "okx",
      resolveUrl: () => "wss://ws.okx.com:8443/ws/v5/public",
      subscribe: (socket) => socket.send(JSON.stringify({
        op: "subscribe",
        args: PAIRS.map((pair) => ({ channel: "tickers", instId: SYMBOLS.okx[pair] })),
      })),
      parse: (message, receivedAt) => asArray(message.data).flatMap((item) => {
        const data = asRecord(item);
        const pair = reverse.okx.get(asString(data.instId));
        return pair ? [quote("okx", pair, data.bidPx, data.askPx, data.ts, receivedAt)] : [];
      }),
      heartbeat: (socket) => socket.send("ping"),
    },
    bybit: {
      exchange: "bybit",
      resolveUrl: () => "wss://stream.bybit.com/v5/public/spot",
      subscribe: (socket) => socket.send(JSON.stringify({
        op: "subscribe",
        args: PAIRS.map((pair) => `tickers.${SYMBOLS.bybit[pair]}`),
      })),
      parse: (message, receivedAt) => {
        const data = asRecord(message.data);
        const pair = reverse.bybit.get(asString(data.symbol));
        return pair ? [quote("bybit", pair, data.bid1Price, data.ask1Price, message.ts, receivedAt)] : [];
      },
      heartbeat: (socket) => socket.send(JSON.stringify({ op: "ping" })),
    },
    kraken: {
      exchange: "kraken",
      resolveUrl: () => "wss://ws.kraken.com/v2",
      subscribe: (socket) => socket.send(JSON.stringify({
        method: "subscribe",
        params: { channel: "ticker", symbol: PAIRS.map((pair) => SYMBOLS.kraken[pair]), snapshot: true },
      })),
      parse: (message, receivedAt) => asArray(message.data).flatMap((item) => {
        const data = asRecord(item);
        const pair = reverse.kraken.get(asString(data.symbol));
        return pair ? [quote("kraken", pair, data.bid, data.ask, Date.parse(asString(data.timestamp)), receivedAt)] : [];
      }),
      heartbeat: (socket) => socket.send(JSON.stringify({ method: "ping", req_id: Date.now() })),
    },
    coinbase: {
      exchange: "coinbase",
      resolveUrl: () => "wss://advanced-trade-ws.coinbase.com",
      subscribe: (socket) => {
        const product_ids = PAIRS.map((pair) => SYMBOLS.coinbase[pair]);
        socket.send(JSON.stringify({ type: "subscribe", channel: "ticker", product_ids }));
        socket.send(JSON.stringify({ type: "subscribe", channel: "heartbeats", product_ids: [] }));
      },
      parse: (message, receivedAt) => asArray(message.events).flatMap((event) => {
        const eventData = asRecord(event);
        return asArray(eventData.tickers).flatMap((item) => {
          const data = asRecord(item);
          const pair = reverse.coinbase.get(asString(data.product_id));
          return pair ? [quote("coinbase", pair, data.best_bid, data.best_ask, Date.parse(asString(message.timestamp)), receivedAt)] : [];
        });
      }),
    },
    kucoin: {
      exchange: "kucoin",
      resolveUrl: resolveKuCoinUrl,
      subscribe: (socket) => socket.send(JSON.stringify({
        id: String(Date.now()),
        type: "subscribe",
        topic: `/market/ticker:${PAIRS.map((pair) => SYMBOLS.kucoin[pair]).join(",")}`,
        privateChannel: false,
        response: true,
      })),
      parse: (message, receivedAt) => {
        const data = asRecord(message.data);
        const topicSymbol = asString(message.topic).split(":").at(-1) ?? "";
        const symbol = asString(data.symbol) || topicSymbol;
        const pair = reverse.kucoin.get(symbol);
        return pair ? [quote("kucoin", pair, data.bestBid, data.bestAsk, data.time, receivedAt)] : [];
      },
      heartbeat: (socket) => socket.send(JSON.stringify({ id: String(Date.now()), type: "ping" })),
      heartbeatMs: 18_000,
    },
  };
}

async function resolveKuCoinUrl(): Promise<ResolvedConnection> {
  const response = await fetch("https://api.kucoin.com/api/v1/bullet-public", { method: "POST" });
  if (!response.ok) throw new Error(`KuCoin bootstrap HTTP ${response.status}`);
  const body = await response.json() as {
    data?: {
      token?: string;
      instanceServers?: Array<{ endpoint?: string; pingInterval?: number; pingTimeout?: number }>;
    };
  };
  const token = body.data?.token;
  const server = body.data?.instanceServers?.[0];
  const endpoint = server?.endpoint;
  if (!token || !endpoint) throw new Error("Réponse bootstrap KuCoin invalide");
  return {
    url: `${endpoint}?token=${encodeURIComponent(token)}&connectId=${crypto.randomUUID()}`,
    heartbeatMs: server.pingInterval ? Math.max(5_000, server.pingInterval - 2_000) : 18_000,
    heartbeatTimeoutMs: server.pingTimeout ? Math.max(10_000, server.pingTimeout + 5_000) : 45_000,
  };
}

function quote(
  exchange: Exchange,
  pair: CanonicalPair,
  bidValue: unknown,
  askValue: unknown,
  timestampValue: unknown,
  receivedAt: number,
): Quote {
  const timestamp = Number(timestampValue);
  return {
    exchange,
    pair,
    bid: Number(bidValue),
    ask: Number(askValue),
    sourceTimestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : receivedAt,
    receivedAt,
  };
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isApplicationPong(message: JsonRecord): boolean {
  return message.type === "pong"
    || message.op === "pong"
    || message.ret_msg === "pong"
    || message.ret_msg === "Pong"
    || message.method === "pong";
}
