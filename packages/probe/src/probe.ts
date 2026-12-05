import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { HttpMcpClient } from "./client/http";
import { StdioMcpClient, detectsMissingCredentials, dockerRunArgs, stdioSpecFor, type StdioSpec } from "./client/stdio";
import type { McpClient } from "./client/types";
import { collectFacts, type Facts } from "./l4";
import { probeBrowserCors } from "./layers/b0";
import { runL0, type L0Outcome } from "./layers/l0";
import { runL1, type L1Outcome } from "./layers/l1";
import { runL2 } from "./layers/l2";
import { resolveManifestUrl, runW0, runW1W2, type W0Outcome } from "./layers/w0-w2";
import { safeRequest, type SafeRequestOptions } from "./net/guard";
import { METHODOLOGY_VERSION, PROBE_VERSION, type CheckResult, type Surface, type VerdictResult } from "./types";
import { deriveVerdict } from "./verdict";

export interface ProbeTarget {
  slug: string;
  surface?: Surface;
  kind: "remote" | "stdio";
  url?: string;
  manifestUrl?: string;
  /** Pinned, for example "npm:@scope/name@1.2.3". Runs in a container. */
  packageSpec?: string;
  launch?: { bin?: string; args?: string[] };
  /** A direct command. Tests only: it runs on this machine with no container. */
  stdio?: StdioSpec;
}

export interface ProbeOptions {
  net?: SafeRequestOptions;
  timeoutMs?: number;
  callTimeoutMs?: number;
  startupTimeoutMs?: number;
  retryDelayMs?: number;
  runKind?: "full" | "l0";
  region?: string;
  allow?: ReadonlySet<string>;
  /** Could the probe reach a known-good public host. */
  control?: () => Promise<boolean>;
  beforeAttempt?: (attempt: number) => void;
}

export interface ProbeRun {
  slug: string;
  surface?: Surface;
  methodologyVersion: string;
  probeVersion: string;
  runKind: "full" | "l0";
  region?: string;
  startedAt: string;
  finishedAt: string;
  controlOk: boolean;
  l0Attempts: boolean[];
  /** Inputs to the verdict besides the checks. The server rederives the verdict from these. */
  signals: { authRequired: boolean; needsCredentials: boolean };
  checks: CheckResult[];
  metrics: { initializeMs?: number; toolsListMs?: number; callMs: number[] };
  facts: Partial<Facts>;
  serverVersion?: string;
  toolsHash?: string;
  verdict?: VerdictResult;
}

const CONTROL_URLS = ["https://www.cloudflare.com/cdn-cgi/trace", "https://www.gstatic.com/generate_204"];

export async function defaultControl(): Promise<boolean> {
  for (const u of CONTROL_URLS) {
    try {
      const r = await safeRequest(u, { timeoutMs: 5000 });
      r.abort();
      if (r.status >= 200 && r.status < 400) return true;
    } catch { /* try the next */ }
  }
  return false;
}

function makeClient(t: ProbeTarget, o: ProbeOptions): McpClient {
  if (t.kind === "remote") {
    if (!t.url) throw new Error(`remote target ${t.slug} has no url`);
    return new HttpMcpClient(t.url, { net: o.net, timeoutMs: o.timeoutMs });
  }
  if (t.stdio) return new StdioMcpClient(t.stdio, { timeoutMs: o.timeoutMs, startupTimeoutMs: o.startupTimeoutMs });
  if (!t.packageSpec) throw new Error(`stdio target ${t.slug} has no packageSpec`);
  const spec = stdioSpecFor(t.packageSpec, t.launch);
  const name = `kv-probe-${randomUUID().slice(0, 8)}`;
  return new StdioMcpClient({ command: "docker", args: dockerRunArgs(spec, name) }, {
    timeoutMs: o.timeoutMs,
    startupTimeoutMs: o.startupTimeoutMs ?? 300_000,
    onClose: () => new Promise<void>((r) => { execFile("docker", ["rm", "-f", name], () => r()); }),
  });
}

