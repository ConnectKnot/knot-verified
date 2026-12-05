#!/usr/bin/env -S npx tsx
import { readFileSync } from "node:fs";
import type { ProbeTarget } from "../probe";
import { httpPoster, loadConfig, runSweep } from "./sweep";

/**
 * knot-verified-probe [--kind full|l0] [--only slug,slug] [--targets file.json] [--dry-run] [--spool-only]
 *
 * --spool-only writes results to VERIFIED_SPOOL_DIR and posts nothing. A later normal run replays them.
 *
 * Needs KNOT_API_URL and VERIFIED_INGEST_TOKEN. Holds no database credentials: targets come from the
 * API (or a local file) and results go to the authenticated ingest endpoint.
 */
async function main() {
  const args = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const dryRun = args.includes("--dry-run");
  const spoolOnly = args.includes("--spool-only");
  const kind = (flag("kind") ?? "full") as "full" | "l0";
  if (kind !== "full" && kind !== "l0") throw new Error(`--kind must be full or l0, got ${kind}`);
  const cfg = (dryRun || spoolOnly) && flag("targets") ? { apiUrl: "", token: "", spoolDir: process.env.VERIFIED_SPOOL_DIR ?? "./verified-spool", concurrency: 4, region: process.env.VERIFIED_REGION } : loadConfig(process.env);

  let targets: ProbeTarget[];
  if (flag("targets")) targets = JSON.parse(readFileSync(flag("targets")!, "utf8")) as ProbeTarget[];
  else {
    const res = await fetch(`${cfg.apiUrl}/api/verified/targets`, { headers: { authorization: `Bearer ${cfg.token}` } });
    if (!res.ok) throw new Error(`could not read targets: ${res.status}`);
    targets = ((await res.json()) as { targets: ProbeTarget[] }).targets;
  }
  const only = flag("only")?.split(",");
  if (only) targets = targets.filter((t) => only.includes(t.slug));

  const summary = await runSweep({
    targets, post: httpPoster(cfg), spoolDir: cfg.spoolDir, concurrency: cfg.concurrency, dryRun, spoolOnly,
    probeOptions: { runKind: kind, region: cfg.region },
  });
  if (dryRun) console.log(JSON.stringify(summary.runs, null, 2));
  console.log(`done: ${summary.posted} posted, ${summary.spooled} spooled, ${summary.replayed} replayed, ${summary.failedProbes.length} probe errors`);
  if (summary.failedProbes.length) process.exitCode = 1;
}

main().catch((e) => { console.error((e as Error).message); process.exit(2); });
