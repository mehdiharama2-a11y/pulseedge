import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";

const LOCAL_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

export interface SecurityConfig {
  allowedOrigins: ReadonlySet<string>;
  allowOriginlessClients: boolean;
  trustProxy: boolean;
  healthToken?: string;
  maxWsClients: number;
  maxWsClientsPerIp: number;
}

export function loadSecurityConfig(environment: NodeJS.ProcessEnv = process.env): SecurityConfig {
  const production = environment.NODE_ENV === "production";
  const configuredOrigins = parseOrigins(environment.ALLOWED_ORIGINS);
  if (production && configuredOrigins.length === 0) {
    throw new Error("ALLOWED_ORIGINS must contain the public dashboard origin in production");
  }
  const healthToken = environment.HEALTH_TOKEN?.trim() || undefined;
  if (production && healthToken && Buffer.byteLength(healthToken, "utf8") < 32) {
    throw new Error("HEALTH_TOKEN must contain at least 32 bytes in production");
  }

  return {
    allowedOrigins: new Set(configuredOrigins.length ? configuredOrigins : LOCAL_ORIGINS),
    allowOriginlessClients: !production && environment.ALLOW_ORIGINLESS_CLIENTS === "true",
    trustProxy: environment.TRUST_PROXY === "true",
    healthToken,
    maxWsClients: boundedInteger(environment.MAX_WS_CLIENTS, 100, 1, 10_000),
    maxWsClientsPerIp: boundedInteger(environment.MAX_WS_CLIENTS_PER_IP, 5, 1, 100),
  };
}

export function originAllowed(origin: string | undefined, config: SecurityConfig): boolean {
  if (!origin) return config.allowOriginlessClients;
  try {
    return config.allowedOrigins.has(new URL(origin).origin) && new URL(origin).origin === origin;
  } catch {
    return false;
  }
}

export function clientIp(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers["x-forwarded-for"];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
    if (first && isIP(first)) return first;
  }
  return request.socket.remoteAddress ?? "unknown";
}

export function applyGatewayHeaders(response: ServerResponse): void {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'; sandbox");
  response.setHeader("cross-origin-resource-policy", "same-site");
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("x-xss-protection", "0");
}

export function applyCors(request: IncomingMessage, response: ServerResponse, config: SecurityConfig): boolean {
  const origin = request.headers.origin;
  if (!origin || !originAllowed(origin, config)) return false;
  response.setHeader("access-control-allow-origin", origin);
  response.setHeader("vary", "Origin");
  response.setHeader("access-control-allow-methods", "GET, OPTIONS");
  response.setHeader("access-control-max-age", "600");
  return true;
}

export function bearerAuthorized(header: string | undefined, token: string | undefined): boolean {
  if (!token || !header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7), "utf8");
  const expected = Buffer.from(token, "utf8");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export class SlidingWindowLimiter {
  private readonly events = new Map<string, number[]>();

  constructor(private readonly maximum: number, private readonly windowMs: number) {}

  accept(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const recent = (this.events.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (recent.length >= this.maximum) {
      this.events.set(key, recent);
      return false;
    }
    recent.push(now);
    this.events.set(key, recent);
    if (this.events.size > 10_000) this.prune(now);
    return true;
  }

  prune(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, events] of this.events) {
      const recent = events.filter((timestamp) => timestamp > cutoff);
      if (recent.length) this.events.set(key, recent);
      else this.events.delete(key);
    }
  }
}

function parseOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(",").map((origin) => origin.trim()).filter((origin) => {
    try {
      const parsed = new URL(origin);
      return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin === origin;
    } catch {
      return false;
    }
  });
}

function boundedInteger(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}