const hashTools = (tools: { name: string; inputSchema?: unknown }[]) =>
  createHash("sha256").update(JSON.stringify([...tools].map((t) => [t.name, t.inputSchema ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))).digest("hex").slice(0, 16);

async function runAgenticWebProbe(target: ProbeTarget, opts: ProbeOptions, startedAt: Date, controlOk: boolean): Promise<ProbeRun> {
  const runKind = opts.runKind ?? "full";
  const rawUrl = target.manifestUrl ?? target.url;
  if (!rawUrl) throw new Error(`agentic_web target ${target.slug} has no manifestUrl or url`);
  const manifestUrl = resolveManifestUrl(rawUrl);

  const l0Attempts: boolean[] = [];
  let w0!: W0Outcome;
  for (let attempt = 1; attempt <= 3; attempt++) {
    opts.beforeAttempt?.(attempt);
    w0 = await runW0(manifestUrl, { net: opts.net, timeoutMs: opts.timeoutMs });
    l0Attempts.push(w0.ok || w0.authRequired);
    if (w0.ok || w0.authRequired || !controlOk) break;
    if (attempt < 3) await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 60_000));
  }

  const checks: CheckResult[] = [...w0.checks];
  const metrics: ProbeRun["metrics"] = { initializeMs: w0.fetchMs, callMs: [] };
  let serverVersion: string | undefined;
  let toolsHash: string | undefined;
  let agenticWeb = {};

  if (runKind === "full" && w0.ok) {
    const w12 = await runW1W2(w0, checks, { net: opts.net, timeoutMs: opts.timeoutMs });
    checks.push(...w12.checks);
    serverVersion = w12.serverVersion;
    toolsHash = w12.toolsHash;
    agenticWeb = w12.agenticWeb;
    metrics.callMs = w12.callMs;
  }

  const verdict = runKind === "full"
    ? deriveVerdict({ l0Attempts, controlOk, authRequired: w0.authRequired, needsCredentials: false, checks })
    : undefined;

  return {
    slug: target.slug,
    surface: "agentic_web",
    methodologyVersion: METHODOLOGY_VERSION,
    probeVersion: PROBE_VERSION,
    runKind,
    region: opts.region,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    controlOk,
    l0Attempts,
    signals: { authRequired: w0.authRequired, needsCredentials: false },
    checks,
    metrics,
    facts: collectFacts({
      url: manifestUrl,
      transport: "agentic-web-browser",
      authChallenge: w0.authChallenge,
      tls: w0.tls,
      tools: [],
      browserCors: w0.browserCors,
      agenticWeb,
      toolsHash,
    }),
    serverVersion,
    toolsHash,
    verdict,
  };
}

export async function runProbe(target: ProbeTarget, opts: ProbeOptions = {}): Promise<ProbeRun> {
  const startedAt = new Date();
  const runKind = opts.runKind ?? "full";
  const controlOk = await (opts.control ?? defaultControl)();
  if (target.surface === "agentic_web") {
    return runAgenticWebProbe(target, opts, startedAt, controlOk);
  }

  const l0Attempts: boolean[] = [];
  let client!: McpClient;
  let l0!: L0Outcome;
  for (let attempt = 1; attempt <= 3; attempt++) {
    opts.beforeAttempt?.(attempt);
    client = makeClient(target, opts);
    l0 = await runL0(client);
    l0Attempts.push(l0.ok || l0.authRequired);
    if (l0.ok || l0.authRequired || !controlOk) break;
    if (attempt < 3) { await client.close(); await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 60_000)); }
  }

  const checks: CheckResult[] = [...l0.checks];
  // A stdio start includes the package install, so only remote servers report start latency.
  const metrics: ProbeRun["metrics"] = { ...(target.kind === "remote" ? { initializeMs: l0.exchange.ms } : {}), callMs: [] };
  let l1: L1Outcome | undefined;
  let serverVersion: string | undefined;
  let toolsHash: string | undefined;
  try {
    if (runKind === "full" && l0.ok) {
      l1 = await runL1(client, l0);
      checks.push(...l1.checks);
      const l2 = await runL2(client, l1.tools, { callTimeoutMs: opts.callTimeoutMs, allow: opts.allow });
      checks.push(...l2.checks);
      metrics.toolsListMs = client.exchanges.find((e) => e.method === "tools/list")?.ms;
      metrics.callMs = client.exchanges.filter((e) => e.method === "tools/call" && e.message).map((e) => e.ms);
      toolsHash = hashTools(l1.tools as never);
    }
    const browserCors = target.kind === "remote" && target.url && (l0.ok || l0.authRequired)
      ? await probeBrowserCors(target.url, opts.net)
      : undefined;
    const sv = l0.init?.serverInfo?.version;
    serverVersion = typeof sv === "string" && sv ? sv : undefined;
    const needsCredentials = target.kind === "stdio" && !l0.ok && client instanceof StdioMcpClient && detectsMissingCredentials(client.stderrTail());
    const verdict = runKind === "full"
      ? deriveVerdict({ l0Attempts, controlOk, authRequired: l0.authRequired, needsCredentials, checks })
      : undefined;
    return {
      slug: target.slug, surface: "mcp", methodologyVersion: METHODOLOGY_VERSION, probeVersion: PROBE_VERSION, runKind, region: opts.region,
      startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), controlOk, l0Attempts, signals: { authRequired: l0.authRequired, needsCredentials }, checks, metrics,
      facts: collectFacts({
        url: target.url, transport: client.transport, authChallenge: l0.authChallenge, tls: client.exchanges[0]?.tls,
        capabilities: l0.init?.capabilities, tools: (l1?.tools ?? []) as never, browserCors, toolsHash,
      }),
      serverVersion, toolsHash, verdict,
    };
  } finally {
    await client.close();
  }
}
