import assert from "node:assert/strict";
import { after, test } from "node:test";
import { HttpMcpClient } from "../src/client/http";
import { runL0 } from "../src/layers/l0";
import { runL1 } from "../src/layers/l1";
import type { CheckResult } from "../src/types";
import { deadUrl, startFake, type FakeHandle, type FakeMode } from "./fixtures/fake-mcp";

const handles: FakeHandle[] = [];
after(() => Promise.all(handles.map((h) => h.close())));
const net = { allowHttp: true, allowAddress: (ip: string) => ip === "127.0.0.1" };

async function probe(mode: FakeMode, opts: { noResources?: boolean } = {}) {
  const h = await startFake(mode, opts);
  handles.push(h);
  return probeUrl(h.url);
}
async function probeUrl(url: string) {
  const client = new HttpMcpClient(url, { net, timeoutMs: 1500 });
  const l0 = await runL0(client);
  const l1 = l0.ok ? await runL1(client, l0) : null;
  await client.close();
  return { l0, l1, all: [...l0.checks, ...(l1?.checks ?? [])] };
}
const status = (checks: CheckResult[], id: string) => checks.find((c) => c.id === id)?.status;

test("healthy server passes every L0 and L1 check", async () => {
  const { l0, all } = await probe("healthy");
  assert.equal(l0.ok, true);
  for (const c of all) assert.notEqual(c.status, "fail", `${c.id}: ${c.detail}`);
  assert.equal(status(all, "L0.initialize"), "pass");
  assert.equal(status(all, "L1.tool_schemas"), "pass");
  assert.equal(status(all, "L1.unknown_method"), "pass");
  assert.equal(status(all, "L1.envelope"), "pass");
});

test("event-stream responses are read to the matching message", async () => {
  const { l0, all } = await probe("sse");
  assert.equal(l0.ok, true);
  assert.equal(status(all, "L1.tools_list"), "pass");
});

test("a server without resources or prompts skips those checks", async () => {
  const { all } = await probe("healthy", { noResources: true });
  assert.equal(status(all, "L1.resources_list"), "skipped");
  assert.equal(status(all, "L1.prompts_list"), "skipped");
});

test("invalid tool input schema fails L1.tool_schemas only", async () => {
  const { all } = await probe("bad_schema");
  assert.equal(status(all, "L1.tool_schemas"), "fail");
  assert.equal(status(all, "L1.tools_list"), "pass");
});

test("a success result for an unknown method fails L1.unknown_method", async () => {
  const { all } = await probe("bad_unknown_method");
  assert.equal(status(all, "L1.unknown_method"), "fail");
});

test("a response with the wrong id fails L1.envelope", async () => {
  const { l0, all } = await probe("bad_envelope");
  // initialize itself returns the wrong id, so the handshake is not trusted either.
  assert.equal(status(all, "L1.envelope"), l0.ok ? "fail" : undefined);
  assert.equal(l0.ok, false);
});

test("missing serverInfo fails L1.server_info", async () => {
  const { all } = await probe("no_server_info");
  assert.equal(status(all, "L1.server_info"), "fail");
});

test("an unpublished protocol version fails L0.protocol_version", async () => {
  const { l0 } = await probe("old_protocol");
  assert.equal(status(l0.checks, "L0.protocol_version"), "fail");
  assert.equal(l0.ok, false);
});

test("401 with a challenge means auth required, not a failure", async () => {
  const { l0 } = await probe("auth");
  assert.equal(l0.authRequired, true);
  assert.equal(status(l0.checks, "L0.reachable"), "pass");
  assert.equal(status(l0.checks, "L0.initialize"), "skipped");
  assert.equal(l0.checks.some((c) => c.status === "fail"), false);
});

test("500 and non-MCP bodies fail L0.initialize", async () => {
  for (const mode of ["http500", "not_mcp"] as const) {
    const { l0 } = await probe(mode);
    assert.equal(l0.ok, false, mode);
    assert.equal(status(l0.checks, "L0.initialize"), "fail", mode);
    assert.equal(status(l0.checks, "L0.reachable"), "pass", mode);
  }
});

test("a refused connection fails L0.reachable with a reason code", async () => {
  const { l0 } = await probeUrl(await deadUrl());
  assert.equal(status(l0.checks, "L0.reachable"), "fail");
  assert.match(String(l0.checks[0].detail), /connection_refused/);
});

test("raw evidence is kept and truncated", async () => {
  const { l0 } = await probe("healthy");
  const init = l0.checks.find((c) => c.id === "L0.initialize");
  assert.ok(init?.evidence);
  assert.ok(JSON.stringify(init.evidence).length < 6000);
});
