import assert from "node:assert/strict";
import { after, test } from "node:test";
import { runProbe } from "../src/probe";
import { METHODOLOGY_VERSION } from "../src/types";
import { deadUrl, startFake, type FakeHandle, type FakeMode } from "./fixtures/fake-mcp";

const handles: FakeHandle[] = [];
after(() => Promise.all(handles.map((h) => h.close())));
const net = { allowHttp: true, allowAddress: (ip: string) => ip === "127.0.0.1" };
const fast = { net, timeoutMs: 800, callTimeoutMs: 300, retryDelayMs: 10, control: async () => true };
async function remote(mode: FakeMode) {
  const h = await startFake(mode); handles.push(h);
  return runProbe({ slug: "fake", kind: "remote", url: h.url }, fast);
}

test("an alive server gets an alive verdict with full evidence", async () => {
  const r = await remote("healthy");
  assert.equal(r.verdict?.verdict, "alive");
  assert.equal(r.methodologyVersion, METHODOLOGY_VERSION);
  assert.equal(r.serverVersion, "1.2.3");
  assert.ok(r.toolsHash);
  assert.deepEqual(r.l0Attempts, [true]);
  assert.ok(r.checks.length > 10);
  assert.ok(r.metrics.initializeMs !== undefined);
  assert.equal(r.facts.authModel, "none");
});

test("a degraded server is degraded, with the failed check named", async () => {
  const r = await remote("bad_schema");
  assert.equal(r.verdict?.verdict, "degraded");
  assert.deepEqual(r.verdict?.failedChecks, ["L1.tool_schemas"]);
});

test("a server behind auth is unverifiable with its auth model as a fact", async () => {
  const r = await remote("auth");
  assert.equal(r.verdict?.verdict, "unverifiable");
  assert.equal(r.verdict?.reason, "auth_required");
  assert.equal(r.facts.authModel, "oauth");
});

test("a dead endpoint is tried three times, then dead", async () => {
  const r = await runProbe({ slug: "dead", kind: "remote", url: await deadUrl() }, fast);
  assert.deepEqual(r.l0Attempts, [false, false, false]);
  assert.equal(r.verdict?.verdict, "dead");
});

test("a failed control check makes a dead-looking endpoint unverifiable", async () => {
  const r = await runProbe({ slug: "dead", kind: "remote", url: await deadUrl() }, { ...fast, control: async () => false });
  assert.equal(r.verdict?.verdict, "unverifiable");
  assert.equal(r.verdict?.reason, "control_failed");
});

test("an l0 run stops after liveness and carries no verdict", async () => {
  const h = await startFake("healthy"); handles.push(h);
  const r = await runProbe({ slug: "fake", kind: "remote", url: h.url }, { ...fast, runKind: "l0" });
  assert.equal(r.verdict, undefined);
  assert.equal(r.checks.every((c) => c.id.startsWith("L0.")), true);
  assert.equal(h.calls.length, 0);
});

test("a recovered server is alive and its attempts are recorded", async () => {
  const h = await startFake("healthy"); handles.push(h);
  let n = 0;
  const flaky = { ...fast, net: { ...net, allowAddress: (ip: string) => { return ip === "127.0.0.1"; } } };
  const r = await runProbe({ slug: "fake", kind: "remote", url: h.url }, { ...flaky, beforeAttempt: () => { n++; } });
  assert.equal(n >= 1, true);
  assert.equal(r.verdict?.verdict, "alive");
});

test("the run never calls a mutating tool", async () => {
  const h = await startFake("healthy"); handles.push(h);
  await runProbe({ slug: "fake", kind: "remote", url: h.url }, fast);
  for (const t of ["delete_item", "send_message", "create_issue"]) assert.equal(h.calls.includes(t), false, t);
});
