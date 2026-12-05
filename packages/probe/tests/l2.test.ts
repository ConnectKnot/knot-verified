import assert from "node:assert/strict";
import { after, test } from "node:test";
import { HttpMcpClient } from "../src/client/http";
import { runL0 } from "../src/layers/l0";
import { runL1 } from "../src/layers/l1";
import { runL2 } from "../src/layers/l2";
import type { CheckResult } from "../src/types";
import { startFake, type FakeHandle, type FakeMode, TOOLS } from "./fixtures/fake-mcp";

const handles: FakeHandle[] = [];
after(() => Promise.all(handles.map((h) => h.close())));
const net = { allowHttp: true, allowAddress: (ip: string) => ip === "127.0.0.1" };

async function run(mode: FakeMode, tools?: unknown[], callTimeoutMs = 400) {
  const h = await startFake(mode, { tools });
  handles.push(h);
  const client = new HttpMcpClient(h.url, { net, timeoutMs: 1500 });
  const l0 = await runL0(client);
  const l1 = await runL1(client, l0);
  const l2 = await runL2(client, l1.tools, { callTimeoutMs });
  await client.close();
  return { h, l2 };
}
const byId = (cs: CheckResult[], id: string, tool?: string) => cs.filter((c) => c.id === id && (!tool || c.tool === tool));

test("mutating, unannotated and mislabeled tools are never called", async () => {
  const { h, l2 } = await run("healthy");
  assert.deepEqual([...h.calls].sort().filter((n) => !["get_weather", "list_things"].includes(n)), [], `unexpected calls: ${h.calls.join(",")}`);
  for (const forbidden of ["delete_item", "send_message", "create_issue"]) assert.equal(h.calls.includes(forbidden), false, forbidden);
  const untested = l2.checks.filter((c) => c.status === "untested").map((c) => c.tool).sort();
  assert.deepEqual(untested, ["create_issue", "delete_item", "send_message"]);
});

test("a safe call is checked and counted", async () => {
  const { h, l2 } = await run("healthy");
  assert.equal(h.calls.includes("get_weather"), true);
  assert.equal(byId(l2.checks, "L2.call_ok", "get_weather")[0].status, "pass");
  assert.equal(byId(l2.checks, "L2.call_ok", "list_things")[0].status, "pass");
});

test("bad input to a safe tool must come back as a clean error", async () => {
  const ok = await run("healthy");
  assert.equal(byId(ok.l2.checks, "L2.bad_input", "get_weather")[0].status, "pass");
  assert.equal(byId(ok.l2.checks, "L2.bad_input", "list_things")[0].status, "skipped");
  const bad = await run("bad_input_accepted");
  assert.equal(byId(bad.l2.checks, "L2.bad_input", "get_weather")[0].status, "fail");
});

test("a call that never answers fails L2.timeout and leaves the run finite", async () => {
  const t0 = Date.now();
  const { l2 } = await run("slow_call", undefined, 300);
  assert.equal(l2.checks.some((c) => c.id === "L2.timeout" && c.status === "fail"), true);
  assert.ok(Date.now() - t0 < 8000);
});

test("a server whose tools have no safe call is behavior untested, not failed", async () => {
  const onlyUnsafe = TOOLS.filter((t) => ["delete_item", "send_message"].includes(t.name));
  const { h, l2 } = await run("healthy", onlyUnsafe);
  assert.equal(h.calls.length, 0);
  assert.equal(l2.checks.some((c) => c.status === "fail"), false);
  assert.equal(l2.checks.filter((c) => c.status === "untested").length, 2);
});

test("output schema is validated when declared", async () => {
  const tools = [{ name: "get_value", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} }, outputSchema: { type: "object", required: ["n"], properties: { n: { type: "number" } } } }];
  const { l2 } = await run("healthy", tools);
  // The fake answers with text content only, so a declared outputSchema is not satisfied.
  assert.equal(byId(l2.checks, "L2.output_schema", "get_value")[0].status, "fail");
});

test("at most five tools are called in one run", async () => {
  const tools = Array.from({ length: 9 }, (_, i) => ({ name: `get_item_${i}`, annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } }));
  const { h, l2 } = await run("healthy", tools);
  assert.equal(h.calls.length, 5);
  assert.equal(l2.checks.filter((c) => c.status === "untested").length, 4);
});

test("a server error on a made-up free-text value is inconclusive, not a failure", async () => {
  const tools = [{ name: "read_file", annotations: { readOnlyHint: true }, inputSchema: { type: "object", required: ["path"], properties: { path: { type: "string" } } } }];
  const { l2 } = await run("internal_error", tools);
  const call = byId(l2.checks, "L2.call_ok", "read_file")[0];
  assert.equal(call.status, "untested");
  assert.match(String(call.detail), /sandbox argument/);
  assert.equal(l2.checks.some((c) => c.status === "fail"), false);
});

test("a server error on arguments taken from the tool's own schema still fails", async () => {
  const { l2 } = await run("internal_error");
  assert.equal(byId(l2.checks, "L2.call_ok", "get_weather")[0].status, "fail");
  assert.equal(byId(l2.checks, "L2.call_ok", "list_things")[0].status, "fail");
});
