import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildAgentFacts } from "../src/agentfacts";
import { computePolicySummary } from "../src/policy-drift";
import { probeBrowserCors } from "../src/layers/b0";
import { runProbe } from "../src/probe";
import { loadRegistryDir, validateRegistryTarget } from "../src/registry";
import { buildSite } from "../src/site/build";
import type { ServerView, SiteData } from "../src/site/types";

const serversToClose: http.Server[] = [];

afterEach(async () => {
  await Promise.all(serversToClose.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

async function startFixture(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<string> {
  const srv = http.createServer(handler);
  serversToClose.push(srv);
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
  const addr = srv.address() as { port: number };
  return `http://127.0.0.1:${addr.port}`;
}

function makeAgenticHandler(opts: {
  dropNetworkCors?: boolean;
  blockBridgeFrame?: boolean;
  badFrontMan?: boolean;
  dropLinksJson?: boolean;
  withLinkSlot?: boolean;
} = {}) {
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    const u = req.url ?? "/";
    if (u === "/agent-manifest.json") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({
        brand: "Fixture Agent",
        version: "1.0.0",
        networks: [{ name: "fixture", front_man: "front", hocon: "./fixture.network.json" }],
        peer_policy: { mode: "closed", deny_origins: [] },
        allowed_peers: [],
        actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: ["get_state"] },
      }));
      return;
    }
    if (u === "/fixture.network.json") {
      res.writeHead(200, {
        "content-type": "application/json",
        ...(opts.dropNetworkCors ? {} : { "access-control-allow-origin": "*" }),
      });
      res.end(JSON.stringify({
        ...(opts.withLinkSlot ? { link_slots: { chosen_agent: {} } } : {}),
        tools: [{ name: opts.badFrontMan ? "other_agent" : "front", instructions: "Greet", tools: opts.withLinkSlot ? ["chosen_agent"] : [] }],
      }));
      return;
    }
    if (u === "/links.json" && !opts.dropLinksJson) {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ version: 1, networks: { fixture: {} } }));
      return;
    }
    if (u === "/bridge/action-bridge.html") {
      res.writeHead(200, {
        "content-type": "text/html",
        ...(opts.blockBridgeFrame ? { "x-frame-options": "SAMEORIGIN" } : {}),
      });
      res.end("<!doctype html><p>bridge</p>");
      return;
    }
    res.writeHead(404);
    res.end();
  };
}

