import type { ServerView } from "./types";

const DAY_MS = 86_400_000;
const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const day = (iso: string) => iso.slice(0, 10);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `${(n * 100).toFixed(1)}%`);
const ms = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `${Math.round(n)} ms`);
const tip = (text: string) =>
  `<button type="button" class="tip" aria-label="${esc(text)}" data-tip="${esc(text)}">i</button>`;

interface HistoryEntry {
  startedAt: string;
  runKind: "full" | "l0";
  l0Ok: boolean;
  verdict?: string;
}

interface LatencyPoint {
  startedAt: string;
  tMs: number;
  ms: number;
  runKind: string;
  status: "ok" | "deg" | "bad" | "na";
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function fallbackHistoryFromRawRuns(rawRuns: unknown[] | undefined): HistoryEntry[] {
  if (!Array.isArray(rawRuns)) return [];
  const out: HistoryEntry[] = [];
  for (const item of rawRuns) {
    const r = asRecord(item);
    if (!r || typeof r.startedAt !== "string") continue;
    const attempts = Array.isArray(r.l0Attempts) ? r.l0Attempts : [];
    const l0Ok = attempts.length > 0 ? attempts.some(Boolean) : true;
    const runKind: "full" | "l0" = r.runKind === "l0" ? "l0" : "full";
    const signals = asRecord(r.signals);
    const verdict =
      typeof r.verdict === "string"
        ? r.verdict
        : !l0Ok
          ? "dead"
          : signals?.authRequired || signals?.needsCredentials
            ? "unverifiable"
            : undefined;
    out.push({ startedAt: r.startedAt, runKind, l0Ok, verdict });
  }
  return out;
}

function extractLatencyPoints(rawRuns: unknown[] | undefined, historyByStart: Map<string, HistoryEntry>): LatencyPoint[] {
  if (!Array.isArray(rawRuns) || rawRuns.length === 0) return [];
  const pts: LatencyPoint[] = [];
  for (const item of rawRuns) {
    const r = asRecord(item);
    if (!r || typeof r.startedAt !== "string") continue;
    const tMs = Date.parse(r.startedAt);
    if (!Number.isFinite(tMs)) continue;
    const metrics = asRecord(r.metrics);
    const initMs = metrics?.initializeMs;
    if (typeof initMs !== "number" || !Number.isFinite(initMs) || initMs < 0) continue;

    const h = historyByStart.get(r.startedAt);
    const attempts = Array.isArray(r.l0Attempts) ? r.l0Attempts : [];
    const l0Ok = h ? h.l0Ok : attempts.length > 0 ? attempts.some(Boolean) : true;
    const signals = asRecord(r.signals);
    const verdict = h?.verdict ?? (typeof r.verdict === "string" ? r.verdict : undefined);
    const status: LatencyPoint["status"] =
      !l0Ok || verdict === "dead"
        ? "bad"
        : verdict === "degraded"
          ? "deg"
          : verdict === "unverifiable" || signals?.authRequired || signals?.needsCredentials
            ? "na"
            : "ok";
    const runKind = h?.runKind ?? (r.runKind === "l0" ? "l0" : "full");
    pts.push({ startedAt: r.startedAt, tMs, ms: Math.round(initMs), runKind, status });
  }
  pts.sort((a, b) => a.tMs - b.tMs);
  return pts;
}

const STATUS_COLORS: Record<LatencyPoint["status"], string> = {
  ok: "var(--ok)",
  deg: "var(--warn)",
  bad: "var(--bad)",
  na: "var(--na)",
};

const STATUS_LABELS: Record<LatencyPoint["status"], string> = {
  ok: "up",
  deg: "degraded",
  bad: "down",
  na: "unverifiable",
};

function buildLatencySparkline(points: LatencyPoint[], p50: number | null | undefined): string {
  if (points.length < 2) return "";
  const values = points.map((p) => p.ms);
  const minMs = Math.min(...values);
  const maxMs = Math.max(...values);
  const yMax = Math.max(50, Math.ceil((maxMs * 1.15) / 50) * 50);

  const x0 = 48;
  const x1 = 706;
  const y0 = 14;
  const y1 = 104;
  const plotW = x1 - x0;
  const plotH = y1 - y0;

  const tMin = points[0].tMs;
  const tMax = points[points.length - 1].tMs;
  const tSpan = tMax - tMin;

  const xAt = (p: LatencyPoint, idx: number) =>
    tSpan > 0 ? x0 + ((p.tMs - tMin) / tSpan) * plotW : x0 + (idx / Math.max(1, points.length - 1)) * plotW;
  const yAt = (v: number) => y1 - (Math.min(yMax, Math.max(0, v)) / yMax) * plotH;

  const coords = points.map((p, idx) => ({ x: Number(xAt(p, idx).toFixed(1)), y: Number(yAt(p.ms).toFixed(1)), p }));
  const linePts = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const areaPts = `${coords[0].x},${y1} ${linePts} ${coords[coords.length - 1].x},${y1}`;

  const gridVals = [0, Math.round(yMax / 2), yMax];
  const grid = gridVals
    .map((v) => {
      const y = Number(yAt(v).toFixed(1));
      return `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="hsl(210 22% 17% / .10)" stroke-width="1"/><text x="${x0 - 8}" y="${y + 3}" text-anchor="end" fill="var(--muted)" font-size="10" font-family="'DM Mono',monospace">${v}</text>`;
    })
    .join("");

  const p50Line =
    typeof p50 === "number" && Number.isFinite(p50) && p50 >= 0 && p50 <= yMax
      ? (() => {
          const py = Number(yAt(p50).toFixed(1));
          const labelY = py < y0 + 11 ? py + 11 : py - 4;
          return `<line x1="${x0}" y1="${py}" x2="${x1}" y2="${py}" stroke="var(--primary)" stroke-width="1" stroke-dasharray="4 4" opacity=".65"/><text x="${x1}" y="${labelY}" text-anchor="end" fill="var(--primary)" font-size="10" font-family="'DM Mono',monospace">p50 ${Math.round(p50)} ms</text>`;
        })()
      : "";

  const dots = coords
    .map(({ x, y, p }) => {
      const ts = p.startedAt.replace("T", " ").slice(0, 16);
      const label = `${ts} UTC: ${p.ms} ms (${p.runKind}, ${STATUS_LABELS[p.status]})`;
      return `<circle cx="${x}" cy="${y}" r="3" fill="${STATUS_COLORS[p.status]}" stroke="var(--card)" stroke-width="1"><title>${esc(label)}</title></circle>`;
    })
    .join("");

  const firstDay = day(points[0].startedAt);
  const lastDay = day(points[points.length - 1].startedAt);

  return `<div class="spark-head"><span>Start latency (ms)</span><span>min ${minMs} ms &middot; max ${maxMs} ms</span></div>
<svg class="spark-svg" viewBox="0 0 720 132" role="img" aria-label="Start latency over ${points.length} runs in the last 30 days">${grid}${p50Line}<polygon points="${areaPts}" fill="hsl(189 44% 31% / .11)"/><polyline points="${linePts}" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}<text x="${x0}" y="124" fill="var(--muted)" font-size="10" font-family="'DM Mono',monospace">${esc(firstDay)}</text><text x="${x1}" y="124" text-anchor="end" fill="var(--muted)" font-size="10" font-family="'DM Mono',monospace">${esc(lastDay)}</text></svg>`;
}

/** Builds the responsive 30-day status bar strip and start-latency sparkline section for target detail pages. */
export function buildHistoryChartSection(s: ServerView, rawRuns: unknown[] | undefined, now: number): string {
  const folder = s.surface === "agentic_web" ? "agents" : "servers";
  const history: HistoryEntry[] = s.history.length > 0 ? s.history : fallbackHistoryFromRawRuns(rawRuns);
  const heading = `<h2>30-day run history${tip("Daily status bars and start latency across recorded runs in the last 30 days. Hover or focus any bar for counts.")}</h2>`;

  if (history.length === 0) {
    return `<section class="history-section">${heading}<p class="muted">No runs recorded in the last 30 days.</p></section>`;
  }

  const byDay = new Map<string, HistoryEntry[]>();
  const historyByStart = new Map<string, HistoryEntry>();
  for (const h of history) {
    const key = day(h.startedAt);
    const list = byDay.get(key) ?? [];
    list.push(h);
    byDay.set(key, list);
    historyByStart.set(h.startedAt, h);
  }

  const endUtcDay = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const days: string[] = [];
  for (let i = 29; i >= 0; i--) {
    days.push(new Date(endUtcDay - i * DAY_MS).toISOString().slice(0, 10));
  }

  const bars = days
    .map((d, idx) => {
      const runs = byDay.get(d) ?? [];
      const edgeCls = idx <= 5 ? " tip-left" : idx >= 24 ? " tip-right" : "";
      if (runs.length === 0) {
        const label = `${d}: no runs recorded`;
        return `<button type="button" class="day-bar empty${edgeCls}" aria-label="${esc(label)}" data-tip="${esc(label)}"></button>`;
      }
      const total = runs.length;
      const down = runs.filter((r) => !r.l0Ok || r.verdict === "dead").length;
      const deg = runs.filter((r) => r.l0Ok && r.verdict === "degraded").length;
      const unv = runs.filter((r) => r.l0Ok && r.verdict === "unverifiable").length;
      const up = total - down;
      const plural = total === 1 ? "" : "s";

      let cls = "ok";
      let label = `${d}: ${total} run${plural}, up`;
      if (down === total) {
        cls = "bad";
        label = `${d}: ${total} run${plural}, all down`;
      } else if (down > 0 || deg > 0) {
        cls = "deg";
        const parts = [`${up}/${total} up`];
        if (deg > 0) parts.push(`${deg} degraded`);
        if (down > 0) parts.push(`${down} down`);
        label = `${d}: ${parts.join(", ")}`;
      } else if (unv === total) {
        cls = "na";
        label = `${d}: ${total} run${plural}, unverifiable`;
      }
      return `<button type="button" class="day-bar ${cls}${edgeCls}" aria-label="${esc(label)}" data-tip="${esc(label)}"></button>`;
    })
    .join("");

  const p50 = s.l3.latency.initialize.p50;
  const p95 = s.l3.latency.initialize.p95;
  const summaryParts = [`${history.length} run${history.length === 1 ? "" : "s"}`, `30d uptime ${pct(s.l3.uptime["30d"])}`];
  if (p50 !== null && p50 !== undefined) summaryParts.push(`p50 ${ms(p50)}`);
  if (p95 !== null && p95 !== undefined) summaryParts.push(`p95 ${ms(p95)}`);

  const legend = `<span class="legend"><span class="lg"><i class="swatch ok"></i>Up</span><span class="lg"><i class="swatch deg"></i>Degraded</span><span class="lg"><i class="swatch bad"></i>Down</span><span class="lg"><i class="swatch na"></i>Unverifiable</span><span class="lg"><i class="swatch empty"></i>No run</span></span>`;
  const sparkline = buildLatencySparkline(extractLatencyPoints(rawRuns, historyByStart), p50);

  return `<section class="history-section">${heading}<div class="card history-card"><div class="history-top"><span class="muted">${esc(summaryParts.join(" · "))}</span>${legend}</div><div class="day-strip" role="group" aria-label="Daily status over the last 30 days">${bars}</div><div class="day-axis"><span>${esc(days[0])}</span><span>15 days ago</span><span>${esc(days[29])}</span></div>${sparkline}<p class="history-foot"><a href="/verified/${folder}/${esc(s.slug)}.runs.json">Raw 30-day runs JSON</a></p></div></section>`;
}
