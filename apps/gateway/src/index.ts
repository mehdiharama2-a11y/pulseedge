import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import { EXCHANGES, type Exchange, type FeedStatus, type Quote, type ServerEvent } from "@pulseedge/shared";
import { DemoFeed } from "./demo-feed.js";
import { OpportunityEngine } from "./engine.js";
import { LiveFeedManager } from "./live-feeds.js";
import { AnalyticsStore, systemTimezone } from "./analytics.js";
import {
  applyCors,
  applyGatewayHeaders,
  bearerAuthorized,
  clientIp,
  loadSecurityConfig,
  originAllowed,
  SlidingWindowLimiter,
} from "./security.js";

const port = positiveInteger(process.env.GATEWAY_PORT, 8787);
const host = process.env.GATEWAY_HOST?.trim() || "127.0.0.1";
const mode = process.env.DATA_MODE === "live" ? "live" : "demo";
const enabledExchanges = parseExchanges(process.env.ENABLED_EXCHANGES);
const security = loadSecurityConfig();
const engine = new OpportunityEngine();
const feeds = new Map<Exchange, FeedStatus>();
const quoteMetrics = new Map<Exchange, { count: number; lastReceivedAt: number }>();
const clientTimezones = new WeakMap<WebSocket, string>();
const clientIps = new WeakMap<WebSocket, string>();
const connectionCounts = new Map<string, number>();
const alive = new WeakMap<WebSocket, boolean>();
const slowClientStrikes = new WeakMap<WebSocket, number>();
const httpLimiter = new SlidingWindowLimiter(120, 60_000);
const reportLimiter = new SlidingWindowLimiter(20, 60_000);
const upgradeLimiter = new SlidingWindowLimiter(30, 60_000);
const analytics = new AnalyticsStore((report) => broadcast({ type: "report.ready", report }));

for (const exchange of enabledExchanges) {
  feeds.set(exchange, { exchange, status: mode === "demo" ? "demo" : "connecting", updatedAt: Date.now() });
}

