import { buildAgentFacts } from "../agentfacts";
import { CHECK_IDS, METHODOLOGY_VERSION, type CheckResult } from "../types";
import {
  buildAgentManifestJson,
  buildBridgeActionsJs,
  buildLinksJson,
  buildNetworkHocon,
  buildSiteActionsJs,
  buildSiteJs,
  buildVerifiedPageJs,
} from "./agentic-bundle";
import { badgeSvg } from "./badge";
import { freshness } from "./freshness";
import { markdownToHtml, publicMethodology } from "./markdown";
import { SITE, type ServerView, type SiteData } from "./types";
import { withUtm } from "./utm";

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
.brand{display:inline-flex;align-items:center;gap:10px;margin-right:auto;text-decoration:none}.brand img{mix-blend-mode:multiply;object-fit:contain}
header nav{display:flex;gap:18px;flex-wrap:wrap}header nav a{font-size:.75rem;font-weight:600;color:var(--muted);text-decoration:none}header nav a:hover{color:var(--fg)}
main{max-width:920px;margin:0 auto;padding:56px 20px 80px}@media (min-width:640px){main{padding:80px 40px 80px}}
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

const SCRIPT = `document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[data-cta]');if(!a)return;try{navigator.sendBeacon('/api/verified/cta',new Blob([JSON.stringify({source:a.getAttribute('data-cta'),campaign:a.getAttribute('data-campaign')||''})],{type:'application/json'}))}catch(_){}});`;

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
<header><div class="wrap"><a class="brand" href="/" aria-label="Knot home"><img src="/knot-mark.webp" alt="" width="43" height="27"><img src="/knot-wordmark.webp" alt="Knot" width="51" height="19"></a><nav aria-label="Knot Verified"><a href="/verified/">MCP servers</a><a href="/verified/agents">Agentic websites</a><a href="/verified/submit">Submit or test</a><a href="/verified/report">Report</a><a href="/verified/methodology">Methodology</a><a href="/">Back to Knot &#8599;</a></nav></div></header>
<main>${p.body}</main>
<footer><div class="wrap"><div>&copy; 2026 Knot &middot; <strong>Don't start from scratch.</strong> Knot Verified measures MCP servers and Open Agentic Websites. Rules are on the <a href="/verified/methodology">methodology</a> page, version ${esc(data.methodologyVersion)}.</div><nav aria-label="Information"><a href="/board">Board</a><a href="/security">Security</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></nav></div></footer>
<script>${SCRIPT}${p.extraScript ?? ""}</script>${mods}</body></html>`;
}

const pill = (v: string | undefined, fresh?: string) => {
  const label = !v ? "not yet checked" : fresh === "expired" ? "expired" : v;
  const cls = !v ? "none" : fresh === "expired" ? "expired" : v;
  return `<span class="pill ${cls}">${esc(label)}${fresh === "stale" ? ", stale" : ""}</span>`;
};

const connectUrl = (campaign: string, medium: string) => withUtm(`${SITE}/knot`, { medium, campaign, content: "connect" });
const cta = (campaign: string, source: string) =>
  `<a class="cta" data-cta="${esc(source)}" data-campaign="${esc(campaign)}" href="${esc(connectUrl(campaign, source))}">Connect your AIs to Knot</a>`;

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

const row = (s: ServerView, now: number) => {
  const f = s.current ? freshness(s.current.checkedAt, now) : undefined;
  return `<tr data-surface="${esc(s.surface ?? "mcp")}" data-verdict="${esc(s.current?.verdict ?? "none")}"><td><a href="${detailPath(s)}">${esc(s.name)}</a><div class="muted">${esc(s.author)}</div></td><td>${esc(s.category)}</td><td>${pill(s.current?.verdict, f)}</td><td>${s.current ? `<time datetime="${esc(s.current.checkedAt)}">${esc(day(s.current.checkedAt))}</time>` : "n/a"}</td><td>${pct(s.l3.uptime["30d"])}</td><td>${ms(s.l3.latency.initialize.p95)}</td><td>${esc(corsLabel(s))}</td></tr>`;
};

const table = (servers: ServerView[], now: number) =>
  `<div class="scroll"><table data-filterable="1"><thead><tr><th>Target</th><th>Category</th><th>Verdict</th><th>Checked</th><th>Uptime 30d</th><th>p95 start${tip("p95 of initialize or manifest load over the last 30 days.")}</th><th>CORS${tip("Whether foreign browser origins are allowed via Access-Control-Allow-Origin.")}</th></tr></thead><tbody>${servers.map((s) => row(s, now)).join("")}</tbody></table></div>`;

const assistantSection = () => `<section id="assistant" class="assistant" aria-labelledby="assistant-heading">
  <h2 id="assistant-heading">Ask Knot Verified</h2>
  <p>Search verified targets, inspect browser CORS and drift, or test a URL and stage a self-serve registry pull request in your browser.</p>
  <p class="assistant-note">Runs client-side using the Open Agentic Web runtime with your chosen LLM router and key. Confirm before opening any pull request draft.</p>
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
    title: "Knot Verified | MCP server checks",
    description: "Measured facts about popular MCP servers: alive, degraded, dead or unverifiable, with raw results, browser CORS readiness and 30-day history.",
    alternate: "/verified/servers.json",
    moduleScripts: ["/verified/verified-page.js", "/verified/site.js"],
    body: `<p class="eyebrow">Knot Verified</p><h1>MCP servers, measured.</h1>
<nav class="tabs" aria-label="Surface views"><a href="/verified/" aria-current="page">MCP servers (${mcpServers.length})</a><a href="/verified/agents">Open Agentic Websites (${agentSites.length})</a><a href="/verified/submit">Submit via PR</a></nav>
<p>${mcpServers.length} MCP servers checked. ${c.alive} alive, ${c.degraded} degraded, ${c.dead} dead, ${c.unverifiable} unverifiable, ${c.none} not yet checked.${tip("Verdicts come from measured checks only. No score, no reviews, no popularity.")}</p>
<p><a href="/verified/methodology">How it is measured</a> &middot; <a href="/verified/servers.json">servers.json</a> &middot; <a href="/verified/servers.csv">servers.csv</a> &middot; <a href="/verified/agent-manifest.json">agent-manifest.json</a></p>
<p class="tags">${cats.map((cat) => `<a href="/verified/categories/${slug(cat)}">${esc(cat)}</a>`).join("")}</p>
${table(mcpServers, now)}
<div class="card"><p>Your MCP server or agentic site is not listed?</p><div class="row-actions"><a class="cta" href="/verified/submit">Test live and open PR</a><a class="cta outline" href="/verified/request">Request coverage</a></div></div>
<p>${cta("index", "index")}</p>
${assistantSection()}`,
  };
}

