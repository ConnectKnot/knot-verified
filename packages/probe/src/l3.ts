export interface RunSummary {
  startedAt: string;
  l0Ok: boolean;
  initializeMs?: number;
  callMs: number[];
  version?: string;
  toolsHash?: string;
}

export interface L3 {
  uptime: { "24h": number | null; "7d": number | null; "30d": number | null };
  sampleSize: { "24h": number; "7d": number; "30d": number };
  latency: { initialize: { p50: number | null; p95: number | null }; calls: { p50: number | null; p95: number | null } };
  /** Share of consecutive run pairs whose L0 result differs. */
  flakiness: number | null;
  /** Same version string, different tools hash. */
  versionDrift: { version: string; hashes: string[]; lastChangedAt: string }[];
}

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const HOUR = 3_600_000;

export function computeL3(runs: RunSummary[], now = Date.now()): L3 {
  const sorted = [...runs].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const within = (hours: number) => sorted.filter((r) => now - Date.parse(r.startedAt) <= hours * HOUR && Date.parse(r.startedAt) <= now);
  const share = (rs: RunSummary[]) => (rs.length ? rs.filter((r) => r.l0Ok).length / rs.length : null);
  const w24 = within(24), w7 = within(24 * 7), w30 = within(24 * 30);
  let flips = 0;
  for (let i = 1; i < w30.length; i++) if (w30[i].l0Ok !== w30[i - 1].l0Ok) flips++;
  const byVersion = new Map<string, Map<string, string>>();
  for (const r of w30) {
    if (!r.version || !r.toolsHash) continue;
    const m = byVersion.get(r.version) ?? new Map<string, string>();
    m.set(r.toolsHash, r.startedAt);
    byVersion.set(r.version, m);
  }
  const versionDrift = [...byVersion.entries()].filter(([, m]) => m.size > 1).map(([version, m]) => ({ version, hashes: [...m.keys()], lastChangedAt: [...m.values()].sort().slice(-1)[0] }));
  const init = w30.flatMap((r) => (r.initializeMs === undefined ? [] : [r.initializeMs]));
  const calls = w30.flatMap((r) => r.callMs);
  return {
    uptime: { "24h": share(w24), "7d": share(w7), "30d": share(w30) },
    sampleSize: { "24h": w24.length, "7d": w7.length, "30d": w30.length },
    latency: { initialize: { p50: percentile(init, 50), p95: percentile(init, 95) }, calls: { p50: percentile(calls, 50), p95: percentile(calls, 95) } },
    flakiness: w30.length > 1 ? flips / (w30.length - 1) : null,
    versionDrift,
  };
}
