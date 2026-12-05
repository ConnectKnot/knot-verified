import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadFromSpool } from "../src/site/load";
import { writeSite } from "../src/site/write";
import { buildSite } from "../src/site/build";
import type { Candidate } from "../src/seed";
import type { ProbeRun } from "../src/probe";

const cand = (title: string, over: Partial<Candidate> = {}): Candidate & { stars?: number | null; downloads?: [string, number | null] | null } =>
  ({ name: `x/${title.toLowerCase()}`, title, author: "a", kind: "remote", remote: [`https://${title.toLowerCase()}.example/mcp`], pkgs: [], src: "https://src", repo: null, tier: "anchor", stars: 10, downloads: ["npm", 500], ...over });
const pass = (id: string) => ({ id, status: "pass" }) as never;
const run = (slug: string, startedAt: string, over: Partial<ProbeRun> = {}): ProbeRun => ({
  slug, methodologyVersion: "1.0.0", probeVersion: "0.1.0", runKind: "full", startedAt, finishedAt: startedAt, controlOk: true, l0Attempts: [true],
  signals: { authRequired: false, needsCredentials: false }, checks: [pass("L0.initialize"), pass("L1.tool_schemas")], metrics: { initializeMs: 150, callMs: [80] }, facts: { authModel: "none" }, serverVersion: "1.0.0", toolsHash: "h1", ...over,
});
const spoolWith = (runs: ProbeRun[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), "kv-load-"));
  runs.forEach((r, i) => writeFileSync(path.join(dir, `${i}.json`), JSON.stringify(r)));
  return dir;
};
const NOW = Date.parse("2026-11-02T12:00:00Z");

test("the site data is built from spooled runs and candidates, with the verdict derived here", async () => {
  const dir = spoolWith([
    run("alpha", "2026-11-01T00:00:00.000Z", { verdict: { verdict: "dead" } as never }),
    run("alpha", "2026-11-02T00:00:00.000Z", { checks: [pass("L0.initialize"), { id: "L1.tool_schemas", status: "fail", detail: "bad" } as never] }),
    run("beta", "2026-11-02T00:00:00.000Z", { signals: { authRequired: true, needsCredentials: false }, checks: [pass("L0.reachable")] }),
  ]);
  const data = await loadFromSpool({ spoolDir: dir, candidates: [cand("Alpha"), cand("Beta"), cand("Gamma")], now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  const by = Object.fromEntries(data.servers.map((s) => [s.slug, s]));
  assert.equal(by.alpha.current?.verdict, "degraded", "the newest run decides, and a stored verdict is ignored");
  assert.equal(by.alpha.current?.checkedAt, "2026-11-02T00:00:00.000Z");
  assert.equal(by.beta.current?.verdict, "unverifiable");
  assert.equal(by.gamma.current, undefined);
  assert.equal(by.alpha.enrichment.stars, 10);
  assert.equal(by.alpha.enrichment.downloads?.lastMonth, 500);
  assert.equal(by.alpha.l3.sampleSize["30d"], 2);
  assert.equal(by.alpha.history.length, 2);
  assert.equal(data.environment, "staging");
});

test("l0-only runs count toward uptime but never set a verdict", async () => {
  const dir = spoolWith([run("alpha", "2026-11-01T00:00:00.000Z"), run("alpha", "2026-11-02T06:00:00.000Z", { runKind: "l0", l0Attempts: [false, false, false], checks: [] })]);
  const data = await loadFromSpool({ spoolDir: dir, candidates: [cand("Alpha")], now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  assert.equal(data.servers[0].current?.verdict, "alive");
  assert.equal(data.servers[0].l3.uptime["30d"], 0.5);
});

test("start latency is reported for remote servers only, since a stdio start includes the install", async () => {
  const dir = spoolWith([run("alpha", "2026-11-02T00:00:00.000Z", { metrics: { initializeMs: 13000, callMs: [80] } }), run("beta", "2026-11-02T00:00:00.000Z", { metrics: { initializeMs: 13000, callMs: [80] } })]);
  const stdio = cand("Beta", { kind: "stdio", remote: [], pkgs: ["npm:beta-pkg"] });
  const data = await loadFromSpool({ spoolDir: dir, candidates: [cand("Alpha"), stdio], now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  const by = Object.fromEntries(data.servers.map((s) => [s.slug, s]));
  assert.equal(by.alpha.l3.latency.initialize.p95, 13000);
  assert.equal(by.beta.l3.latency.initialize.p95, null);
  assert.equal(by.beta.l3.latency.calls.p50, 80);
});

test("runs that could not be judged do not count as downtime", async () => {
  const dir = spoolWith([
    run("alpha", "2026-11-01T00:00:00.000Z", { l0Attempts: [false, false, false], signals: { authRequired: false, needsCredentials: true }, checks: [{ id: "L0.initialize", status: "fail" } as never] }),
    run("alpha", "2026-11-02T00:00:00.000Z", { l0Attempts: [false, false, false], controlOk: false, checks: [{ id: "L0.initialize", status: "fail" } as never] }),
  ]);
  const data = await loadFromSpool({ spoolDir: dir, candidates: [cand("Alpha")], now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  assert.equal(data.servers[0].l3.sampleSize["30d"], 0);
  assert.equal(data.servers[0].l3.uptime["30d"], null);
  assert.equal(data.servers[0].current?.verdict, "unverifiable");
});

test("writeSite writes every file under the output folder and refuses paths that escape it", () => {
  const out = mkdtempSync(path.join(tmpdir(), "kv-out-"));
  writeSite(new Map([["index.html", "<p>x</p>"], ["servers/a.json", "{}"]]), out);
  assert.equal(readFileSync(path.join(out, "servers/a.json"), "utf8"), "{}");
  assert.throws(() => writeSite(new Map([["../evil.txt", "x"]]), out), /outside/);
  assert.equal(existsSync(path.join(out, "..", "evil.txt")), false);
});

test("the real candidate list builds a full site with every server listed", async () => {
  const pkgDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const mono = path.resolve(pkgDir, "..", "..", "docs", "verified", "candidates.json");
  const standalone = path.resolve(pkgDir, "..", "..", "docs", "candidates.json");
  const file = existsSync(mono) ? mono : standalone;
  const candidates = JSON.parse(readFileSync(file, "utf8")) as Candidate[];
  const data = await loadFromSpool({ spoolDir: spoolWith([]), candidates, now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  assert.equal(data.servers.length, 50);
  const files = buildSite(data, { methodologyMarkdown: "# M\n", now: NOW });
  assert.equal([...files.keys()].filter((k) => k.startsWith("servers/") && k.endsWith(".html")).length, 50);
});

test("raw runs for the last 30 days are carried with their checks, newest first", async () => {
  const dir = spoolWith([run("alpha", "2026-11-01T00:00:00.000Z"), run("alpha", "2026-11-02T00:00:00.000Z"), run("alpha", "2026-09-01T00:00:00.000Z")]);
  const data = await loadFromSpool({ spoolDir: dir, candidates: [cand("Alpha")], now: NOW, environment: "staging", resolveVersion: async () => "1.0.0" });
  const runs = data.rawRuns?.alpha as { startedAt: string; checks: unknown[] }[];
  assert.deepEqual(runs.map((r) => r.startedAt), ["2026-11-02T00:00:00.000Z", "2026-11-01T00:00:00.000Z"]);
  assert.ok(runs[0].checks.length > 0);
});