function agentsPage(data: SiteData, now: number): Page {
  const mcpCount = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp").length;
  const agentSites = data.servers.filter((s) => s.surface === "agentic_web").sort((a, b) => a.name.localeCompare(b.name));
  const c = counts(agentSites, now);
  return {
    path: "agents.html",
    title: "Open Agentic Websites | Knot Verified",
    description: "Measured conformance, CORS readiness, action bridge availability and 30-day drift across public Open Agentic Websites.",
    alternate: "/verified/agents.json",
    body: `<p class="eyebrow">Knot Verified</p><h1>Open Agentic Websites, measured.</h1>
<nav class="tabs" aria-label="Surface views"><a href="/verified/">MCP servers (${mcpCount})</a><a href="/verified/agents" aria-current="page">Open Agentic Websites (${agentSites.length})</a><a href="/verified/submit">Submit via PR</a></nav>
<p>${agentSites.length} Open Agentic Websites checked. ${c.alive} alive, ${c.degraded} degraded, ${c.dead} dead, ${c.unverifiable} unverifiable, ${c.none} not yet checked.${tip("Evaluated deterministically across W0 public artifact CORS, W1 network resolution and W2 bridge or MCP reachability.")}</p>
<p><a href="/verified/methodology">How it is measured</a> &middot; <a href="/verified/agents.json">agents.json</a> &middot; <a href="/verified/agents.csv">agents.csv</a> &middot; <a href="/verified/#assistant">Ask Knot Verified</a></p>
${table(agentSites, now)}
<div class="card"><p>Add your Open Agentic Website via self-serve pull request.</p><a class="cta" href="/verified/submit?surface=agentic_web">Test site and open PR</a></div>`,
  };
}

