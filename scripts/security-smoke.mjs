import assert from "node:assert/strict";
import WebSocket from "ws";

const dashboardUrl = process.env.SMOKE_DASHBOARD_URL ?? "http://127.0.0.1:3000/";
const gatewayHttpUrl = process.env.SMOKE_GATEWAY_HTTP_URL ?? "http://127.0.0.1:8787";
const gatewayWsUrl = process.env.SMOKE_GATEWAY_WS_URL ?? "ws://127.0.0.1:8787";
const allowedOrigin = process.env.SMOKE_ALLOWED_ORIGIN ?? "http://localhost:3000";
const healthToken = process.env.HEALTH_TOKEN;

const firstPage = await fetch(dashboardUrl);
const firstHtml = await firstPage.text();
const firstCsp = firstPage.headers.get("content-security-policy") ?? "";
const nonce = /'nonce-([^']+)'/.exec(firstCsp)?.[1];
assert.equal(firstPage.status, 200);
assert.ok(nonce, "CSP must contain a nonce");
assert.ok(firstHtml.includes(`nonce="${nonce}"`), "HTML scripts must receive the CSP nonce");
assert.ok(!firstCsp.includes("unsafe-eval"), "production CSP must reject eval");
assert.ok(!firstCsp.includes("unsafe-inline"), "production CSP must reject inline scripts and styles");
assert.equal(firstPage.headers.get("x-frame-options"), "DENY");
assert.equal(firstPage.headers.get("x-content-type-options"), "nosniff");

const secondPage = await fetch(dashboardUrl);
const secondCsp = secondPage.headers.get("content-security-policy") ?? "";
assert.notEqual(/'nonce-([^']+)'/.exec(secondCsp)?.[1], nonce, "nonce must change for every response");

const publicHealth = await fetch(`${gatewayHttpUrl}/health`);
assert.deepEqual(Object.keys(await publicHealth.json()).sort(), ["mode", "ok"]);
const privateHealth = await fetch(`${gatewayHttpUrl}/internal/health`);
assert.equal(privateHealth.status, healthToken ? 401 : 404);
if (healthToken) {
  const authorizedHealth = await fetch(`${gatewayHttpUrl}/internal/health`, {
    headers: { authorization: `Bearer ${healthToken}` },
  });
  assert.equal(authorizedHealth.status, 200);
}

assert.equal(await rejectedStatus("https://evil.example"), 403);
assert.equal(await rejectedStatus(undefined), 403);

const readOnly = await openedSocket(allowedOrigin);
const policyClose = closeCode(readOnly);
await sendMessage(readOnly, JSON.stringify({ type: "mutate" }));
assert.equal(await policyClose, 1008);

const clients = [];
for (let index = 0; index < 5; index += 1) clients.push(await openedSocket(allowedOrigin));
assert.equal(await rejectedStatus(allowedOrigin), 503);
for (const client of clients) client.terminate();

console.log("Security smoke checks passed");

function openedSocket(origin) {
  return withTimeout(new Promise((resolve, reject) => {
    const socket = new WebSocket(gatewayWsUrl, { origin });
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
    socket.once("unexpected-response", (_request, response) => reject(new Error(`Unexpected HTTP ${response.statusCode}`)));
  }), "authorized WebSocket open");
}

function rejectedStatus(origin) {
  return withTimeout(new Promise((resolve, reject) => {
    const options = origin ? { origin } : {};
    const socket = new WebSocket(gatewayWsUrl, options);
    socket.once("open", () => {
      socket.close();
      reject(new Error("WebSocket connection was unexpectedly accepted"));
    });
    socket.once("unexpected-response", (_request, response) => {
      response.destroy();
      resolve(response.statusCode);
    });
    socket.once("error", reject);
  }), "rejected WebSocket handshake");
}

function closeCode(socket) {
  return withTimeout(new Promise((resolve) => socket.once("close", resolve)), "WebSocket policy close");
}

function sendMessage(socket, message) {
  return withTimeout(new Promise((resolve, reject) => {
    socket.send(message, (error) => error ? reject(error) : resolve());
  }), "WebSocket client send");
}

function withTimeout(promise, label) {
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => setTimeout(() => reject(new Error(`Timed out: ${label}`)), 5_000)),
  ]);
}
