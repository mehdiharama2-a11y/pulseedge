import assert from "node:assert/strict";
import test from "node:test";
import type { Quote } from "@pulseedge/shared";
import { OpportunityEngine } from "../src/engine.js";

function quote(exchange: Quote["exchange"], bid: number, ask: number): Quote {
  const now = Date.now();
  return { exchange, pair: "BTC-USDT", bid, ask, sourceTimestamp: now, receivedAt: now };
}

test("publie une opportunité lorsque le gain net atteint 0,50 %", () => {
  const engine = new OpportunityEngine();
  const events: Array<{ type: string; opportunity?: { netGain: number } }> = [];
  engine.onEvent((event) => events.push(event));

  engine.ingest(quote("binance", 99.9, 100));
  engine.ingest(quote("kucoin", 100.8, 100.9));

  const upsert = events.find((event) => event.type === "upsert" && event.opportunity);
  assert.ok(upsert?.opportunity);
  assert.ok(upsert.opportunity.netGain >= 0.005);
  assert.equal(engine.snapshot().length, 1);
  engine.stop();
});

test("ne publie pas un spread positif absorbé par les frais", () => {
  const engine = new OpportunityEngine();
  engine.ingest(quote("binance", 99.9, 100));
  engine.ingest(quote("okx", 100.3, 100.4));

  assert.equal(engine.snapshot().length, 0);
  engine.stop();
});

test("maintient une opportunité entre les seuils d'entrée et de sortie", () => {
  const engine = new OpportunityEngine();
  engine.ingest(quote("binance", 99.9, 100));
  engine.ingest(quote("kucoin", 100.8, 100.9));
  engine.ingest(quote("kucoin", 100.65, 100.75));

  const current = engine.snapshot()[0];
  assert.ok(current);
  assert.equal(current.status, "weakening");
  assert.ok(current.netGain >= 0.004 && current.netGain < 0.005);
  engine.stop();
});

test("compte une nouvelle exploitation seulement après renouvellement des deux quotes", async () => {
  const engine = new OpportunityEngine();
  engine.ingest(quote("binance", 99.9, 100));
  engine.ingest(quote("kucoin", 100.8, 100.9));

  assert.equal(engine.snapshot()[0]?.captureCount, 1);
  engine.ingest(quote("binance", 99.9, 100));
  assert.equal(engine.snapshot()[0]?.captureCount, 1, "une seule jambe renouvelée ne suffit pas");

  await new Promise((resolve) => setTimeout(resolve, 500));
  engine.ingest(quote("kucoin", 100.8, 100.9));
  assert.equal(engine.snapshot()[0]?.captureCount, 1, "le délai minimal doit être respecté");

  await new Promise((resolve) => setTimeout(resolve, 520));
  engine.ingest(quote("binance", 99.9, 100));
  const opportunity = engine.snapshot()[0];
  assert.equal(opportunity?.captureCount, 2);
  assert.ok((opportunity?.cumulativePotentialGain ?? 0) > (opportunity?.averageCaptureGain ?? 0));
  engine.stop();
});