function categoryPage(data: SiteData, category: string, now: number): Page {
  const targets = data.servers.filter((s) => s.category === category).sort((a, b) => a.name.localeCompare(b.name));
  return {
    path: `categories/${slug(category)}.html`,
    title: `${category} | Knot Verified`,
    description: `Measured checks for ${targets.length} ${category.toLowerCase()} targets.`,
    body: `<p class="eyebrow">Category</p><h1>${esc(category)}</h1><p>${targets.length} targets, listed alphabetically.</p>${table(targets, now)}<p>${cta(`category-${slug(category)}`, "category")}</p>`,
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
  const embed = `<a href="${withUtm(pageUrl, { medium: "badge", campaign: s.slug })}"><img src="${badgeUrl}" alt="Knot Verified: ${s.name}"></a>`;
  const hide = f === "expired";
  const facts = c?.facts ?? {};
  const targetTestUrl = s.endpointUrl ?? s.manifestUrl ?? s.sourceUrl;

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
    `<a href="${esc(withUtm(s.sourceUrl, { medium: "listing", campaign: s.slug }))}">Source listing</a>`,
    s.repoUrl ? `<a href="${esc(withUtm(s.repoUrl, { medium: "listing", campaign: s.slug }))}">Repository</a>` : "",
    `<a href="/verified/${folder}/${esc(s.slug)}.json">JSON</a>`,
    `<a href="/verified/${folder}/${esc(s.slug)}.runs.json">Raw results, last 30 days</a>`,
    `<a href="/verified/agentfacts/${esc(s.slug)}.json">AgentFacts</a>`,
    `<a href="/verified/submit?surface=${esc(s.surface ?? "mcp")}&amp;url=${encodeURIComponent(targetTestUrl)}">Re-test in browser</a>`,
  ].filter(Boolean).join(" &middot; ");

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
${leadSummary}<p>${cta(s.slug, "listing")}</p>
${checksSection}${numbers}${security}${alongside}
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

function reportPage(data: SiteData, now: number): Page {
  const mcp = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp");
  const agents = data.servers.filter((s) => s.surface === "agentic_web");
  const cMcp = counts(mcp, now);
  const cAg = counts(agents, now);
  const corsReady = data.servers.filter((s) => s.current?.facts.browserCors?.preflightAllowed).length;
  const drifted = data.servers.filter((s) => s.l3.versionDrift.length > 0).length;
  return {
    path: "report.html",
    title: "Telemetry report | Knot Verified",
    description: "Measured summary across MCP servers and Open Agentic Websites.",
    body: `<p class="eyebrow">Observatory</p><h1>Empirical telemetry report</h1>
<p>Measured snapshot across ${data.servers.length} open registry targets generated ${esc(day(data.generatedAt))}. All numbers derive directly from raw probe runs.</p>
<div class="scroll"><table><thead><tr><th>Surface</th><th>Total</th><th>Alive</th><th>Degraded</th><th>Dead</th><th>Unverifiable</th><th>Unchecked</th></tr></thead>
<tbody>
<tr><td><a href="/verified/">MCP servers</a></td><td>${mcp.length}</td><td>${cMcp.alive}</td><td>${cMcp.degraded}</td><td>${cMcp.dead}</td><td>${cMcp.unverifiable}</td><td>${cMcp.none}</td></tr>
<tr><td><a href="/verified/agents">Open Agentic Websites</a></td><td>${agents.length}</td><td>${cAg.alive}</td><td>${cAg.degraded}</td><td>${cAg.dead}</td><td>${cAg.unverifiable}</td><td>${cAg.none}</td></tr>
</tbody></table></div>
<h2>Cross-origin readiness and drift</h2>
<ul>
<li>Targets permitting browser CORS preflight: ${corsReady} of ${data.servers.length}</li>
<li>Targets with 30-day tool or network drift under the same version: ${drifted}</li>
</ul>
<p><a href="/verified/servers.json">servers.json</a> &middot; <a href="/verified/agents.json">agents.json</a> &middot; <a href="${esc(withUtm(REPO_URL, { medium: "report", campaign: "open-repo" }))}">Open-source repository</a></p>`,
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
<p class="muted">Prefer CLI or submitting a stdio npm/PyPI server? Open a pull request directly in <a href="${esc(withUtm(REPO_URL, { medium: "submit", campaign: "open-repo" }))}">ConnectKnot/knot-verified</a> or <a href="/verified/request">request coverage</a>.</p>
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
  const out = new Map<string, string>();
  const add = (p: Page) => out.set(p.path, layout(data, p));

  const mcpServers = data.servers.filter((s) => (s.surface ?? "mcp") === "mcp");
  const agentSites = data.servers.filter((s) => s.surface === "agentic_web");

  add(indexPage(data, now));
  add(agentsPage(data, now));
  add(reportPage(data, now));
  add(submitPage(data));
  for (const category of new Set(data.servers.map((s) => s.category))) add(categoryPage(data, category, now));

  for (const s of data.servers) {
    const folder = s.surface === "agentic_web" ? "agents" : "servers";
    add(targetPage(data, s, now));
    out.set(`${folder}/${s.slug}.json`, JSON.stringify(s, null, 2));
    out.set(`${folder}/${s.slug}.runs.json`, JSON.stringify({ slug: s.slug, windowDays: 30, generatedAt: data.generatedAt, runs: data.rawRuns?.[s.slug] ?? [] }, null, 2));
    out.set(`agentfacts/${s.slug}.json`, JSON.stringify(buildAgentFacts(s, data.generatedAt), null, 2));
    out.set(`badge/${s.slug}.svg`, badgeSvg(s, now));
  }

  add(methodologyPage(data, opts.methodologyMarkdown, false));
  add(methodologyPage(data, opts.methodologyMarkdown, true));
  out.set("methodology.md", publicMethodology(opts.methodologyMarkdown));
  add(requestPage());

  out.set("servers.json", JSON.stringify({ generatedAt: data.generatedAt, methodologyVersion: data.methodologyVersion, environment: data.environment, servers: mcpServers }, null, 2));
  out.set("servers.csv", toCsv(mcpServers));
  out.set("agents.json", JSON.stringify({ generatedAt: data.generatedAt, methodologyVersion: data.methodologyVersion, environment: data.environment, servers: agentSites }, null, 2));
  out.set("agents.csv", toCsv(agentSites));
  out.set("schema/checks.json", JSON.stringify({ methodologyVersion: METHODOLOGY_VERSION, checks: CHECK_IDS.map((id) => ({ id, layer: id.slice(0, 2) })) }, null, 2));

  // Open Agentic Web MVP 0.3 artifacts
  out.set("agent-manifest.json", buildAgentManifestJson(data));
  out.set("links.json", buildLinksJson());
  out.set("knot_verified.hocon", buildNetworkHocon(data));
  out.set("verified-page.js", buildVerifiedPageJs());
  out.set("site-actions.js", buildSiteActionsJs());
  out.set("bridge/bridge-actions.js", buildBridgeActionsJs());
  out.set("site.js", buildSiteJs());

  out.set(
    "llms.txt",
    `# Knot Verified

Measured facts about MCP servers and Open Agentic Websites: alive, degraded, dead or unverifiable. No composite score, no reviews, no popularity input.

## Open Agentic Web
- ${BASE}/agent-manifest.json: Open Agentic Web MVP 0.3 manifest
- ${BASE}/knot_verified.network.json: portable Neuro SAN agent network
- ${BASE}/bridge/action-bridge.html: cross-origin read-only action bridge

## Data
- ${BASE}/servers.json: every MCP server, latest checks and 30 day numbers
- ${BASE}/servers.csv: one row per MCP server
- ${BASE}/agents.json: every Open Agentic Website, latest checks and 30 day numbers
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
- ${BASE}/report: empirical telemetry report
- ${BASE}/methodology: how checks and verdicts work
- ${BASE}/request: ask for a target to be checked
`,
  );

  const urls = ["", ...[...out.keys()].filter((k) => k.endsWith(".html") && k !== "index.html").map((k) => k.replace(/\.html$/, ""))];
  out.set("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${BASE}/${u}</loc><lastmod>${day(data.generatedAt)}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  if (data.environment === "staging") out.set("robots.txt", "User-agent: *\nDisallow: /\n");
  return out;
}
