# PulseEdge security model

PulseEdge V1 is a public, read-only market-monitoring dashboard. It does not accept exchange credentials, place orders, maintain user accounts, or expose an execution API. Adding any of those capabilities changes the threat model and requires authentication, authorization, secret management, transaction signing, audit trails, and a separate review.

## Trust boundaries and assets

- Public CEX WebSocket data is untrusted and is parsed by exchange-specific adapters.
- The gateway alone normalizes data, calculates opportunities, persists analytics, and generates reports.
- Browser events remain untrusted even when received from the gateway; the frontend validates their type, size, arrays, numeric ranges, identifiers, timezones, and report paths.
- Analytics files are private at the operating-system level and are exposed only through a constrained download route.
- Public `/health` discloses only availability and mode. Detailed diagnostics require `HEALTH_TOKEN` at `/internal/health`.

## Implemented controls

- Nonce-based strict script CSP, framing denial, MIME-sniffing denial, restrictive browser permissions, referrer suppression, COOP/CORP, production HSTS, and removal of `X-Powered-By`.
- Exact WebSocket `Origin` allowlist, read-only protocol, 64 KiB inbound-frame limit, disabled compression, handshake rate limiting, global/per-IP connection limits, ping/pong cleanup, and outbound backpressure termination.
- Restricted CORS; HTTP method, URI length, request, report-download, header, keep-alive, and timeout limits.
- Detailed health diagnostics protected by constant-time bearer-token comparison.
- Controlled report-path resolution, bounded timezone registrations, spreadsheet-formula neutralization in CSV strings, attachment disposition, and private file modes.
- Runtime validation of every browser-bound event and disconnection after repeated protocol violations.

## Production deployment requirements

1. Terminate TLS 1.2+ at a maintained reverse proxy and expose only HTTPS/WSS publicly. Keep the gateway bound to loopback.
2. Set `NEXT_PUBLIC_GATEWAY_URL=wss://...` at frontend build time and set `ALLOWED_ORIGINS` to exact HTTPS dashboard origins. Production startup fails closed without this allowlist.
3. If `TRUST_PROXY=true`, the gateway must be reachable only through a proxy that removes and overwrites client-supplied `X-Forwarded-For`.
4. Generate `HEALTH_TOKEN` with at least 32 random bytes, store it in a secret manager, and keep the internal route off the public network.
5. Run as a non-root dedicated account, keep `data/` outside the web root, and apply storage quotas plus backups.
6. Add reverse-proxy connection/request limits and centralized alerts. Never log authorization headers, complete WebSocket messages, or market payloads.
7. Retain `package-lock.json`, use a supported Node.js release, review dependencies in CI, and rebuild immutable deployment artifacts.

Recommended routing:

- `https://dashboard.example.com` to Next.js on `127.0.0.1:3000`
- `wss://stream.example.com/` to the gateway on `127.0.0.1:8787`
- `https://stream.example.com/reports/...` to the gateway if reports are public
- `/internal/health` only to the private monitoring network

## Release verification

```bash
npm ci
npm run typecheck
npm test
npm run build
npm audit --omit=dev
```

Verify unauthorized/missing WebSocket origins, oversized frames, connection limits, read-only policy code 1008, protected diagnostics, CSP nonces, production absence of `unsafe-eval`, security headers, CSV formula neutralization, and dashboard operation under CSP/WSS.

OWASP ZAP, Nmap, Nikto, or equivalent tooling may scan the local/review environment. Internet-facing active scans require explicit authorization and a defined scope.

## Residual risks

- Public CEX data can be stale, malformed, manipulated, unavailable, or inconsistent. Results are indicative, not executable guarantees.
- IP controls are coarse and need edge rate limiting for a high-traffic public deployment.
- Dynamically generated chart geometry is expressed through constrained SVG attributes; scripts and styles remain nonce-restricted by CSP.
- Reports are intentionally public. If they become sensitive, put WebSocket and reports behind authenticated short-lived credentials.
- Security is maintained, not permanently certified. Repeat review after dependency, infrastructure, protocol, or execution changes.
