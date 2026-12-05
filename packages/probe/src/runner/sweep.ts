import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runProbe, type ProbeOptions, type ProbeRun, type ProbeTarget } from "../probe";

export interface RunnerConfig {
  apiUrl: string;
  token: string;
  region?: string;
  spoolDir: string;
  concurrency: number;
}

export function loadConfig(env: Record<string, string | undefined>): RunnerConfig {
  if (!env.KNOT_API_URL) throw new Error("KNOT_API_URL is not set. Set it to the Knot API origin, for example https://api.connectknot.com.");
  if (!env.VERIFIED_INGEST_TOKEN) throw new Error("VERIFIED_INGEST_TOKEN is not set. Ask for the ingest token and set it in the runner environment.");
  return {
    apiUrl: env.KNOT_API_URL.replace(/\/+$/, ""),
    token: env.VERIFIED_INGEST_TOKEN,
    region: env.VERIFIED_REGION,
    spoolDir: env.VERIFIED_SPOOL_DIR ?? "./verified-spool",
    concurrency: Number(env.VERIFIED_CONCURRENCY ?? 4),
  };
}

export type PostResult = { slug: string; status: string; reason?: string };
export type Poster = (runs: ProbeRun[]) => Promise<PostResult[]>;

export interface SweepInput {
  targets: ProbeTarget[];
  probe?: (t: ProbeTarget) => Promise<ProbeRun>;
  probeOptions?: ProbeOptions;
  post: Poster;
  spoolDir: string;
  batchSize?: number;
  concurrency?: number;
  dryRun?: boolean;
  /** Write every run to the spool and post nothing. A later normal sweep replays them. */
  spoolOnly?: boolean;
  log?: (line: string) => void;
}

export interface SweepSummary { runs: ProbeRun[]; posted: number; spooled: number; replayed: number; failedProbes: string[] }

/** HTTP poster for the ingest endpoint. The token is sent only in the Authorization header. */
export function httpPoster(cfg: Pick<RunnerConfig, "apiUrl" | "token">): Poster {
  return async (runs) => {
    const res = await fetch(`${cfg.apiUrl}/api/verified/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify({ runs }),
    });
    if (!res.ok) throw new Error(`ingest returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return ((await res.json()) as { results: PostResult[] }).results;
  };
}

const spoolName = (r: ProbeRun) => `${r.startedAt.replace(/[:.]/g, "-")}__${r.slug}__${r.runKind}.json`;

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (let t = queue.shift(); t !== undefined; t = queue.shift()) await fn(t); }));
}

export async function runSweep(input: SweepInput): Promise<SweepSummary> {
  const log = input.log ?? ((l) => console.log(l));
  const probe = input.probe ?? ((t: ProbeTarget) => runProbe(t, input.probeOptions));
  const batchSize = input.batchSize ?? 10;
  const summary: SweepSummary = { runs: [], posted: 0, spooled: 0, replayed: 0, failedProbes: [] };
  if (!input.dryRun) mkdirSync(input.spoolDir, { recursive: true });

  // A post result of stored, duplicate or rejected is final. Only a thrown error keeps a run in the spool.
  const send = async (runs: ProbeRun[], fromSpool: boolean) => {
    for (let i = 0; i < runs.length; i += batchSize) {
      const batch = runs.slice(i, i + batchSize);
      try {
        const results = await input.post(batch);
        for (const r of batch) {
          const res = results.find((x) => x.slug === r.slug);
          if (res?.status === "rejected") log(`rejected ${r.slug}: ${res.reason ?? "unknown"}`);
          if (fromSpool) { try { unlinkSync(path.join(input.spoolDir, spoolName(r))); } catch { /* already gone */ } summary.replayed++; }
          else summary.posted++;
        }
      } catch (e) {
        log(`post failed (${(e as Error).message}); spooling ${batch.length} run(s)`);
        if (!fromSpool) for (const r of batch) { writeFileSync(path.join(input.spoolDir, spoolName(r)), JSON.stringify(r)); summary.spooled++; }
      }
    }
  };

  if (!input.dryRun && !input.spoolOnly) {
    const spooled = readdirSync(input.spoolDir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(path.join(input.spoolDir, f), "utf8")) as ProbeRun);
    if (spooled.length) { log(`replaying ${spooled.length} spooled run(s)`); await send(spooled, true); }
  }

  const pending: ProbeRun[] = [];
  await pool(input.targets, input.concurrency ?? 4, async (t) => {
    try {
      const run = await probe(t);
      summary.runs.push(run);
      if (input.spoolOnly) { writeFileSync(path.join(input.spoolDir, spoolName(run)), JSON.stringify(run)); summary.spooled++; } else pending.push(run);
      log(`${t.slug}: ${run.verdict?.verdict ?? run.runKind}`);
    } catch (e) {
      summary.failedProbes.push(t.slug);
      log(`${t.slug}: probe error ${(e as Error).message}`);
    }
  });
  if (!input.spoolOnly && !input.dryRun && pending.length) await send(pending, false);
  return summary;
}
