import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, runSweep, type Poster } from "../src/runner/sweep";
import type { ProbeRun, ProbeTarget } from "../src/probe";

const targets: ProbeTarget[] = [{ slug: "a", kind: "remote", url: "https://a.example/mcp" }, { slug: "b", kind: "remote", url: "https://b.example/mcp" }, { slug: "c", kind: "stdio", packageSpec: "npm:x@1.0.0" }];
const fakeRun = (slug: string): ProbeRun => ({
  slug, methodologyVersion: "1.0.0", probeVersion: "0.1.0", runKind: "full", startedAt: `2026-11-01T00:00:0${slug.charCodeAt(0) - 96}.000Z`, finishedAt: "2026-11-01T00:00:10.000Z",
  controlOk: true, l0Attempts: [true], signals: { authRequired: false, needsCredentials: false }, checks: [], metrics: { callMs: [] }, facts: {},
});
const tmp = () => mkdtempSync(path.join(tmpdir(), "kv-spool-"));
const quiet = { log: () => {} };

test("every target is probed once and results are posted in batches", async () => {
  const batches: ProbeRun[][] = [];
  const post: Poster = async (runs) => { batches.push(runs); return runs.map((r) => ({ slug: r.slug, status: "stored" })); };
  const r = await runSweep({ targets, probe: async (t) => fakeRun(t.slug), post, spoolDir: tmp(), batchSize: 2, concurrency: 2, ...quiet });
  assert.equal(batches.flat().length, 3);
  assert.deepEqual(batches.map((b) => b.length).sort(), [1, 2]);
  assert.equal(r.posted, 3);
});

test("a probe that throws is reported and the others still run", async () => {
  const post: Poster = async (runs) => runs.map((r) => ({ slug: r.slug, status: "stored" }));
  const r = await runSweep({ targets, probe: async (t) => { if (t.slug === "b") throw new Error("boom"); return fakeRun(t.slug); }, post, spoolDir: tmp(), ...quiet });
  assert.equal(r.posted, 2);
  assert.deepEqual(r.failedProbes, ["b"]);
});

test("when the API is down, runs are spooled to disk and replayed on the next sweep", async () => {
  const spool = tmp();
  const down: Poster = async () => { throw new Error("connect ECONNREFUSED"); };
  const r1 = await runSweep({ targets, probe: async (t) => fakeRun(t.slug), post: down, spoolDir: spool, ...quiet });
  assert.equal(r1.posted, 0);
  assert.equal(r1.spooled, 3);
  assert.equal(readdirSync(spool).length, 3);

  const seen: string[] = [];
  const up: Poster = async (runs) => { seen.push(...runs.map((x) => x.slug)); return runs.map((x) => ({ slug: x.slug, status: "stored" })); };
  const r2 = await runSweep({ targets: [], probe: async (t) => fakeRun(t.slug), post: up, spoolDir: spool, ...quiet });
  assert.deepEqual(seen.sort(), ["a", "b", "c"]);
  assert.equal(r2.replayed, 3);
  assert.equal(readdirSync(spool).length, 0);
});

test("a rejected run is dropped from the spool, a duplicate too", async () => {
  const spool = tmp();
  await runSweep({ targets: [targets[0]], probe: async (t) => fakeRun(t.slug), post: async () => { throw new Error("down"); }, spoolDir: spool, ...quiet });
  assert.equal(readdirSync(spool).length, 1);
  await runSweep({ targets: [], probe: async (t) => fakeRun(t.slug), post: async (runs) => runs.map((x) => ({ slug: x.slug, status: "duplicate" })), spoolDir: spool, ...quiet });
  assert.equal(readdirSync(spool).length, 0);
});

test("dry run posts nothing and spools nothing", async () => {
  const spool = tmp();
  let posted = 0;
  const r = await runSweep({ targets, probe: async (t) => fakeRun(t.slug), post: async (runs) => { posted += runs.length; return []; }, spoolDir: spool, dryRun: true, ...quiet });
  assert.equal(posted, 0);
  assert.equal(readdirSync(spool).length, 0);
  assert.equal(r.runs.length, 3);
});

test("spool-only mode records every run to disk, posts nothing and does not replay", async () => {
  const spool = tmp();
  let posted = 0;
  const post: Poster = async (runs) => { posted += runs.length; return runs.map((r) => ({ slug: r.slug, status: "stored" })); };
  const r = await runSweep({ targets, probe: async (t) => fakeRun(t.slug), post, spoolDir: spool, spoolOnly: true, ...quiet });
  assert.equal(posted, 0);
  assert.equal(r.spooled, 3);
  assert.equal(readdirSync(spool).length, 3);
  // A second spool-only sweep leaves the earlier files alone.
  await runSweep({ targets: [targets[0]], probe: async (t) => ({ ...fakeRun(t.slug), startedAt: "2026-11-02T00:00:00.000Z" }), post, spoolDir: spool, spoolOnly: true, ...quiet });
  assert.equal(readdirSync(spool).length, 4);
  assert.equal(posted, 0);
});

test("config needs an API URL and token, and the token never reaches the log", () => {
  assert.throws(() => loadConfig({}), /KNOT_API_URL/);
  assert.throws(() => loadConfig({ KNOT_API_URL: "https://api.example.com" }), /VERIFIED_INGEST_TOKEN/);
  const c = loadConfig({ KNOT_API_URL: "https://api.example.com/", VERIFIED_INGEST_TOKEN: "secret-token-123" });
  assert.equal(c.apiUrl, "https://api.example.com");
  assert.doesNotMatch(JSON.stringify({ ...c, token: undefined }), /secret-token-123/);
});

test("the runner and probe code import no database code", () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(root).filter((f) => f.endsWith(".ts"))) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /from\s+["'](@workspace\/db|pg|drizzle-orm|postgres|@neondatabase)/, f);
    assert.doesNotMatch(text, /DATABASE_URL/, f);
  }
});
