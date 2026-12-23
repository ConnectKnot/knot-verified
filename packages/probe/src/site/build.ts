import { buildAgentFacts } from "../agentfacts";
import { computePolicySummary, type PolicySummary } from "../policy-drift";
import { CHECK_IDS, METHODOLOGY_VERSION, type CheckResult } from "../types";
import {
  buildAgentManifestJson,
  buildBridgeActionsJs,
  buildLinksJson,
  buildNetworkHocon,
  buildPreflightJs,
  buildSiteActionsJs,
  buildSiteJs,
  buildVerifiedPageJs,
} from "./agentic-bundle";
import { badgeSvg } from "./badge";
import { freshness } from "./freshness";
import { buildHistoryChartSection } from "./history-chart";
import { markdownToHtml, publicMethodology } from "./markdown";
import { SITE, type ServerView, type SiteData } from "./types";

const BASE = `${SITE}/verified`;
const REPO_URL = "https://github.com/ConnectKnot/knot-verified";
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `${(n * 100).toFixed(1)}%`);
const ms = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `${Math.round(n)} ms`);
const day = (iso: string) => iso.slice(0, 10);

export interface BuildOptions {
  methodologyMarkdown: string;
  now?: number;
}

const REASONS: Record<string, string> = {
  all_passed: "Every check that ran passed.",
  l0_failed: "A liveness check failed.",
  l0_failed_3x: "Liveness failed on three attempts, one minute apart.",
  l1_failed: "At least one contract check failed.",
  l2_failed: "At least one behavior check failed.",
  w0_failed: "A public artifact or CORS check failed.",
  w0_failed_3x: "Agent manifest fetch failed on three attempts, one minute apart.",
  w1_failed: "At least one Open Agentic Web contract check failed.",
  w2_failed: "At least one Open Agentic Web behavior check failed.",
  auth_required: "The target answered and requires sign-in. Checks past liveness need credentials, so it is unverifiable, not failed.",
  needs_credentials: "The server cannot start without credentials or services the probe does not have, so it is unverifiable, not failed.",
  control_failed: "The probe's own network check failed in this run, so the result is not trusted. This is unverifiable, not failed.",
};

const tip = (text: string) => `<button type="button" class="tip" aria-label="${esc(text)}" data-tip="${esc(text)}">i</button>`;

const FONTS = "https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif&display=swap";

/** Knot's paper and ink palette, the same tokens as the web app in light mode. */
const CSS = `:root{--bg:hsl(42 40% 96%);--fg:hsl(210 22% 17%);--muted:hsl(210 10% 43%);--line:hsl(38 18% 84%);--card:hsl(42 33% 98%);--soft:hsl(39 25% 91%);--primary:hsl(189 44% 31%);--primary-fg:hsl(42 40% 96%);--link:hsl(189 44% 31%);--ok:hsl(142 58% 26%);--warn:hsl(33 90% 28%);--bad:hsl(7 61% 42%);--na:hsl(210 10% 40%)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 'DM Sans',system-ui,-apple-system,sans-serif}
a{color:var(--link)}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--primary);outline-offset:3px}
.wrap{max-width:1440px;margin:0 auto;padding:0 20px}@media (min-width:640px){.wrap{padding:0 40px}}@media (min-width:1024px){.wrap{padding:0 64px}}
header{border-bottom:1px solid hsl(210 22% 17% / .1)}header .wrap{display:flex;gap:20px;align-items:center;min-height:72px;flex-wrap:wrap}
.brand{display:inline-flex;align-items:center;gap:10px;margin-right:auto;text-decoration:none;color:var(--fg)}.brand img{mix-blend-mode:multiply;object-fit:contain}.brand-name{font-weight:700;font-size:.95rem;letter-spacing:-.01em}
header nav{display:flex;gap:18px;flex-wrap:wrap}header nav a{font-size:.75rem;font-weight:600;color:var(--muted);text-decoration:none}header nav a:hover{color:var(--fg)}
main{max-width:960px;margin:0 auto;padding:56px 20px 80px}@media (min-width:640px){main{padding:80px 40px 80px}}
.eyebrow{font:500 10px/1 'DM Mono',monospace;text-transform:uppercase;letter-spacing:.22em;color:var(--muted);margin:0}
h1{font-family:'Instrument Serif',Georgia,serif;font-weight:400;letter-spacing:-.045em;font-size:clamp(2.5rem,6vw,4rem);line-height:.98;margin:20px 0 16px}
h2{font-size:1.25rem;font-weight:600;letter-spacing:-.01em;margin:40px 0 8px;padding-top:28px;border-top:1px solid hsl(210 22% 17% / .1)}
p,li{max-width:68ch;font-size:.95rem}.muted{color:var(--muted)}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;padding:10px 10px 10px 0;border-bottom:1px solid hsl(210 22% 17% / .1);vertical-align:top}th{color:var(--muted);font-weight:500;font-size:.78rem}
.scroll{overflow-x:auto}.pill{display:inline-block;padding:2px 10px;border-radius:999px;font-weight:600;font-size:.82rem;border:1px solid currentColor;white-space:nowrap}
.alive{color:var(--ok)}.degraded{color:var(--warn)}.dead{color:var(--bad)}.unverifiable,.none,.expired{color:var(--na)}
.cta{display:inline-flex;align-items:center;justify-content:center;gap:.55rem;min-height:2.75rem;border-radius:.45rem;padding:.65rem 1.1rem;background:var(--primary);color:var(--primary-fg);font:600 .82rem 'DM Sans',sans-serif;text-decoration:none;border:0;cursor:pointer;transition:transform .2s ease,opacity .2s ease}.cta:hover{transform:translateY(-2px)}.cta:disabled{opacity:.45;cursor:not-allowed;transform:none}
.cta.outline{background:transparent;color:var(--fg);border:1px solid var(--line)}
.row-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.card{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:14px 18px;margin:20px 0}
.tabs{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0 20px}.tabs a{padding:6px 14px;border-radius:999px;border:1px solid var(--line);text-decoration:none;font-size:.82rem;font-weight:600;color:var(--fg);background:var(--card)}.tabs a[aria-current="page"]{background:var(--primary);color:var(--primary-fg);border-color:var(--primary)}
.incident-bar{display:flex;flex-direction:column;gap:10px;margin:18px 0 20px}
.chips{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.chip{border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:999px;padding:5px 12px;font:600 .78rem 'DM Sans',sans-serif;cursor:pointer}
.chip[aria-pressed="true"]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.chip.ok{border-color:hsl(142 58% 26% / .35)}.chip.warn{border-color:hsl(33 90% 28% / .35)}.chip.bad{border-color:hsl(7 61% 42% / .35)}
.filter-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.filter-input{max-width:340px;padding:7px 11px;font-size:.85rem}
.hb{display:inline-flex;align-items:flex-end;gap:2px;height:16px;vertical-align:middle}
.hb i{display:block;width:4px;height:8px;border-radius:2px;background:var(--na)}
.hb i.ok{height:14px;background:var(--ok)}.hb i.deg{height:10px;background:var(--warn)}.hb i.bad{height:6px;background:var(--bad)}
.history-card{padding:16px 18px}
.history-top{display:flex;gap:10px 18px;flex-wrap:wrap;justify-content:space-between;align-items:center;font-size:.82rem;margin-bottom:12px}
.legend{display:inline-flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:.74rem;color:var(--muted)}
.lg{display:inline-flex;align-items:center;gap:4px}
.swatch{display:inline-block;width:9px;height:9px;border-radius:2px;background:var(--soft)}
.swatch.ok,.day-bar.ok{background:var(--ok)}.swatch.deg,.day-bar.deg{background:var(--warn)}.swatch.bad,.day-bar.bad{background:var(--bad)}.swatch.na,.day-bar.na{background:var(--na)}.swatch.empty,.day-bar.empty{background:var(--soft);border:1px solid var(--line)}
.day-strip{display:grid;grid-template-columns:repeat(30,minmax(0,1fr));gap:3px;align-items:stretch;height:32px;margin:4px 0 6px}
.day-bar{position:relative;border:0;border-radius:3px;padding:0;margin:0;cursor:pointer;min-width:0;transition:opacity .12s ease}
.day-bar:hover,.day-bar:focus-visible{opacity:.85;z-index:4}
.day-bar:hover::after,.day-bar:focus-visible::after{content:attr(data-tip);position:absolute;left:50%;transform:translateX(-50%);bottom:calc(100% + 7px);z-index:8;white-space:nowrap;background:var(--fg);color:var(--bg);padding:5px 8px;border-radius:5px;font:500 .72rem 'DM Mono',monospace;pointer-events:none}
.day-bar.tip-left:hover::after,.day-bar.tip-left:focus-visible::after{left:0;transform:none}
.day-bar.tip-right:hover::after,.day-bar.tip-right:focus-visible::after{left:auto;right:0;transform:none}
.day-axis{display:flex;justify-content:space-between;font:500 10px/1.2 'DM Mono',monospace;color:var(--muted);margin-bottom:14px}
.spark-head{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font:500 11px/1.3 'DM Mono',monospace;color:var(--muted);padding-top:12px;border-top:1px solid hsl(210 22% 17% / .08);margin-bottom:6px}
.spark-svg{width:100%;height:auto;display:block;overflow:visible}
.history-foot{margin:10px 0 0;font-size:.8rem}
.drift-badge{display:inline-block;font:500 .72rem 'DM Mono',monospace;padding:2px 7px;border-radius:4px;border:1px solid var(--line);background:var(--soft);color:var(--fg)}
.instant-bar{background:var(--soft);border:1px solid var(--line);border-radius:.65rem;padding:12px 14px;margin:12px 0 16px}
.instant-head{font-size:.8rem;font-weight:600;color:var(--muted);margin:0 0 8px}
.instant-out{margin-top:10px;font-size:.86rem}
.tip{border:1px solid var(--line);background:var(--card);color:var(--muted);border-radius:50%;width:18px;height:18px;font-size:11px;line-height:16px;padding:0;margin-left:6px;cursor:help;position:relative;vertical-align:middle}
.tip:hover::after,.tip:focus::after{content:attr(data-tip);position:absolute;left:0;top:24px;z-index:5;width:min(280px,70vw);background:var(--fg);color:var(--bg);padding:8px 10px;border-radius:6px;font-size:.82rem;line-height:1.4;text-align:left;font-weight:400}
pre{background:var(--card);border:1px solid var(--line);border-radius:.5rem;padding:12px;overflow-x:auto;font-size:.82rem}code{font-family:'DM Mono',monospace;font-size:.85em}
form{display:grid;gap:14px;max-width:540px;margin-top:20px}label{display:grid;gap:4px;font-weight:600;font-size:.85rem}
input,select,textarea{font:inherit;font-weight:400;padding:10px 12px;border:1px solid var(--line);border-radius:.45rem;background:var(--card);color:var(--fg);width:100%}textarea{min-height:90px}
.hp{position:absolute;left:-9999px}.tags a{margin-right:14px;font-size:.85rem}
.assistant{margin-top:44px;padding-top:28px;border-top:1px solid hsl(210 22% 17% / .1)}
.assistant-note{font-size:.82rem;color:var(--muted)}
#agent-app{--ns-primary:var(--primary);--ns-bg:var(--card);--ns-surface:var(--soft);--ns-text:var(--fg);--ns-muted:var(--muted);--ns-border:var(--line);border:1px solid var(--line);border-radius:.75rem;background:var(--card);padding:16px;margin-top:14px}
dialog.assistant-review{max-width:520px;width:92vw;border:1px solid var(--line);border-radius:.75rem;background:var(--card);color:var(--fg);padding:20px}
dialog.assistant-review dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:.86rem}dialog.assistant-review dt{font-weight:600;color:var(--muted)}dialog.assistant-review dd{margin:0;word-break:break-word}
footer{border-top:1px solid hsl(210 22% 17% / .1)}footer .wrap{display:flex;flex-direction:column;gap:12px;padding-top:32px;padding-bottom:32px;font-size:11px;color:var(--muted)}@media (min-width:640px){footer .wrap{flex-direction:row;justify-content:space-between;align-items:center}}
footer a{color:var(--muted)}footer nav a{text-decoration:none;margin-right:20px}footer a:hover{color:var(--fg)}footer strong{font-weight:500;color:hsl(210 22% 17% / .7)}`;

