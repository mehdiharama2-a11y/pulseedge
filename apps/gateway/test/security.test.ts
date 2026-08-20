import assert from "node:assert/strict";
import test from "node:test";
import { bearerAuthorized, loadSecurityConfig, originAllowed, SlidingWindowLimiter } from "../src/security.js";

test("production requires an explicit origin allowlist", () => {
  assert.throws(() => loadSecurityConfig({ NODE_ENV: "production" }), /ALLOWED_ORIGINS/);
});

test("origins are matched exactly", () => {
  const config = loadSecurityConfig({ ALLOWED_ORIGINS: "https://pulseedge.example" });
  assert.equal(originAllowed("https://pulseedge.example", config), true);
  assert.equal(originAllowed("https://pulseedge.example.evil.test", config), false);
  assert.equal(originAllowed("https://pulseedge.example/path", config), false);
  assert.equal(originAllowed(undefined, config), false);
});

test("health bearer tokens require an exact constant-time comparable value", () => {
  assert.equal(bearerAuthorized("Bearer correct", "correct"), true);
  assert.equal(bearerAuthorized("Bearer incorrect", "correct"), false);
  assert.equal(bearerAuthorized(undefined, "correct"), false);
});

test("sliding window limiter rejects excess events and recovers", () => {
  const limiter = new SlidingWindowLimiter(2, 1_000);
  assert.equal(limiter.accept("client", 1_000), true);
  assert.equal(limiter.accept("client", 1_100), true);
  assert.equal(limiter.accept("client", 1_200), false);
  assert.equal(limiter.accept("client", 2_101), true);
});