test("agentic_web probe passes W0, W1 and W2 on a healthy site", async () => {
  const base = await startFixture(makeAgenticHandler());
  const run = await runProbe(
    { slug: "healthy-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "alive", JSON.stringify(run.checks));
  assert.ok(run.toolsHash && run.toolsHash.length === 16);
  assert.equal(run.facts.agenticWeb?.peerPolicyMode, "closed");
  assert.equal(run.facts.agenticWeb?.actionCount, 1);
  assert.equal(run.facts.agenticWeb?.bridgeDeclared, true);
  assert.equal(run.facts.browserCors?.preflightAllowed, true);
});

test("agentic_web probe treats 404 links.json as optional skipped check when no link slots exist", async () => {
  const base = await startFixture(makeAgenticHandler({ dropLinksJson: true }));
  const run = await runProbe(
    { slug: "nolinks-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "alive", JSON.stringify(run.checks));
  assert.equal(run.verdict?.reason, "all_passed");
  const linksCheck = run.checks.find((c) => c.id === "W1.links_json");
  assert.equal(linksCheck?.status, "skipped");
});

test("agentic_web probe recognizes top-level link_slots references in .network.json", async () => {
  const base = await startFixture(makeAgenticHandler({ withLinkSlot: true }));
  const run = await runProbe(
    { slug: "slot-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "alive", JSON.stringify(run.checks));
  assert.equal(run.verdict?.reason, "all_passed");
  const netCheck = run.checks.find((c) => c.id === "W1.network_resolved");
  assert.equal(netCheck?.status, "pass");
});

test("agentic_web probe catches missing CORS on .network.json as w0_failed", async () => {
  const base = await startFixture(makeAgenticHandler({ dropNetworkCors: true }));
  const run = await runProbe(
    { slug: "nocors-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "degraded");
  assert.equal(run.verdict?.reason, "w0_failed");
  assert.deepEqual(run.verdict?.failedChecks, ["W0.cors_public_artifacts"]);
});

test("agentic_web probe catches broken front_man as w1_failed", async () => {
  const base = await startFixture(makeAgenticHandler({ badFrontMan: true }));
  const run = await runProbe(
    { slug: "badfm-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "degraded");
  assert.equal(run.verdict?.reason, "w1_failed");
  assert.deepEqual(run.verdict?.failedChecks, ["W1.network_resolved"]);
});

test("agentic_web probe catches X-Frame-Options SAMEORIGIN on bridge as w2_failed", async () => {
  const base = await startFixture(makeAgenticHandler({ blockBridgeFrame: true }));
  const run = await runProbe(
    { slug: "xfo-agent", surface: "agentic_web", kind: "remote", manifestUrl: `${base}/agent-manifest.json` },
    { control: async () => true, net: { allowHttp: true, allowAddress: () => true } },
  );
  assert.equal(run.verdict?.verdict, "degraded");
  assert.equal(run.verdict?.reason, "w2_failed");
  assert.deepEqual(run.verdict?.failedChecks, ["W2.bridge_reachable"]);
});

test("probeBrowserCors reports OPTIONS preflight allowOrigin and session exposure", async () => {
  const corsBase = await startFixture((req, res) => {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "Mcp-Session-Id",
    });
    res.end();
  });
  const noCorsBase = await startFixture((_req, res) => {
    res.writeHead(405);
    res.end();
  });

  const ok = await probeBrowserCors(`${corsBase}/mcp`, { allowHttp: true, allowAddress: () => true });
  assert.equal(ok.preflightAllowed, true);
  assert.equal(ok.allowOrigin, "*");
  assert.equal(ok.exposesSessionId, true);

  const bad = await probeBrowserCors(`${noCorsBase}/mcp`, { allowHttp: true, allowAddress: () => true });
  assert.equal(bad.preflightAllowed, false);
});

test("validateRegistryTarget rejects SSRF, UTM and ranking fields", () => {
  assert.equal(validateRegistryTarget({
    slug: "good-mcp", surface: "mcp", name: "Good", author: "Org", category: "Developer tools",
    kind: "remote", endpointUrl: "https://mcp.good.example/mcp", sourceUrl: "https://good.example",
  }).ok, true);

  assert.equal(validateRegistryTarget({
    slug: "bad-ssrf", surface: "mcp", name: "Bad", author: "Org", category: "Developer tools",
    kind: "remote", endpointUrl: "https://127.0.0.1/mcp", sourceUrl: "https://good.example",
  }).ok, false);

  assert.equal(validateRegistryTarget({
    slug: "bad-bias", surface: "mcp", name: "Bad", author: "Org", category: "Developer tools",
    kind: "remote", endpointUrl: "https://mcp.good.example/mcp", sourceUrl: "https://good.example", score: 100,
  }).ok, false);
});

test("open-source registry directory validates cleanly when present", () => {
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const candidates = [
    path.resolve(pkgRoot, "..", "..", "open-source", "knot-verified", "registry"),
    path.resolve(pkgRoot, "..", "..", "registry"),
  ];
  const regDir = candidates.find((p) => existsSync(p));
  assert.ok(regDir, "registry directory should exist");
  const targets = loadRegistryDir(regDir);
  assert.ok(targets.length >= 130);
  assert.ok(targets.some((t) => t.slug === "knot" && t.surface === "mcp"));
  assert.ok(targets.some((t) => t.slug === "knot-verified" && t.surface === "agentic_web"));
});

test("buildSite emits Open Agentic Web pages, AgentFacts receipts and valid manifest", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const l3 = { uptime: { "24h": 1, "7d": 1, "30d": 1 }, sampleSize: { "24h": 1, "7d": 1, "30d": 1 }, latency: { initialize: { p50: 80, p95: 90 }, calls: { p50: 50, p95: 60 } }, flakiness: 0, versionDrift: [] };
  const mcp: ServerView = {
    slug: "ctx", surface: "mcp", name: "Ctx", author: "Upstash", category: "Docs", tier: "anchor", kind: "remote",
    endpointUrl: "https://ctx.example/mcp", sourceUrl: "https://ctx.example", enrichment: {}, l3, history: [],
    current: { verdict: "alive", reason: "all_passed", failedChecks: [], untestedTools: 0, checkedAt: "2026-12-04T11:00:00Z", methodologyVersion: "1.1.0", checks: [{ id: "L0.initialize", status: "pass" }], metrics: {}, facts: { transport: "streamable-http", authModel: "none", credentialsInUrl: false, capabilities: ["tools"], toolAnnotations: { readOnly: 1, destructive: 0, unmarked: 0 }, browserCors: { preflightAllowed: true, allowOrigin: "*", exposesSessionId: true } } },
  };
  const agent: ServerView = {
    slug: "atlas", surface: "agentic_web", name: "Atlas", author: "Atlas", category: "Directories and search", tier: "agentic-web", kind: "remote",
    manifestUrl: "https://atlas.example/agent-manifest.json", sourceUrl: "https://atlas.example", enrichment: {}, l3, history: [],
    current: { verdict: "alive", reason: "all_passed", failedChecks: [], untestedTools: 0, checkedAt: "2026-12-04T11:00:00Z", methodologyVersion: "1.1.0", checks: [{ id: "W0.manifest_json", status: "pass" }], metrics: {}, facts: { transport: "agentic-web-browser", authModel: "none", credentialsInUrl: false, capabilities: [], toolAnnotations: { readOnly: 0, destructive: 0, unmarked: 0 }, browserCors: { preflightAllowed: true, allowOrigin: "*", exposesSessionId: false }, agenticWeb: { peerPolicyMode: "closed", allowedPeersCount: 0, actionCount: 2, bridgeDeclared: true } } },
  };
  const data: SiteData = { generatedAt: "2026-12-04T12:00:00Z", methodologyVersion: "1.1.0", environment: "production", servers: [mcp, agent] };
  const files = buildSite(data, { methodologyMarkdown: "# M\n", now });

  for (const key of ["agents.html", "agents/atlas.html", "agents/atlas.json", "agents.json", "agents.csv", "submit.html", "report.html", "agentfacts/ctx.json", "agentfacts/atlas.json", "agent-manifest.json", "links.json", "knot_verified.hocon", "verified-page.js", "site-actions.js", "bridge/bridge-actions.js", "site.js"]) {
    assert.ok(files.has(key), `missing ${key}`);
  }
  const bridgeJs = files.get("bridge/bridge-actions.js")!;
  assert.match(bridgeJs, /callerOrigins:\s*\[\s*"\*"\s*\]/);
  assert.equal((bridgeJs.match(/callerOrigins:\s*\[\s*"\*"\s*\]/g) ?? []).length, 4);
  const af = buildAgentFacts(agent, data.generatedAt);
  assert.equal(af.slug, "atlas");
  assert.match(af.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(files.get("agentfacts/atlas.json")!).evidenceSha256, af.evidenceSha256);
});

test("computePolicySummary detects CORS regression, peer_policy widening, HTTP 402, bridge framing block and contract drift", () => {
  const summary = computePolicySummary(
    [
      {
        startedAt: "2026-12-01T00:00:00Z",
        runKind: "full",
        controlOk: true,
        signals: { authRequired: false },
        checks: [
          { id: "W0.manifest_json", status: "pass", evidence: { httpStatus: 200 } },
          { id: "W2.bridge_reachable", status: "pass" },
          { id: "L2.bad_input", status: "pass" },
        ],
        facts: {
          authModel: "none",
          toolsHash: "aaaa1111bbbb2222",
          browserCors: { preflightAllowed: true, allowOrigin: "*", exposesSessionId: true, httpStatus: 200 },
          agenticWeb: { peerPolicyMode: "closed", allowedPeersCount: 1, allowedPeers: ["https://connectknot.com"], bridgeFrameable: true, slyDataDeclared: true },
        },
        toolsHash: "aaaa1111bbbb2222",
      },
      {
        startedAt: "2026-12-04T00:00:00Z",
        runKind: "full",
        controlOk: true,
        signals: { authRequired: false },
        checks: [
          { id: "W0.manifest_json", status: "fail", detail: "http 402", evidence: { httpStatus: 402 } },
          { id: "W2.bridge_reachable", status: "fail", detail: "framing blocked (SAMEORIGIN)" },
          { id: "L2.bad_input", status: "fail" },
        ],
        facts: {
          authModel: "none",
          toolsHash: "cccc3333dddd4444",
          browserCors: { preflightAllowed: false, allowOrigin: null, exposesSessionId: false, httpStatus: 402 },
          agenticWeb: { peerPolicyMode: "open", allowedPeersCount: 2, allowedPeers: ["https://connectknot.com", "https://newpeer.example"], bridgeFrameable: false, slyDataDeclared: true },
        },
        toolsHash: "cccc3333dddd4444",
      },
    ],
    "agentic_web",
  );
  assert.ok(summary);
  assert.match(summary.hash, /^[a-f0-9]{16}$/);
  assert.equal(summary.runCount, 2);
  const issueCodes = new Set(summary.activeIssues.map((i) => i.code));
  for (const code of ["http_402_gate", "cors_blocked", "bridge_framing_blocked", "bad_input_accepted", "open_peer_policy"] as const) {
    assert.ok(issueCodes.has(code), `missing active issue ${code}`);
  }
  const fields = new Set(summary.drift.map((d) => d.field));
  for (const field of ["browser_cors", "mcp_session_header", "http_status", "peer_policy", "allowed_peers", "bridge_framing", "bad_input_guard", "tools_contract"] as const) {
    assert.ok(fields.has(field), `missing drift field ${field}`);
  }
});