const DISPUTE_SCRIPT = `(function(){var f=document.getElementById('dispute');if(!f)return;f.addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(f).entries());d.serverSlug=f.getAttribute('data-slug');var m=document.getElementById('dmsg');fetch('/api/verified/disputes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}).then(function(r){return r.json().then(function(b){return{ok:r.ok,b:b}})}).then(function(x){m.textContent=x.ok?(x.b.status==='already_received'?'We already have this request.':'Received. The next probe run decides.'):(x.b&&x.b.error)||'Something went wrong.';if(x.ok)f.reset()}).catch(function(){m.textContent='Something went wrong. Try again later.'})})})();`;

interface Page {
  path: string;
  title: string;
  description: string;
  body: string;
  jsonLd?: unknown;
  alternate?: string;
  extraScript?: string;
  moduleScripts?: string[];
}

function layout(data: SiteData, p: Page): string {
  const url = `${BASE}/${p.path === "index.html" ? "" : p.path.replace(/\.html$/, "")}`;
  const noindex = data.environment === "staging" ? `<meta name="robots" content="noindex, nofollow">` : "";
  const ld = p.jsonLd ? `<script type="application/ld+json">${JSON.stringify(p.jsonLd).replace(/</g, "\\u003c")}</script>` : "";
  const mods = (p.moduleScripts ?? []).map((src) => `<script type="module" src="${esc(src)}"></script>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title><meta name="description" content="${esc(p.description)}"><link rel="canonical" href="${url}">
${noindex}${p.alternate ? `<link rel="alternate" type="application/json" href="${p.alternate}">` : ""}
<meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${url}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${FONTS}"><meta name="theme-color" content="#f6f5f0">
<style>${CSS}</style>${ld}</head><body>
<header><div class="wrap"><a class="brand" href="/verified/" aria-label="Knot Verified home"><img src="/knot-mark.webp" alt="" width="36" height="23"><span class="brand-name">Knot Verified</span></a><nav aria-label="Knot Verified"><a href="/verified/">MCP servers</a><a href="/verified/agents">Agentic websites</a><a href="/verified/report">Observatory report</a><a href="/verified/submit">Test or submit</a><a href="/verified/methodology">Methodology</a><a href="${REPO_URL}">GitHub</a></nav></div></header>
<main>${p.body}</main>
<footer><div class="wrap"><div>Apache-2.0 public observatory maintained by <a href="https://connectknot.com">Knot</a> &middot; <a href="${REPO_URL}">Open-source repo &amp; PR registry</a> &middot; <a href="/verified/methodology">Methodology ${esc(data.methodologyVersion)}</a></div><nav aria-label="Machine files"><a href="/verified/servers.json">servers.json</a><a href="/verified/agents.json">agents.json</a><a href="/verified/preflight.js">preflight.js</a><a href="/verified/llms.txt">llms.txt</a></nav></div></footer>
<script>${p.extraScript ?? ""}</script>${mods}</body></html>`;
}

function policyOf(s: ServerView): PolicySummary | undefined {
  if (s.policy) return s.policy;
  if (!s.current) return undefined;
  return computePolicySummary(
    [
      {
        startedAt: s.current.checkedAt,
        runKind: "full",
        controlOk: s.current.reason !== "control_failed",
        signals: { authRequired: s.current.reason === "auth_required" },
        checks: s.current.checks,
        facts: s.current.facts as Record<string, unknown>,
      },
    ],
    s.surface ?? "mcp",
  );
}

const pill = (v: string | undefined, fresh?: string) => {
  const label = !v ? "not yet checked" : fresh === "expired" ? "expired" : v;
  const cls = !v ? "none" : fresh === "expired" ? "expired" : v;
  return `<span class="pill ${cls}">${esc(label)}${fresh === "stale" ? ", stale" : ""}</span>`;
};

function counts(servers: ServerView[], now: number) {
  const c = { alive: 0, degraded: 0, dead: 0, unverifiable: 0, none: 0 };
  for (const s of servers) {
    if (!s.current || freshness(s.current.checkedAt, now) === "expired") c.none++;
    else c[s.current.verdict]++;
  }
  return c;
}

const detailPath = (s: ServerView) => (s.surface === "agentic_web" ? `/verified/agents/${esc(s.slug)}` : `/verified/servers/${esc(s.slug)}`);

const corsLabel = (s: ServerView) => {
  const cors = s.current?.facts.browserCors;
  if (!cors) return "n/a";
  return cors.preflightAllowed ? "yes" : "no";
};

const heartbeatCell = (s: ServerView) => {
  const recent = (s.history ?? []).slice(0, 12).reverse();
  if (!recent.length) return `<span class="muted">none</span>`;
  const ticks = recent
    .map((h) => {
      const cls = !h.l0Ok ? "bad" : h.verdict === "degraded" ? "deg" : h.verdict === "unverifiable" ? "" : "ok";
      const label = `${day(h.startedAt)}: ${h.l0Ok ? (h.verdict ?? "up") : "down"}`;
      return `<i class="${cls}" title="${esc(label)}"></i>`;
    })
    .join("");
  const latest = recent[recent.length - 1];
  const summary = `${recent.length} runs, latest ${latest.l0Ok ? (latest.verdict ?? "up") : "down"}`;
  return `<span class="hb" role="img" aria-label="${esc(summary)}">${ticks}</span> <span class="muted">n=${s.history.length}</span>`;
};

const row = (s: ServerView, now: number) => {
  const f = s.current ? freshness(s.current.checkedAt, now) : undefined;
  const p = policyOf(s);
  const corsOk = Boolean(s.current?.facts.browserCors?.preflightAllowed);
  const issues = (p?.activeIssues ?? []).map((i) => i.code);
  const drifted = (p?.drift.length ?? 0) + s.l3.versionDrift.length > 0;
  const peerMode = s.current?.facts.agenticWeb?.peerPolicyMode ?? "";
  return `<tr data-surface="${esc(s.surface ?? "mcp")}" data-verdict="${esc(s.current?.verdict ?? "none")}" data-cors="${corsOk ? "yes" : "no"}" data-issues="${esc(issues.join(" "))}" data-drifted="${drifted ? "yes" : "no"}" data-peer-mode="${esc(peerMode)}"><td><a href="${detailPath(s)}">${esc(s.name)}</a><div class="muted">${esc(s.author)}</div></td><td>${esc(s.category)}</td><td>${pill(s.current?.verdict, f)}</td><td>${heartbeatCell(s)}</td><td>${pct(s.l3.uptime["30d"])}</td><td>${ms(s.l3.latency.initialize.p95)}</td><td>${esc(corsLabel(s))}</td></tr>`;
};

const table = (servers: ServerView[], now: number) =>
  `<div class="scroll"><table data-filterable="1"><thead><tr><th>Target</th><th>Category</th><th>Verdict</th><th>Runs${tip("Up to 12 recent probe runs from oldest to newest.")}</th><th>Uptime 30d</th><th>p95 start${tip("p95 of initialize or manifest load over the last 30 days.")}</th><th>CORS${tip("Whether foreign browser origins are allowed via Access-Control-Allow-Origin.")}</th></tr></thead><tbody>${servers.map((s) => row(s, now)).join("")}</tbody></table></div>`;

function incidentBar(items: ServerView[], surface: "mcp" | "agentic_web", now: number): string {
  const c = counts(items, now);
  const aliveCors = items.filter((s) => s.current?.verdict === "alive" && s.current.facts.browserCors?.preflightAllowed).length;
  const corsBlocked = items.filter((s) => s.current && s.current.facts.browserCors?.preflightAllowed === false).length;
  const badInput = items.filter((s) => (policyOf(s)?.activeIssues ?? []).some((i) => i.code === "bad_input_accepted")).length;
  const openPeer = items.filter((s) => s.current?.facts.agenticWeb?.peerPolicyMode === "open").length;
  const drifted = items.filter((s) => (policyOf(s)?.drift.length ?? 0) + s.l3.versionDrift.length > 0).length;
  const chips: string[] = [
    `<button type="button" class="chip" data-kv-chip="all" aria-pressed="true">All (${items.length})</button>`,
    `<button type="button" class="chip ok" data-kv-chip="cors-ready" aria-pressed="false">Alive &amp; CORS ready (${aliveCors})</button>`,
    `<button type="button" class="chip warn" data-kv-chip="cors-blocked" aria-pressed="false">Blocks browser CORS (${corsBlocked})</button>`,
  ];
  if (surface === "mcp") {
    chips.push(
      `<button type="button" class="chip warn" data-kv-chip="bad-input" aria-pressed="false">Fails bad-input fuzz (${badInput})</button>`,
      `<button type="button" class="chip" data-kv-chip="unverifiable" aria-pressed="false">Auth gated (${c.unverifiable})</button>`,
    );
  } else {
    chips.push(
      `<button type="button" class="chip warn" data-kv-chip="degraded" aria-pressed="false">Contract or bridge degraded (${c.degraded})</button>`,
      `<button type="button" class="chip bad" data-kv-chip="dead" aria-pressed="false">HTTP 402 or dead (${c.dead})</button>`,
      `<button type="button" class="chip" data-kv-chip="open-policy" aria-pressed="false">Open peer policy (${openPeer})</button>`,
    );
  }
  if (drifted > 0) {
    chips.push(`<button type="button" class="chip" data-kv-chip="drifted" aria-pressed="false">Policy or contract drift (${drifted})</button>`);
  }
  return `<div class="incident-bar"><div class="chips" role="group" aria-label="Filter by status and policy">${chips.join("")}</div><div class="filter-row"><input type="search" id="kv-filter-input" class="filter-input" placeholder="Filter by name, author or category" aria-label="Filter targets"><span id="kv-filter-count" class="muted" role="status">${items.length} of ${items.length} shown</span></div></div>`;
}

const assistantSection = (surface: "mcp" | "agentic_web") => `<section id="assistant" class="assistant" aria-labelledby="assistant-heading">
  <h2 id="assistant-heading">Ask Knot Verified</h2>
  <p>Query measured MCP servers and Open Agentic Websites, inspect browser CORS or policy drift, and run live checks with zero API key required.</p>
  <div id="kv-instant-bar" class="instant-bar" data-surface="${surface}">
    <p class="instant-head">Zero-key live observatory queries (direct browser checks and MCP read tools)</p>
    <div class="row-actions">
      <button type="button" class="chip" data-kv-instant="cors-ready">Alive and CORS ready</button>
      <button type="button" class="chip" data-kv-instant="blockers">CORS and policy blockers</button>
      <button type="button" class="chip" data-kv-instant="compare">Compare context7 vs exa</button>
      <button type="button" class="chip" data-kv-instant="drift">Policy and contract drift</button>
    </div>
    <div id="kv-instant-out" class="instant-out" role="status" aria-live="polite"></div>
  </div>
  <p class="assistant-note">Multi-agent Neuro SAN assistant below uses your chosen LLM router and key (Mozilla Otari, OpenRouter, or BYOK in Settings). Confirm before opening any pull request draft.</p>
  <p id="assistant-status" role="status">Connecting browser runtime...</p>
  <div id="agent-app">
    <div data-ns-slot="header"></div>
    <div data-ns-slot="chat"></div>
    <div data-ns-slot="agents"></div>
    <div data-ns-slot="settings"></div>
  </div>
</section>`;

function indexPage(data: SiteData, now: number): Page {
  const mcpServers = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp").sort((a, b) => a.name.localeCompare(b.name));
  const agentSites = data.servers.filter((s) => s.surface === "agentic_web");
  const c = counts(mcpServers, now);
  const cats = [...new Set(mcpServers.map((s) => s.category))].sort();
  return {
    path: "index.html",
    title: "Knot Verified | Agentic uptime and wire-policy observatory",
    description: "Measured uptime, browser CORS readiness, bad-input schema guards and 30-day policy drift across MCP servers and Open Agentic Websites.",
    alternate: "/verified/servers.json",
    moduleScripts: ["/verified/verified-page.js", "/verified/site.js"],
    body: `<p class="eyebrow">Open Web Observatory</p><h1>MCP servers, measured.</h1>
<nav class="tabs" aria-label="Surface views"><a href="/verified/" aria-current="page">MCP servers (${mcpServers.length})</a><a href="/verified/agents">Open Agentic Websites (${agentSites.length})</a><a href="/verified/submit">Submit via PR</a></nav>
<p>${mcpServers.length} MCP servers checked. ${c.alive} alive, ${c.degraded} degraded, ${c.dead} dead, ${c.unverifiable} unverifiable, ${c.none} not yet checked.${tip("Verdicts come from measured checks only. No score, no reviews, no popularity.")}</p>
<p><a href="/verified/methodology">How it is measured</a> &middot; <a href="/verified/servers.json">servers.json</a> &middot; <a href="/verified/servers.csv">servers.csv</a> &middot; <a href="/verified/agent-manifest.json">agent-manifest.json</a></p>
${incidentBar(mcpServers, "mcp", now)}
<p class="tags">${cats.map((cat) => `<a href="/verified/categories/${slug(cat)}">${esc(cat)}</a>`).join("")}</p>
${table(mcpServers, now)}
<div class="card"><p>Your MCP server or agentic site is not listed?</p><div class="row-actions"><a class="cta" href="/verified/submit">Test live and open PR</a><a class="cta outline" href="/verified/request">Request coverage</a></div></div>
${assistantSection("mcp")}`,
  };
}

function agentsPage(data: SiteData, now: number): Page {
  const mcpCount = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp").length;
  const agentSites = data.servers.filter((s) => s.surface === "agentic_web").sort((a, b) => a.name.localeCompare(b.name));
  const c = counts(agentSites, now);
  return {
    path: "agents.html",
    title: "Open Agentic Websites | Knot Verified",
    description: "Measured conformance, browser CORS readiness, action bridge availability and 30-day policy drift across public Open Agentic Websites.",
    alternate: "/verified/agents.json",
    moduleScripts: ["/verified/verified-page.js", "/verified/site.js"],
    body: `<p class="eyebrow">Open Web Observatory</p><h1>Open Agentic Websites, measured.</h1>
<nav class="tabs" aria-label="Surface views"><a href="/verified/">MCP servers (${mcpCount})</a><a href="/verified/agents" aria-current="page">Open Agentic Websites (${agentSites.length})</a><a href="/verified/submit">Submit via PR</a></nav>
<p>${agentSites.length} Open Agentic Websites checked. ${c.alive} alive, ${c.degraded} degraded, ${c.dead} dead, ${c.unverifiable} unverifiable, ${c.none} not yet checked.${tip("Evaluated deterministically across W0 public artifact CORS, W1 network resolution and W2 bridge or MCP reachability.")}</p>
<p><a href="/verified/methodology">How it is measured</a> &middot; <a href="/verified/agents.json">agents.json</a> &middot; <a href="/verified/agents.csv">agents.csv</a> &middot; <a href="/verified/preflight.js">preflight.js</a> &middot; <a href="#assistant">Ask Knot Verified</a></p>
${incidentBar(agentSites, "agentic_web", now)}
${table(agentSites, now)}
<div class="card"><p>Add your Open Agentic Website via self-serve pull request.</p><a class="cta" href="/verified/submit?surface=agentic_web">Test site and open PR</a></div>
${assistantSection("agentic_web")}`,
  };
}

function categoryPage(data: SiteData, category: string, now: number): Page {
  const targets = data.servers.filter((s) => s.category === category).sort((a, b) => a.name.localeCompare(b.name));
  return {
    path: `categories/${slug(category)}.html`,
    title: `${category} | Knot Verified`,
    description: `Measured checks for ${targets.length} ${category.toLowerCase()} targets.`,
    body: `<p class="eyebrow">Category</p><h1>${esc(category)}</h1><p>${targets.length} targets, listed alphabetically.</p>${table(targets, now)}`,
  };
}

function checkRows(checks: CheckResult[]) {
  return checks.map((c) => {
    const label = c.status === "untested" ? "behavior untested" : c.status;
    const detail = c.status === "pass" ? "" : [c.tool ? `${c.tool}: ` : "", c.detail ?? ""].join("");
    return `<tr><td><code>${esc(c.id)}</code>${c.tool && c.status !== "untested" ? ` <span class="muted">${esc(c.tool)}</span>` : ""}</td><td>${esc(label)}</td><td>${esc(detail)}</td></tr>`;
  }).join("");
}

function targetPage(data: SiteData, s: ServerView, now: number): Page {
  const isAgent = s.surface === "agentic_web";
  const folder = isAgent ? "agents" : "servers";
  const c = s.current;
  const f = c ? freshness(c.checkedAt, now) : undefined;
  const pageUrl = `${BASE}/${folder}/${s.slug}`;
  const badgeUrl = `${BASE}/badge/${s.slug}.svg`;
  const embed = `<a href="${pageUrl}"><img src="${badgeUrl}" alt="Knot Verified: ${s.name}"></a>`;
  const hide = f === "expired";
  const facts = c?.facts ?? {};
  const targetTestUrl = s.endpointUrl ?? s.manifestUrl ?? s.sourceUrl;
  const p = policyOf(s);

  const verdictBlock = !c
    ? `<p>${pill(undefined)} <span class="muted">Not yet checked.</span></p>`
    : `<p>${pill(hide ? undefined : c.verdict, f)} <span class="muted">checked <time datetime="${esc(c.checkedAt)}">${esc(c.checkedAt.replace("T", " ").slice(0, 16))} UTC</time>${c.serverVersion ? `, version ${esc(c.serverVersion)}` : ""}</span>${f === "stale" ? tip("Older than 48 hours. A new check is due.") : ""}${hide ? tip("Older than 7 days. The last result is kept as history and no verdict is shown.") : ""}</p>
<p>${esc(hide ? "The last check is more than 7 days old." : REASONS[c.reason] ?? "")}</p>
${c.untestedTools ? `<p>${c.untestedTools} tools had no safe call, so their behavior is untested.${tip("Only tools marked read-only are called. Tools that could change data are never called.")}</p>` : ""}`;

  const checksSection = c && c.checks.length
    ? `<h2>Checks</h2><div class="scroll"><table><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>${checkRows(c.checks)}</tbody></table></div>`
    : `<h2>Checks</h2><p class="muted">${c ? "No checks ran past liveness." : "No checks yet."}</p>`;

  const numbers = `<h2>Numbers${tip("Measured over the last 30 days. Not part of the verdict in methodology v1.")}</h2>
<table><tbody><tr><th>Uptime</th><td>24h ${pct(s.l3.uptime["24h"])} (${s.l3.sampleSize["24h"]}) &middot; 7d ${pct(s.l3.uptime["7d"])} (${s.l3.sampleSize["7d"]}) &middot; 30d ${pct(s.l3.uptime["30d"])} (${s.l3.sampleSize["30d"]})</td></tr>
<tr><th>Start latency</th><td>p50 ${ms(s.l3.latency.initialize.p50)} &middot; p95 ${ms(s.l3.latency.initialize.p95)}</td></tr>
<tr><th>Call latency</th><td>p50 ${ms(s.l3.latency.calls.p50)} &middot; p95 ${ms(s.l3.latency.calls.p95)}</td></tr>
<tr><th>Flakiness</th><td>${s.l3.flakiness === null ? "n/a" : pct(s.l3.flakiness)}</td></tr>
<tr><th>Version drift</th><td>${s.l3.versionDrift.length ? s.l3.versionDrift.map((d) => `${esc(d.version)} changed ${esc(day(d.lastChangedAt))}`).join(", ") : "none seen"}</td></tr></tbody></table>`;

  const ann = (facts.toolAnnotations ?? { readOnly: 0, destructive: 0, unmarked: 0 }) as { readOnly: number; destructive: number; unmarked: number };
  const totalTools = ann.readOnly + ann.destructive + ann.unmarked;
  const cors = facts.browserCors;
  const aw = facts.agenticWeb;
  const trimmedName = s.name.trim();
  const label = isAgent
    ? /\bagent(ic)?\s*website$/i.test(trimmedName)
      ? trimmedName
      : `${trimmedName} Open Agentic Website`
    : /\bmcp(\s+server)?$/i.test(trimmedName)
      ? trimmedName
      : `${trimmedName} MCP server`;

  const specFacts: string[] = [];
  if (c && !hide) {
    if (s.l3.uptime["30d"] !== null && s.l3.uptime["30d"] !== undefined) specFacts.push(`${pct(s.l3.uptime["30d"])} 30d uptime`);
    if (s.l3.latency.initialize.p95 !== null && s.l3.latency.initialize.p95 !== undefined) specFacts.push(`p95 start ${ms(s.l3.latency.initialize.p95)}`);
  }
  if (c) {
    if (facts.transport) specFacts.push(facts.transport);
    if (facts.authModel) specFacts.push(`auth: ${facts.authModel}`);
    if (!isAgent && totalTools > 0) specFacts.push(`${ann.readOnly} read-only, ${ann.destructive} destructive tools`);
    if (isAgent && (aw?.actionCount ?? 0) > 0) specFacts.push(`${aw?.actionCount} site actions`);
    if (cors?.preflightAllowed) specFacts.push("browser CORS allowed");
  }
  const leadSummary = specFacts.length > 0 ? `<p class="muted">${esc(specFacts.join(" · "))}</p>\n` : "";

  let pageDescription = `${label}: not yet checked on Knot Verified. Raw check results and probe history.`;
  if (c && hide) {
    const expiredParts: string[] = [];
    if (facts.transport) expiredParts.push(facts.transport);
    if (facts.authModel) expiredParts.push(`auth: ${facts.authModel}`);
    if (!isAgent && totalTools > 0) expiredParts.push(`${ann.readOnly} read-only, ${ann.destructive} destructive tools`);
    if (isAgent && (aw?.actionCount ?? 0) > 0) expiredParts.push(`${aw?.actionCount} site actions`);
    const summaryTail = expiredParts.length ? `${expiredParts.join(", ")} (` : "(";
    pageDescription = `${label} on Knot Verified: ${summaryTail}last probed ${day(c.checkedAt)}; re-check due).`;
  } else if (c && !hide) {
    if (c.verdict === "unverifiable") {
      const unverifiableTail = [facts.transport ? `Transport: ${facts.transport}` : "", facts.authModel ? `auth: ${facts.authModel}` : ""].filter(Boolean).join(", ");
      pageDescription = `${label} (${day(c.checkedAt)}): unverifiable (${c.reason}).${unverifiableTail ? ` ${unverifiableTail}.` : ""}`;
    } else {
      const prefix = `${label} (${day(c.checkedAt)}): ${c.verdict}.`;
      const descParts: string[] = [];
      if (s.l3.uptime["30d"] !== null && s.l3.uptime["30d"] !== undefined) descParts.push(`30d uptime ${pct(s.l3.uptime["30d"])}`);
      if (s.l3.latency.initialize.p95 !== null && s.l3.latency.initialize.p95 !== undefined) descParts.push(`p95 start ${ms(s.l3.latency.initialize.p95)}`);
      if (facts.transport) descParts.push(facts.transport);
      if (facts.authModel) descParts.push(`auth: ${facts.authModel}`);
      if (!isAgent && totalTools > 0) descParts.push(`${ann.readOnly} read-only, ${ann.destructive} destructive tools`);
      if (isAgent && (aw?.actionCount ?? 0) > 0) descParts.push(`${aw?.actionCount} site actions`);
      let candidate = descParts.length ? `${prefix} ${descParts.join(", ")}.` : `${prefix} Measured uptime, latency and checks.`;
      if (candidate.length > 165 && descParts.length > 3) {
        candidate = `${prefix} ${descParts.slice(0, 4).join(", ")}.`;
      }
      pageDescription = candidate;
    }
  }

  const security = c
    ? `<h2>Security facts${tip("Facts only. They are not part of the verdict and a target is not marked down for needing access.")}</h2>
<table><tbody><tr><th>Transport</th><td>${esc(facts.transport ?? "n/a")}</td></tr><tr><th>Auth</th><td>${esc(facts.authModel ?? "n/a")}</td></tr>
<tr><th>Browser CORS</th><td>${cors ? (cors.preflightAllowed ? `allowed (${esc(cors.allowOrigin ?? "*")}${cors.exposesSessionId ? ", exposes Mcp-Session-Id" : ""})` : "not enabled") : "n/a"}</td></tr>
<tr><th>TLS</th><td>${facts.tls ? `${esc(facts.tls.protocol)}${facts.tls.daysToExpiry !== undefined ? `, certificate valid ${facts.tls.daysToExpiry} more days` : ""}` : "n/a"}</td></tr>
${isAgent
  ? `<tr><th>Peer policy</th><td>${esc(aw?.peerPolicyMode ?? "n/a")} (${aw?.allowedPeersCount ?? 0} allowed peers)</td></tr>
<tr><th>Site actions</th><td>${aw?.actionCount ?? 0} actions, bridge ${aw?.bridgeDeclared ? "declared" : "none"}</td></tr>`
  : `<tr><th>Capabilities</th><td>${esc((facts.capabilities ?? []).join(", ") || "n/a")}</td></tr>
<tr><th>Tools</th><td>${ann.readOnly} read-only, ${ann.destructive} destructive, ${ann.unmarked} unmarked</td></tr>`}
<tr><th>Credentials in URL</th><td>${facts.credentialsInUrl ? "yes" : "no"}</td></tr></tbody></table>`
    : "";

  const enrich = s.enrichment;
  const alongside = `<section><h2>Alongside${tip("Shown for context. Not part of the verdict and never used to rank.")}</h2>
<p class="muted">Not part of the verdict.</p><table><tbody>${enrich.stars !== undefined ? `<tr><th>GitHub stars</th><td>${num(enrich.stars)}</td></tr>` : ""}${enrich.downloads ? `<tr><th>Downloads, 30 days</th><td>${num(enrich.downloads.lastMonth)} (${esc(enrich.downloads.source)})</td></tr>` : ""}${!enrich.stars && !enrich.downloads ? `<tr><td class="muted">None recorded.</td></tr>` : ""}</tbody></table></section>`;

  const links = [
    `<a href="${esc(s.sourceUrl)}">Source listing</a>`,
    s.repoUrl ? `<a href="${esc(s.repoUrl)}">Repository</a>` : "",
    `<a href="/verified/${folder}/${esc(s.slug)}.json">JSON</a>`,
    `<a href="/verified/${folder}/${esc(s.slug)}.runs.json">Raw results, last 30 days</a>`,
    `<a href="/verified/agentfacts/${esc(s.slug)}.json">AgentFacts</a>`,
    `<a href="/verified/submit?surface=${esc(s.surface ?? "mcp")}&amp;url=${encodeURIComponent(targetTestUrl)}">Re-test in workbench</a>`,
  ].filter(Boolean).join(" &middot; ");

  const remoteTargetUrl = s.kind === "remote" ? (s.endpointUrl ?? s.manifestUrl) : undefined;
  const vantageBar = `<div class="row-actions">${
    remoteTargetUrl
      ? `<button type="button" class="cta" id="kv-vantage-btn" data-url="${esc(remoteTargetUrl)}" data-surface="${esc(s.surface ?? "mcp")}" data-server-verdict="${esc(c?.verdict ?? "unchecked")}" data-server-cors="${esc(cors?.preflightAllowed ? "yes" : "no")}" data-policy-hash="${esc(p?.hash ?? "")}" data-slug="${esc(s.slug)}">Check live from my browser</button>`
      : `<a class="cta" href="/verified/submit?surface=mcp">Run browser check on a URL</a>`
  }<a class="cta outline" href="/verified/agentfacts/${esc(s.slug)}.json">AgentFacts JSON</a><a class="cta outline" href="/verified/${folder}/${esc(s.slug)}.runs.json">30d raw runs</a></div><div id="kv-vantage-result" class="card" hidden></div>`;

  const policySection = p
    ? `<h2>Wire and policy posture${tip("Deterministic runtime posture extracted from live wire checks. Not a subjective score.")}</h2>
<table><tbody>
<tr><th>Policy hash</th><td><code class="drift-badge">${esc(p.hash)}</code></td></tr>
<tr><th>Contract hash</th><td><code>${esc(p.posture.toolsHash ?? "n/a")}</code></td></tr>
<tr><th>Browser CORS</th><td>${p.posture.corsPreflightAllowed === true ? `allowed (${esc(p.posture.corsAllowOrigin ?? "*")}${p.posture.exposesSessionId ? ", exposes Mcp-Session-Id" : ""})` : p.posture.corsPreflightAllowed === false ? "blocked for foreign browser origins" : "n/a"}</td></tr>
<tr><th>HTTP status</th><td>${p.posture.httpStatus ?? "n/a"}</td></tr>
${isAgent
  ? `<tr><th>Peer policy</th><td>${esc(p.posture.peerPolicyMode ?? "n/a")} (${p.posture.allowedPeersCount ?? 0} allowed peers${p.posture.allowedPeers?.length ? `: ${esc(p.posture.allowedPeers.join(", "))}` : ""})</td></tr>
<tr><th>Bridge framing</th><td>${p.posture.bridgeFrameable === true ? "frameable cross-origin" : p.posture.bridgeFrameable === false ? "blocked by framing headers" : "n/a"}</td></tr>
<tr><th>sly_data boundary</th><td>${p.posture.slyDataDeclared === true ? "declared" : p.posture.slyDataDeclared === false ? "not declared" : "n/a"}</td></tr>`
  : `<tr><th>Bad-input guard</th><td>${p.posture.badInputRejected === true ? "rejects invalid schema inputs" : p.posture.badInputRejected === false ? "accepts invalid schema inputs" : "n/a"}</td></tr>`}
</tbody></table>
${p.activeIssues.length ? `<div class="card"><strong>Active wire or policy observations</strong><ul>${p.activeIssues.map((i) => `<li><strong>${esc(i.label)}:</strong> ${esc(i.detail)}</li>`).join("")}</ul></div>` : ""}`
    : "";

  const driftSection = `<h2>Policy and contract drift (30 days)</h2>${
    (p && p.drift.length) || s.l3.versionDrift.length
      ? `${p && p.drift.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Policy field</th><th>Transition</th><th>Summary</th></tr></thead><tbody>${p.drift.map((d) => `<tr><td><time datetime="${esc(d.at)}">${esc(day(d.at))}</time></td><td><code>${esc(d.field)}</code></td><td>${esc(d.before)} to ${esc(d.after)}</td><td>${esc(d.summary)}</td></tr>`).join("")}</tbody></table></div>` : ""}${s.l3.versionDrift.length ? `<p class="muted">Version contract drift: ${s.l3.versionDrift.map((d) => `${esc(d.version)} changed ${esc(day(d.lastChangedAt))}`).join(", ")}</p>` : ""}`
      : `<p class="muted">${c ? `No wire, policy or contract drift observed across ${p?.runCount ?? Math.max(1, s.l3.sampleSize["30d"])} full runs in the last 30 days.` : "No checks yet."}</p>`
  }`;

  const historySection = buildHistoryChartSection(s, data.rawRuns?.[s.slug], now);

  const pageTitle = !c
    ? `${label}: not yet checked | Knot Verified`
    : hide
      ? `${label}: protocol & tool checks | Knot Verified`
      : `${label}: ${c.verdict} | Knot Verified`;

  return {
    path: `${folder}/${s.slug}.html`,
    title: pageTitle,
    description: pageDescription,
    alternate: `/verified/${folder}/${s.slug}.json`,
    extraScript: c && c.checks.length ? DISPUTE_SCRIPT : undefined,
    moduleScripts: ["/verified/verified-page.js"],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: s.name,
      applicationCategory: "DeveloperApplication",
      url: pageUrl,
      author: { "@type": "Organization", name: s.author },
      additionalProperty: c
        ? [
            { "@type": "PropertyValue", name: "Knot Verified verdict", value: hide ? "expired" : c.verdict },
            { "@type": "PropertyValue", name: "Checked at", value: c.checkedAt },
            { "@type": "PropertyValue", name: "Methodology version", value: c.methodologyVersion },
          ]
        : [],
    },
    body: `<p class="eyebrow"><a href="/verified/${isAgent ? "agents" : ""}" style="color:inherit;text-decoration:none">${isAgent ? "Agentic websites" : "Knot Verified"}</a> / <a href="/verified/categories/${slug(s.category)}" style="color:inherit;text-decoration:none">${esc(s.category)}</a></p>
<h1>${esc(s.name)}</h1><p class="muted">${esc(s.author)} &middot; ${esc(s.kind)}</p>
${verdictBlock}
${leadSummary}${vantageBar}
${historySection}${checksSection}${policySection}${driftSection}${numbers}${security}${alongside}
<h2>Badge</h2><p><img src="/verified/badge/${esc(s.slug)}.svg" alt="Knot Verified badge for ${esc(s.name)}"></p><pre><code>${esc(embed)}</code></pre>
<p>${links}</p>${disputeForm(s)}`,
  };
}

function disputeForm(s: ServerView): string {
  const c = s.current;
  if (!c || !c.checks.length) return "";
  const ids = [...new Set(c.checks.map((k) => k.id))];
  const first = c.checks.find((k) => k.status === "fail")?.id ?? ids[0];
  return `<h2>Request a re-run${tip("A re-run is the only way a result changes. This request never edits a result. A person reads it and the next probe run decides.")}</h2>
<p>Think a check is wrong? Tell us which one. We run the probe again and publish whatever it finds.</p>
<form id="dispute" data-slug="${esc(s.slug)}"><label>Your email<input name="contactEmail" type="email" required maxlength="200" autocomplete="email"></label>
<label>Check<select name="checkId">${ids.map((id) => `<option value="${esc(id)}"${id === first ? " selected" : ""}>${esc(id)}</option>`).join("")}</select></label>
<label>What is wrong, in a sentence or two<textarea name="reason" required maxlength="500"></textarea></label>
<div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="cta" type="submit">Request a re-run</button><p id="dmsg" role="status"></p></form><noscript><p>This form needs JavaScript.</p></noscript>
<p><a href="/verified/submit">Submit another target via PR</a> &middot; <a href="/verified/request?server=${encodeURIComponent(s.slug)}">Request coverage</a></p>`;
}

function methodologyPage(data: SiteData, md: string, versioned: boolean): Page {
  const v = data.methodologyVersion;
  return {
    path: versioned ? `methodology/${v}.html` : "methodology.html",
    title: `Methodology ${v} | Knot Verified`,
    description: "How Knot Verified checks MCP servers and Open Agentic Websites: checks, verdicts, freshness, records and disputes.",
    alternate: "/verified/methodology.md",
    body: `<p class="muted">Version ${esc(v)}. <a href="/verified/methodology.md">Markdown</a> &middot; <a href="/verified/schema/checks.json">Check IDs</a></p>${markdownToHtml(publicMethodology(md))}`,
  };
}

function targetLinks(items: ServerView[]): string {
  if (!items.length) return "none";
  const shown = items.slice(0, 5).map((s) => `<a href="${detailPath(s)}">${esc(s.slug)}</a>`);
  if (items.length > 5) shown.push(`<span class="muted">+${items.length - 5} more</span>`);
  return shown.join(", ");
}

function reportPage(data: SiteData, now: number): Page {
  const mcp = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp");
  const agents = data.servers.filter((s) => s.surface === "agentic_web");
  const cMcp = counts(mcp, now);
  const cAg = counts(agents, now);
  const corsReady = data.servers.filter((s) => s.current?.facts.browserCors?.preflightAllowed);
  const corsBlocked = data.servers.filter((s) => s.current && s.current.facts.browserCors?.preflightAllowed === false);
  const badInputFail = data.servers.filter((s) => (policyOf(s)?.activeIssues ?? []).some((i) => i.code === "bad_input_accepted"));
  const http402 = data.servers.filter((s) => (policyOf(s)?.activeIssues ?? []).some((i) => i.code === "http_402_gate"));
  const w1OrBridgeFail = data.servers.filter((s) => (policyOf(s)?.activeIssues ?? []).some((i) => i.code === "w1_contract_failed" || i.code === "bridge_framing_blocked"));
  const openPeers = data.servers.filter((s) => (policyOf(s)?.activeIssues ?? []).some((i) => i.code === "open_peer_policy"));
  const drifted = data.servers.filter((s) => (policyOf(s)?.drift.length ?? 0) > 0 || s.l3.versionDrift.length > 0);
  return {
    path: "report.html",
    title: "Agentic uptime and policy observatory report | Knot Verified",
    description: "Measured uptime, browser CORS posture, bad-input fuzzing, HTTP 402 gates and policy drift across MCP servers and Open Agentic Websites.",
    body: `<p class="eyebrow">Observatory</p><h1>Agentic uptime and policy observatory report</h1>
<p>HTTP 200 alone does not prove an AI site or MCP server works for agents. Measured snapshot across ${data.servers.length} open registry targets generated ${esc(day(data.generatedAt))}.</p>
<div class="scroll"><table><thead><tr><th>Surface</th><th>Total</th><th>Alive</th><th>Degraded</th><th>Dead</th><th>Unverifiable</th><th>Unchecked</th></tr></thead>
<tbody>
<tr><td><a href="/verified/">MCP servers</a></td><td>${mcp.length}</td><td>${cMcp.alive}</td><td>${cMcp.degraded}</td><td>${cMcp.dead}</td><td>${cMcp.unverifiable}</td><td>${cMcp.none}</td></tr>
<tr><td><a href="/verified/agents">Open Agentic Websites</a></td><td>${agents.length}</td><td>${cAg.alive}</td><td>${cAg.degraded}</td><td>${cAg.dead}</td><td>${cAg.unverifiable}</td><td>${cAg.none}</td></tr>
</tbody></table></div>
<h2>Wire and policy posture breakdown</h2>
<div class="scroll"><table><thead><tr><th>Signal</th><th>Count</th><th>Observed targets</th></tr></thead>
<tbody>
<tr><td>Browser CORS preflight allowed</td><td>${corsReady.length} of ${data.servers.length}</td><td class="muted">Reachable from foreign browser origins</td></tr>
<tr><td>Browser CORS blocked</td><td>${corsBlocked.length}</td><td>${targetLinks(corsBlocked)}</td></tr>
<tr><td>Failed bad-input schema fuzzing (<code>L2.bad_input</code>)</td><td>${badInputFail.length}</td><td>${targetLinks(badInputFail)}</td></tr>
<tr><td>Open Agentic Web contract or bridge blocked (<code>W1/W2</code>)</td><td>${w1OrBridgeFail.length}</td><td>${targetLinks(w1OrBridgeFail)}</td></tr>
<tr><td>HTTP 402 quota or payment wall</td><td>${http402.length}</td><td>${targetLinks(http402)}</td></tr>
<tr><td>Open peer delegation policy</td><td>${openPeers.length}</td><td>${targetLinks(openPeers)}</td></tr>
<tr><td>30-day policy or contract drift</td><td>${drifted.length}</td><td>${targetLinks(drifted)}</td></tr>
</tbody></table></div>
<p><a href="/verified/servers.json">servers.json</a> &middot; <a href="/verified/agents.json">agents.json</a> &middot; <a href="/verified/preflight.js">preflight.js</a> &middot; <a href="${REPO_URL}">Open-source repository</a></p>`,
  };
}

function submitPage(data: SiteData): Page {
  const cats = [
    "Developer tools",
    "Docs and knowledge",
    "Trust and security",
    "Directories and search",
    "Data and databases",
    "Observability and infra",
    "Productivity",
    "Civic and safety",
    "Commerce and travel",
    "Finance and operations",
    "Knowledge and research",
    "Search and web",
    "Browser automation",
    "Design and media",
    "Payments",
  ];
  return {
    path: "submit.html",
    title: "Submit or test live | Knot Verified",
    description: "Run a zero-key live browser probe against any MCP server or Open Agentic Website and open a self-serve pull request.",
    moduleScripts: ["/verified/verified-page.js"],
    body: `<p class="eyebrow">Self-Serve Registry</p><h1>Test live and open a pull request</h1>
<p>Every permanent listing enters through a public pull request tested by automated CI. Run a live check right here in your browser first, with no API key required.</p>
<form id="kv-submit-form">
  <label>Surface<select name="surface"><option value="mcp">MCP server (streamable HTTP)</option><option value="agentic_web">Open Agentic Website (agent-manifest.json)</option></select></label>
  <label>Endpoint or site URL<input name="url" type="url" required placeholder="https://example.com/mcp"></label>
  <label>Display name, optional<input name="name" maxlength="160" placeholder="Auto-detected from endpoint"></label>
  <label>Author or organization, optional<input name="author" maxlength="160" placeholder="Auto-detected from host"></label>
  <label>Category<select name="category">${cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></label>
  <div class="row-actions"><button class="cta" type="submit">Run live browser check</button></div>
</form>
<p id="kv-probe-status" role="status" class="muted"></p>
<div id="kv-probe-checks"></div>
<h2>Registry file preview</h2>
<pre><code id="kv-pr-json">{ "hint": "Run a check above to generate your registry JSON." }</code></pre>
<div class="row-actions">
  <button id="kv-open-pr" class="cta" type="button" disabled>Open pull request on GitHub</button>
  <button id="kv-copy-json" class="cta outline" type="button" disabled>Copy JSON</button>
</div>
<p class="muted">Prefer CLI or submitting a stdio npm/PyPI server? Open a pull request directly in <a href="${REPO_URL}">ConnectKnot/knot-verified</a> or <a href="/verified/request">request coverage</a>.</p>
<noscript><p>Live browser testing requires JavaScript.</p></noscript>`,
  };
}

function requestPage(): Page {
  return {
    path: "request.html",
    title: "Request coverage | Knot Verified",
    description: "Ask for an MCP server to be checked by Knot Verified.",
    body: `<p class="eyebrow">Knot Verified</p><h1>Request coverage</h1><p>Tell us which MCP server to check, or <a href="/verified/submit">test live and open a PR directly</a>. Requests never change a score, a rank or the order of any list.${tip("Requests only add to a queue a person reads. Every listed target is checked by the same methodology.")}</p>
<form id="req"><label>Server name<input name="serverName" required maxlength="120"></label><label>Server URL<input name="serverUrl" type="url" required placeholder="https://example.com/mcp"></label>
<label>Email, optional<input name="contactEmail" type="email" maxlength="200"></label><div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="cta" type="submit">Send request</button><p id="msg" role="status"></p></form><noscript><p>This form needs JavaScript.</p></noscript>`,
    extraScript: `(function(){var f=document.getElementById('req');if(!f)return;var q=new URLSearchParams(location.search).get('server')||'request';f.addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(f).entries());d.source=q;var m=document.getElementById('msg');fetch('/api/verified/coverage-requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}).then(function(r){return r.json().then(function(b){return{ok:r.ok,b:b}})}).then(function(x){m.textContent=x.ok?'Received. Thank you.':(x.b&&x.b.error)||'Something went wrong.';if(x.ok)f.reset()}).catch(function(){m.textContent='Something went wrong. Try again later.'})})})();`,
  };
}

const csvCell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const toCsv = (items: ServerView[]) =>
  [
    "slug,name,author,category,verdict,checked_at,server_version,methodology_version,uptime_24h,uptime_7d,uptime_30d,init_p50_ms,init_p95_ms,untested_tools,surface,browser_cors_ok",
    ...items.map((s) =>
      [
        s.slug,
        s.name,
        s.author,
        s.category,
        s.current?.verdict,
        s.current?.checkedAt,
        s.current?.serverVersion,
        s.current?.methodologyVersion,
        s.l3.uptime["24h"],
        s.l3.uptime["7d"],
        s.l3.uptime["30d"],
        s.l3.latency.initialize.p50,
        s.l3.latency.initialize.p95,
        s.current?.untestedTools,
        s.surface ?? "mcp",
        s.current?.facts.browserCors?.preflightAllowed ?? false,
      ]
        .map(csvCell)
        .join(","),
    ),
  ].join("\n") + "\n";

export function buildSite(data: SiteData, opts: BuildOptions): Map<string, string> {
  const now = opts.now ?? Date.now();
  const servers = data.servers.map((s) => (s.policy ? s : { ...s, policy: policyOf(s) }));
  const normalizedData: SiteData = { ...data, servers };
  const out = new Map<string, string>();
  const add = (p: Page) => out.set(p.path, layout(normalizedData, p));

  const mcpServers = servers.filter((s) => (s.surface ?? "mcp") === "mcp");
  const agentSites = servers.filter((s) => s.surface === "agentic_web");

  add(indexPage(normalizedData, now));
  add(agentsPage(normalizedData, now));
  add(reportPage(normalizedData, now));
  add(submitPage(normalizedData));
  for (const category of new Set(servers.map((s) => s.category))) add(categoryPage(normalizedData, category, now));

  for (const s of servers) {
    const folder = s.surface === "agentic_web" ? "agents" : "servers";
    add(targetPage(normalizedData, s, now));
    out.set(`${folder}/${s.slug}.json`, JSON.stringify(s, null, 2));
    out.set(`${folder}/${s.slug}.runs.json`, JSON.stringify({ slug: s.slug, windowDays: 30, generatedAt: data.generatedAt, runs: data.rawRuns?.[s.slug] ?? [] }, null, 2));
    out.set(`agentfacts/${s.slug}.json`, JSON.stringify(buildAgentFacts(s, data.generatedAt), null, 2));
    out.set(`badge/${s.slug}.svg`, badgeSvg(s, now));
  }

  add(methodologyPage(normalizedData, opts.methodologyMarkdown, false));
  add(methodologyPage(normalizedData, opts.methodologyMarkdown, true));
  out.set("methodology.md", publicMethodology(opts.methodologyMarkdown));
  add(requestPage());

  out.set("servers.json", JSON.stringify({ generatedAt: data.generatedAt, methodologyVersion: data.methodologyVersion, environment: data.environment, servers: mcpServers }, null, 2));
  out.set("servers.csv", toCsv(mcpServers));
  out.set("agents.json", JSON.stringify({ generatedAt: data.generatedAt, methodologyVersion: data.methodologyVersion, environment: data.environment, servers: agentSites }, null, 2));
  out.set("agents.csv", toCsv(agentSites));
  out.set("schema/checks.json", JSON.stringify({ methodologyVersion: METHODOLOGY_VERSION, checks: CHECK_IDS.map((id) => ({ id, layer: id.slice(0, 2) })) }, null, 2));

  // Open Agentic Web MVP 0.3 artifacts
  out.set("agent-manifest.json", buildAgentManifestJson(normalizedData));
  out.set("links.json", buildLinksJson());
  out.set("knot_verified.hocon", buildNetworkHocon(normalizedData));
  out.set("verified-page.js", buildVerifiedPageJs());
  out.set("site-actions.js", buildSiteActionsJs());
  out.set("bridge/bridge-actions.js", buildBridgeActionsJs());
  out.set("preflight.js", buildPreflightJs());
  out.set("site.js", buildSiteJs());

  out.set(
    "llms.txt",
    `# Knot Verified

Measured facts about MCP servers and Open Agentic Websites: alive, degraded, dead or unverifiable. No composite score, no reviews, no popularity input.

## Open Agentic Web
- ${BASE}/agent-manifest.json: Open Agentic Web MVP 0.3 manifest
- ${BASE}/knot_verified.network.json: portable Neuro SAN agent network
- ${BASE}/bridge/action-bridge.html: cross-origin read-only action bridge
- ${BASE}/preflight.js: drop-in ESM preflightPeer() helper and <knot-verified-status> Web Component

## Data
- ${BASE}/servers.json: every MCP server, latest checks, policy posture and 30 day numbers
- ${BASE}/servers.csv: one row per MCP server
- ${BASE}/agents.json: every Open Agentic Website, latest checks, policy posture and 30 day numbers
- ${BASE}/agents.csv: one row per Open Agentic Website
- ${BASE}/servers/<slug>.json: one MCP server, same facts as its page
- ${BASE}/agents/<slug>.json: one Open Agentic Website, same facts as its page
- ${BASE}/servers/<slug>.runs.json: raw check runs for the last 30 days
- ${BASE}/agentfacts/<slug>.json: NANDA-compatible empirical AgentFacts receipt
- ${BASE}/schema/checks.json: check IDs
- ${BASE}/methodology.md: the rules, version ${data.methodologyVersion}

## Pages
- ${BASE}/: MCP servers index
- ${BASE}/agents: Open Agentic Websites index
- ${BASE}/submit: live browser tester and self-serve GitHub PR workbench
- ${BASE}/report: agentic uptime and policy observatory report
- ${BASE}/methodology: how checks and verdicts work
- ${BASE}/request: ask for a target to be checked
`,
  );

  const urls = ["", ...[...out.keys()].filter((k) => k.endsWith(".html") && k !== "index.html").map((k) => k.replace(/\.html$/, ""))];
  out.set("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${BASE}/${u}</loc><lastmod>${day(data.generatedAt)}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  if (data.environment === "staging") out.set("robots.txt", "User-agent: *\nDisallow: /\n");
  return out;
}
