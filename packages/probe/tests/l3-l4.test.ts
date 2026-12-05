import assert from "node:assert/strict";
import { test } from "node:test";
import { computeL3, percentile, type RunSummary } from "../src/l3";
import { collectFacts } from "../src/l4";

const H = 3_600_000;
const NOW = new Date("2026-11-10T12:00:00Z").getTime();
const run = (hoursAgo: number, over: Partial<RunSummary> = {}): RunSummary => ({ startedAt: new Date(NOW - hoursAgo * H).toISOString(), l0Ok: true, initializeMs: 100, callMs: [50], version: "1.0.0", toolsHash: "aaa", ...over });

test("percentiles use nearest rank and handle small inputs", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([5], 95), 5);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
});

test("uptime is the share of L0 passes inside each window", () => {
  const runs = [run(1), run(5, { l0Ok: false }), run(200), run(30 * 24 - 1, { l0Ok: false }), run(40 * 24)];
  const l3 = computeL3(runs, NOW);
  assert.equal(l3.uptime["24h"], 0.5);
  assert.equal(l3.uptime["7d"], 0.5);
  assert.equal(l3.uptime["30d"], 0.5);
  assert.equal(l3.sampleSize["30d"], 4);
});

test("no runs in a window means null, not zero", () => {
  assert.equal(computeL3([run(40 * 24)], NOW).uptime["24h"], null);
});

test("latency reports p50 and p95 over initialize and calls", () => {
  const runs = [100, 200, 300, 400, 5000].map((ms, i) => run(i + 1, { initializeMs: ms, callMs: [ms / 2] }));
  const l3 = computeL3(runs, NOW);
  assert.equal(l3.latency.initialize.p50, 300);
  assert.equal(l3.latency.initialize.p95, 5000);
  assert.equal(l3.latency.calls.p50, 150);
});

test("flakiness counts disagreements between consecutive runs", () => {
  const steady = computeL3([run(1), run(2), run(3), run(4)], NOW);
  assert.equal(steady.flakiness, 0);
  const flaky = computeL3([run(1), run(2, { l0Ok: false }), run(3), run(4, { l0Ok: false })], NOW);
  assert.equal(flaky.flakiness, 1);
});

test("version drift is a tools hash change under the same version", () => {
  const drift = computeL3([run(1, { toolsHash: "bbb" }), run(2), run(3)], NOW);
  assert.equal(drift.versionDrift.length, 1);
  assert.equal(drift.versionDrift[0].version, "1.0.0");
  const bump = computeL3([run(1, { toolsHash: "bbb", version: "1.1.0" }), run(2)], NOW);
  assert.equal(bump.versionDrift.length, 0);
});

test("facts: auth model, transport, annotation counts, credentials in the URL", () => {
  const f = collectFacts({
    url: "https://x.example/mcp?api_key=abc", transport: "streamable-http", authChallenge: 'Bearer resource_metadata="https://x/.well-known/oauth-protected-resource"',
    tls: { protocol: "TLSv1.3", validTo: "Jan 1 00:00:00 2027 GMT" }, capabilities: { tools: {}, resources: {} },
    tools: [{ name: "a", annotations: { readOnlyHint: true } }, { name: "b", annotations: { destructiveHint: true } }, { name: "c" }], now: NOW,
  });
  assert.equal(f.authModel, "oauth");
  assert.equal(f.transport, "streamable-http");
  assert.equal(f.credentialsInUrl, true);
  assert.deepEqual(f.toolAnnotations, { readOnly: 1, destructive: 1, unmarked: 1 });
  assert.equal(f.tls?.protocol, "TLSv1.3");
  assert.ok((f.tls?.daysToExpiry ?? 0) > 0);
  assert.deepEqual(f.capabilities, ["resources", "tools"]);
});

test("facts: no challenge means none, a bare Bearer means bearer", () => {
  assert.equal(collectFacts({ transport: "stdio", tools: [], now: NOW }).authModel, "none");
  assert.equal(collectFacts({ transport: "streamable-http", authChallenge: "Bearer", tools: [], now: NOW }).authModel, "bearer");
});
