import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveVerdict } from "../src/verdict";
import type { CheckResult, VerdictInput } from "../src/types";

const pass = (id: CheckResult["id"]): CheckResult => ({ id, status: "pass" });
const fail = (id: CheckResult["id"]): CheckResult => ({ id, status: "fail" });
const healthy: CheckResult[] = [
  pass("L0.reachable"), pass("L0.tls"), pass("L0.initialize"), pass("L0.protocol_version"), pass("L0.capabilities"),
  pass("L1.server_info"), pass("L1.envelope"), pass("L1.tools_list"), pass("L1.tool_schemas"), pass("L1.unknown_method"),
  pass("L2.call_ok"), pass("L2.bad_input"),
];
const base = (over: Partial<VerdictInput> = {}): VerdictInput => ({
  l0Attempts: [true], controlOk: true, authRequired: false, needsCredentials: false, checks: healthy, ...over,
});
const swap = (id: CheckResult["id"], r: CheckResult) => healthy.map((c) => (c.id === id ? r : c));

test("alive when L0, L1 and every executed L2 check pass", () => {
  const v = deriveVerdict(base());
  assert.equal(v.verdict, "alive");
  assert.equal(v.reason, "all_passed");
});

test("untested tools do not stop a server being alive and are counted", () => {
  const checks = [...healthy, { id: "L2.call_ok" as const, status: "untested" as const, tool: "send_mail" }, { id: "L2.call_ok" as const, status: "untested" as const, tool: "delete_row" }];
  const v = deriveVerdict(base({ checks }));
  assert.equal(v.verdict, "alive");
  assert.equal(v.untestedTools, 2);
});

test("skipped checks do not fail a server", () => {
  const checks = swap("L1.tools_list", { id: "L1.tools_list", status: "skipped" });
  assert.equal(deriveVerdict(base({ checks })).verdict, "alive");
});

test("degraded when an L1 check fails", () => {
  const v = deriveVerdict(base({ checks: swap("L1.tool_schemas", fail("L1.tool_schemas")) }));
  assert.equal(v.verdict, "degraded");
  assert.equal(v.reason, "l1_failed");
  assert.deepEqual(v.failedChecks, ["L1.tool_schemas"]);
});

test("degraded when an executed L2 check fails", () => {
  const v = deriveVerdict(base({ checks: swap("L2.bad_input", fail("L2.bad_input")) }));
  assert.equal(v.verdict, "degraded");
  assert.equal(v.reason, "l2_failed");
});

test("dead only when L0 fails on all three attempts", () => {
  const checks = [fail("L0.reachable")];
  assert.equal(deriveVerdict(base({ l0Attempts: [false, false, false], checks })).verdict, "dead");
  assert.notEqual(deriveVerdict(base({ l0Attempts: [false, false, true] })).verdict, "dead");
  assert.notEqual(deriveVerdict(base({ l0Attempts: [false, false], checks })).verdict, "dead");
});

test("a failed attempt followed by a pass still judges the later checks", () => {
  const v = deriveVerdict(base({ l0Attempts: [false, true] }));
  assert.equal(v.verdict, "alive");
});

test("unverifiable when auth is required, with the reason", () => {
  const v = deriveVerdict(base({ authRequired: true, checks: [pass("L0.reachable"), pass("L0.tls")] }));
  assert.equal(v.verdict, "unverifiable");
  assert.equal(v.reason, "auth_required");
});

test("unverifiable when a stdio server needs credentials to start", () => {
  const v = deriveVerdict(base({ l0Attempts: [false, false, false], needsCredentials: true, checks: [fail("L0.reachable")] }));
  assert.equal(v.verdict, "unverifiable");
  assert.equal(v.reason, "needs_credentials");
});

test("a failed control check makes every outcome unverifiable, never dead", () => {
  const v = deriveVerdict(base({ controlOk: false, l0Attempts: [false, false, false], checks: [fail("L0.reachable")] }));
  assert.equal(v.verdict, "unverifiable");
  assert.equal(v.reason, "control_failed");
});

test("L3 and L4 style ids never reach the verdict", () => {
  const checks = [...healthy, { id: "L4.transport" as never, status: "fail" as const }];
  assert.equal(deriveVerdict(base({ checks })).verdict, "alive");
});
