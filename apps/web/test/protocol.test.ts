import assert from "node:assert/strict";
import test from "node:test";
import { MAX_SERVER_EVENT_BYTES, parseServerEvent } from "../lib/protocol.js";

test("accepts a valid heartbeat", () => {
  const serverTime = Date.now();
  assert.deepEqual(parseServerEvent(JSON.stringify({ type: "heartbeat", serverTime })), {
    type: "heartbeat",
    serverTime,
  });
});

test("rejects malformed, unknown, and oversized events", () => {
  assert.equal(parseServerEvent("not-json"), undefined);
  assert.equal(parseServerEvent(JSON.stringify({ type: "unknown" })), undefined);
  assert.equal(parseServerEvent("x".repeat(MAX_SERVER_EVENT_BYTES + 1)), undefined);
});

test("rejects report URLs outside the controlled report namespace", () => {
  const message = {
    type: "report.ready",
    report: {
      date: "2026-08-20",
      timezone: "UTC",
      opportunitiesCsvUrl: "javascript:alert(1)",
      hourlyCsvUrl: "/reports/UTC/2026-08-20/hourly-summary.csv",
      summaryUrl: "/reports/UTC/2026-08-20/daily-report.md",
    },
  };
  assert.equal(parseServerEvent(JSON.stringify(message)), undefined);
});