const server = createServer((request, response) => {
  applyGatewayHeaders(response);
  const ip = clientIp(request, security.trustProxy);
  if (!httpLimiter.accept(ip)) return json(response, 429, { error: "rate_limited" }, { "retry-after": "60" });
  if (!request.url || request.url.length > 2_048) return json(response, 414, { error: "uri_too_long" });

  let url: URL;
  try {
    url = new URL(request.url, "http://gateway.local");
  } catch {
    return json(response, 400, { error: "bad_request" });
  }

  const corsAllowed = applyCors(request, response, security);
  if (request.method === "OPTIONS") {
    response.writeHead(corsAllowed ? 204 : 403).end();
    return;
  }
  if (request.method !== "GET") return json(response, 405, { error: "method_not_allowed" }, { allow: "GET, OPTIONS" });

  const reportPath = analytics.resolveReportPath(url.pathname);
  if (reportPath) {
    if (!reportLimiter.accept(ip)) return json(response, 429, { error: "rate_limited" }, { "retry-after": "60" });
    const extension = path.extname(reportPath);
    response.writeHead(200, {
      "content-type": extension === ".csv" ? "text/csv; charset=utf-8" : "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${path.basename(reportPath)}"`,
    });
    response.end(readFileSync(reportPath));
    return;
  }

  if (url.pathname === "/health") return json(response, 200, { ok: true, mode });
  if (url.pathname === "/internal/health") {
    if (!bearerAuthorized(request.headers.authorization, security.healthToken)) {
      return json(response, security.healthToken ? 401 : 404, { error: "not_found" });
    }
    return json(response, 200, {
      ok: true,
      mode,
      opportunities: engine.snapshot().length,
      feeds: [...feeds.values()],
      quotes: Object.fromEntries(quoteMetrics),
      timezone: systemTimezone(),
      websocketClients: webSockets.clients.size,
    });
  }
  return json(response, 404, { error: "not_found" });
});

server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.keepAliveTimeout = 5_000;
server.maxRequestsPerSocket = 100;
server.maxHeadersCount = 64;

const webSockets = new WebSocketServer({
  noServer: true,
  maxPayload: 64 * 1_024,
  perMessageDeflate: false,
  clientTracking: true,
});

server.on("upgrade", (request, socket, head) => {
  const ip = clientIp(request, security.trustProxy);
  const origin = request.headers.origin;
  let pathname = "";
  try {
    pathname = new URL(request.url ?? "/", "http://gateway.local").pathname;
  } catch {
    rejectUpgrade(socket, 400, "Bad Request");
    return;
  }

  if (pathname !== "/" || !originAllowed(origin, security)) {
    console.warn("security websocket_rejected", { ip, origin: origin ?? "missing", reason: "origin_or_path" });
    rejectUpgrade(socket, 403, "Forbidden");
    return;
  }
  if (!upgradeLimiter.accept(ip)) {
    console.warn("security websocket_rejected", { ip, origin, reason: "rate_limit" });
    rejectUpgrade(socket, 429, "Too Many Requests", { "Retry-After": "60" });
    return;
  }
  if (webSockets.clients.size >= security.maxWsClients || (connectionCounts.get(ip) ?? 0) >= security.maxWsClientsPerIp) {
    console.warn("security websocket_rejected", { ip, origin, reason: "connection_limit" });
    rejectUpgrade(socket, 503, "Service Unavailable", { "Retry-After": "30" });
    return;
  }

  webSockets.handleUpgrade(request, socket, head, (webSocket) => {
    clientIps.set(webSocket, ip);
    webSockets.emit("connection", webSocket, request);
  });
});

function broadcast(event: ServerEvent): void {
  const payload = JSON.stringify(event);
  for (const client of webSockets.clients) safeSend(client, payload);
}

function safeSend(client: WebSocket, payload: string): void {
  if (client.readyState !== WebSocket.OPEN) return;
  if (client.bufferedAmount > 1_048_576) {
    const strikes = (slowClientStrikes.get(client) ?? 0) + 1;
    slowClientStrikes.set(client, strikes);
    if (strikes >= 3) {
      console.warn("security websocket_terminated", { ip: clientIps.get(client), reason: "backpressure" });
      client.terminate();
    }
    return;
  }
  slowClientStrikes.set(client, 0);
  client.send(payload, (error) => {
    if (error) client.terminate();
  });
}

engine.onEvent((event) => {
  if (event.type === "upsert") broadcast({ type: "opportunity.upsert", opportunity: event.opportunity });
  else if (event.type === "remove") broadcast({ type: "opportunity.remove", id: event.id, reason: event.reason });
  else if (event.type === "capture") analytics.recordCapture(event.capture);
  else if (event.type === "lifecycle.closed") analytics.recordLifecycle(event.lifecycle);
});

webSockets.on("connection", (socket, request) => {
  const ip = clientIps.get(socket) ?? clientIp(request, security.trustProxy);
  connectionCounts.set(ip, (connectionCounts.get(ip) ?? 0) + 1);
  alive.set(socket, true);
  socket.on("pong", () => alive.set(socket, true));
  socket.on("message", () => {
    console.warn("security websocket_terminated", { ip, reason: "read_only_protocol" });
    socket.close(1008, "Read-only protocol");
    const forcedClose = setTimeout(() => {
      if (socket.readyState === WebSocket.CLOSING) socket.terminate();
    }, 1_000);
    forcedClose.unref();
    socket.once("close", () => clearTimeout(forcedClose));
  });
  socket.on("error", () => socket.terminate());
  socket.once("close", () => {
    const remaining = Math.max(0, (connectionCounts.get(ip) ?? 1) - 1);
    if (remaining) connectionCounts.set(ip, remaining);
    else connectionCounts.delete(ip);
  });

  const requestedTimezone = new URL(request.url ?? "/", "http://gateway.local").searchParams.get("tz") ?? undefined;
  const timezone = analytics.registerTimezone(requestedTimezone);
  clientTimezones.set(socket, timezone);
  safeSend(socket, JSON.stringify({ type: "hello", mode, serverTime: Date.now(), timezone } satisfies ServerEvent));
  safeSend(socket, JSON.stringify({
    type: "snapshot",
    opportunities: engine.snapshot(),
    feeds: [...feeds.values()],
  } satisfies ServerEvent));
  safeSend(socket, JSON.stringify({ type: "analytics.snapshot", analytics: analytics.snapshot(timezone) } satisfies ServerEvent));

});

const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const client of webSockets.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (alive.get(client) === false) {
      console.warn("security websocket_terminated", { ip: clientIps.get(client), reason: "heartbeat_timeout" });
      client.terminate();
      continue;
    }
    alive.set(client, false);
    client.ping();
    safeSend(client, JSON.stringify({ type: "heartbeat", serverTime: now } satisfies ServerEvent));
    const timezone = clientTimezones.get(client) ?? systemTimezone();
    safeSend(client, JSON.stringify({ type: "analytics.snapshot", analytics: analytics.snapshot(timezone) } satisfies ServerEvent));
  }
  httpLimiter.prune(now);
  reportLimiter.prune(now);
  upgradeLimiter.prune(now);
}, 10_000);
heartbeat.unref();

let source: DemoFeed | LiveFeedManager;
if (mode === "demo") source = new DemoFeed(ingestQuote);
else {
  source = new LiveFeedManager(enabledExchanges, ingestQuote, (status) => {
    feeds.set(status.exchange, status);
    broadcast({ type: "feed.status", feed: status });
  });
}

source.start();
analytics.start();
server.listen(port, host, () => {
  console.log(`PulseEdge gateway (${mode}) listening on ws://${host}:${port}`);
});

function shutdown(): void {
  source.stop();
  engine.stop();
  analytics.stop();
  clearInterval(heartbeat);
  for (const client of webSockets.clients) client.terminate();
  webSockets.close();
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function ingestQuote(quote: Quote): void {
  const current = quoteMetrics.get(quote.exchange);
  quoteMetrics.set(quote.exchange, { count: (current?.count ?? 0) + 1, lastReceivedAt: quote.receivedAt });
  engine.ingest(quote);
}

function json(response: import("node:http").ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  response.end(JSON.stringify(body));
}

function rejectUpgrade(
  socket: Duplex,
  status: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  const lines = [`HTTP/1.1 ${status} ${message}`, "Connection: close", "Content-Length: 0", ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`), "", ""];
  socket.end(lines.join("\r\n"));
}

function parseExchanges(value: string | undefined): Exchange[] {
  if (!value) return [...EXCHANGES];
  const requested = new Set(value.split(",").map((item) => item.trim()));
  const valid = EXCHANGES.filter((exchange) => requested.has(exchange));
  return valid.length >= 2 ? valid : [...EXCHANGES];
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
