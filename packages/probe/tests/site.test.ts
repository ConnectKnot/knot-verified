import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSite } from "../src/site/build";
import { badgeSvg } from "../src/site/badge";
import { freshness } from "../src/site/freshness";
import { markdownToHtml, publicMethodology } from "../src/site/markdown";
import { withUtm } from "../src/site/utm";
import type { ServerView, SiteData } from "../src/site/types";

const NOW = Date.parse("2026-11-02T12:00:00Z");
const l3 = { uptime: { "24h": 1, "7d": 0.98, "30d": 0.97 }, sampleSize: { "24h": 4, "7d": 28, "30d": 120 }, latency: { initialize: { p50: 120, p95: 400 }, calls: { p50: 90, p95: 300 } }, flakiness: 0.02, versionDrift: [] };
const server = (over: Partial<ServerView> = {}): ServerView => ({
  slug: "alpha", name: "Alpha", author: "alpha.example", category: "Developer tools", tier: "anchor", kind: "remote", endpointUrl: "https://alpha.example/mcp",
  sourceUrl: "https://registry.modelcontextprotocol.io/v0/servers/alpha", repoUrl: "https://github.com/alpha/alpha", enrichment: { stars: 1234 },
  current: { verdict: "alive", reason: "all_passed", failedChecks: [], untestedTools: 2, checkedAt: "2026-11-02T10:00:00Z", methodologyVersion: "1.0.0", serverVersion: "1.2.3",
    checks: [{ id: "L0.initialize", status: "pass", durationMs: 120 }, { id: "L1.tool_schemas", status: "pass" }, { id: "L2.call_ok", status: "untested", tool: "send_mail", detail: "mutation_name" }], metrics: { initializeMs: 120 }, facts: { transport: "streamable-http", authModel: "none", credentialsInUrl: false, capabilities: ["tools"], toolAnnotations: { readOnly: 3, destructive: 1, unmarked: 2 }, tls: { protocol: "TLSv1.3", daysToExpiry: 60 } } },
  l3, history: [{ startedAt: "2026-11-02T10:00:00Z", runKind: "full", l0Ok: true, verdict: "alive" }], ...over,
});
const data = (servers: ServerView[], environment: "staging" | "production" = "production"): SiteData => ({ generatedAt: "2026-11-02T12:00:00Z", methodologyVersion: "1.0.0", environment, servers });
const sample = () => data([
  server(),
  server({ slug: "beta", name: "Beta <script>alert(1)</script>", category: "Payments", enrichment: { stars: 99999 }, current: { ...server().current!, verdict: "degraded", reason: "l1_failed", failedChecks: ["L1.tool_schemas"], checks: [{ id: "L1.tool_schemas", status: "fail", detail: "tool x: invalid JSON Schema" }] } }),
  server({ slug: "gamma", name: "Gamma", category: "Payments", current: { ...server().current!, verdict: "unverifiable", reason: "auth_required", checks: [] }, enrichment: {} }),
  server({ slug: "delta", name: "Delta", current: undefined }),
]);
const MD = "# Knot Verified methodology v1.0.0\n\nIntro with [a link](https://example.com) and `code`.\n\n| A | B |\n|---|---|\n| 1 | **2** |\n\n- one\n- two\n\n---\n\n# Review notes for Justin (remove before publishing)\n\nSecret notes.\n";

test("UTM tags are added once and keep existing query", () => {
  const u = new URL(withUtm("https://example.com/a?x=1", { medium: "listing", campaign: "alpha" }));
  assert.equal(u.searchParams.get("x"), "1");
  assert.equal(u.searchParams.get("utm_source"), "knot-verified");
  assert.equal(u.searchParams.get("utm_medium"), "listing");
  assert.equal(u.searchParams.get("utm_campaign"), "alpha");
  assert.equal(withUtm(u.toString(), { medium: "listing", campaign: "alpha" }), u.toString());
});

test("freshness: fresh under 48 hours, stale to 7 days, then expired", () => {
  const h = 3_600_000;
  assert.equal(freshness(new Date(NOW - 47 * h).toISOString(), NOW), "fresh");
  assert.equal(freshness(new Date(NOW - 49 * h).toISOString(), NOW), "stale");
  assert.equal(freshness(new Date(NOW - 24 * 8 * h).toISOString(), NOW), "expired");
});

test("badge shows verdict and check date, escapes text and never relies on color alone", () => {
  const svg = badgeSvg(server(), NOW);
  assert.match(svg, /^<svg/);
  assert.match(svg, />alive</);
  assert.match(svg, /2026-11-02/);
  assert.match(svg, /<title>Knot Verified: Alpha is alive, checked 2026-11-02<\/title>/);
  assert.doesNotMatch(badgeSvg(server({ name: "<b>" }), NOW), /<b>/);
  assert.match(badgeSvg(server({ current: undefined }), NOW), /not yet checked/);
  assert.match(badgeSvg(server({ current: { ...server().current!, checkedAt: "2026-10-20T00:00:00Z" } }), NOW), /expired|stale/);
  assert.match(badgeSvg(server({ current: { ...server().current!, verdict: "unverifiable" } }), NOW), />unverifiable</);
});

test("markdown renders headings, tables, lists, links and code, and drops the review notes", () => {
  const html = markdownToHtml(publicMethodology(MD));
  assert.match(html, /<h1[^>]*>Knot Verified methodology v1\.0\.0<\/h1>/);
  assert.match(html, /<table>/);
  assert.match(html, /<strong>2<\/strong>/);
  assert.match(html, /<li>one<\/li>/);
  assert.match(html, /<a href="https:\/\/example\.com">a link<\/a>/);
  assert.doesNotMatch(html, /utm_source=/);
  assert.match(html, /<code>code<\/code>/);
  assert.doesNotMatch(html, /Secret notes|Review notes/);
});

const files = () => buildSite(sample(), { methodologyMarkdown: MD, now: NOW });
const text = (m: Map<string, string>, p: string) => { const v = m.get(p); assert.ok(v !== undefined, `missing ${p}; have ${[...m.keys()].join(", ")}`); return v!; };

test("the site has every page, a JSON twin per server and machine files", () => {
  const f = files();
  for (const p of ["index.html", "agents.html", "report.html", "submit.html", "methodology.html", "methodology/1.0.0.html", "methodology.md", "request.html", "servers/alpha.html", "servers/alpha.json", "badge/alpha.svg", "categories/developer-tools.html", "categories/payments.html", "servers.json", "servers.csv", "preflight.js", "llms.txt", "sitemap.xml", "schema/checks.json"]) {
    assert.ok(f.has(p), p);
  }
  assert.equal(JSON.parse(text(f, "servers/alpha.json")).slug, "alpha");
  assert.match(JSON.parse(text(f, "servers/alpha.json")).policy.hash, /^[a-f0-9]{16}$/);
  assert.equal(JSON.parse(text(f, "servers.json")).servers.length, 4);
  assert.match(text(f, "servers.csv"), /^slug,name,author,category,verdict,checked_at,/);
  assert.match(text(f, "preflight.js"), /export async function preflightPeer/);
});

test("public-good chrome has no product upsell CTAs or UTM tags on outbound links", () => {
  const f = files();
  for (const [path, body] of f) {
    if (!path.endsWith(".html")) continue;
    assert.doesNotMatch(body, /Connect your AIs to Knot/i, path);
    assert.doesNotMatch(body, /Don&#39;t start from scratch|Don't start from scratch/i, path);
    assert.doesNotMatch(body, /Back to Knot/i, path);
    assert.doesNotMatch(body, /utm_source=knot-verified/i, path);
  }
  const page = text(f, "servers/alpha.html");
  assert.match(page, /href="https:\/\/registry\.modelcontextprotocol\.io\/v0\/servers\/alpha"/);
  assert.match(page, /id="kv-vantage-btn"/);
  assert.match(page, /Wire and policy posture/);
  assert.match(page, /Policy and contract drift \(30 days\)/);
});

test("a server page states the verdict, check time, version and facts, and keeps enrichment apart", () => {
  const page = text(files(), "servers/alpha.html");
  assert.match(page, /alive/);
  assert.match(page, /2026-11-02/);
  assert.match(page, /1\.2\.3/);
  assert.match(page, /TLSv1\.3/);
  assert.match(page, /behavior untested|untested/);
  assert.match(page, /1,234/);
  const enrichment = page.indexOf("1,234");
  assert.ok(enrichment > page.indexOf("Checks"), "stars sit below the checks");
  assert.match(page.slice(page.lastIndexOf("<section", enrichment)), /Not part of the verdict/);
  assert.match(page, /application\/ld\+json/);
  assert.doesNotThrow(() => JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(page)![1]));
});

test("a failing check is shown with its reason", () => {
  assert.match(text(files(), "servers/beta.html"), /invalid JSON Schema/);
});

test("an unchecked server says so and has no verdict", () => {
  const page = text(files(), "servers/delta.html");
  assert.match(page, /Not yet checked/);
  assert.equal(JSON.parse(text(files(), "servers/delta.json")).current, undefined);
});

test("unverifiable explains itself without a score", () => {
  assert.match(text(files(), "servers/gamma.html"), /requires sign-in|auth/i);
});

test("names are escaped", () => {
  const f = files();
  assert.doesNotMatch(text(f, "servers/beta.html"), /<script>alert/);
  assert.doesNotMatch(text(f, "index.html"), /<script>alert/);
});

test("the index lists servers alphabetically, not by stars, and counts verdicts", () => {
  const html = text(files(), "index.html");
  assert.ok(html.indexOf("Alpha") < html.indexOf("Beta") && html.indexOf("Beta") < html.indexOf("Delta"));
  assert.match(html, /1 alive/);
  assert.match(html, /1 degraded/);
});

test("staging pages are noindex and production pages are not", () => {
  const stg = buildSite(data(sample().servers, "staging"), { methodologyMarkdown: MD, now: NOW });
  assert.match(text(stg, "index.html"), /<meta name="robots" content="noindex/);
  assert.match(text(stg, "robots.txt"), /Disallow: \//);
  const prod = files();
  assert.doesNotMatch(text(prod, "index.html"), /noindex/);
  assert.equal(prod.has("robots.txt"), false);
});

test("the sitemap lists every html page under /verified", () => {
  const f = files();
  const sm = text(f, "sitemap.xml");
  for (const p of f.keys()) if (p.endsWith(".html") && p !== "index.html") assert.ok(sm.includes(`https://connectknot.com/verified/${p.replace(/\.html$/, "")}`), p);
  assert.ok(sm.includes("https://connectknot.com/verified/</loc>") || sm.includes("https://connectknot.com/verified</loc>"));
});

test("the request page posts to the coverage endpoint and says requests never change a score", () => {
  const html = text(files(), "request.html");
  assert.match(html, /\/api\/verified\/coverage-requests/);
  assert.match(html, /name="website"/);
  assert.match(html, /never change/i);
});

test("llms.txt points agents at the machine-readable files", () => {
  const t = text(files(), "llms.txt");
  assert.match(t, /servers\.json/);
  assert.match(t, /methodology\.md/);
});

test("copy has no em dashes and shows no numeric score", () => {
  for (const [path, body] of files()) {
    if (path.endsWith(".json") || path.endsWith(".csv")) continue;
    assert.doesNotMatch(body, /—/, path);
    assert.doesNotMatch(body, /out of 100|\/100|score:\s*\d/i, path);
  }
});

test("pages use editorial palette, observatory chrome, incident chips, zero-key query bar and run ticks", () => {
  for (const [path, body] of files()) {
    if (!path.endsWith(".html")) continue;
    assert.match(body, /--bg:hsl\(42 40% 96%\)/, path);
    assert.match(body, /--fg:hsl\(210 22% 17%\)/, path);
    assert.match(body, /fonts\.googleapis\.com\/css2\?[^"]*DM\+Sans/, path);
    assert.match(body, /Instrument\+Serif/, path);
    assert.match(body, /<img[^>]+src="\/knot-mark\.webp"/, path);
    assert.match(body, /class="brand"[^>]+href="\/verified\/"/, path);
    assert.doesNotMatch(body, /prefers-color-scheme:\s*dark/, path);
    assert.match(body, /Apache-2\.0 public observatory/, path);
  }
  const indexHtml = text(files(), "index.html");
  const agentsHtml = text(files(), "agents.html");
  assert.match(indexHtml, /class="incident-bar"/);
  assert.match(indexHtml, /id="kv-filter-input"/);
  assert.match(indexHtml, /id="kv-instant-bar"/);
  assert.match(indexHtml, /class="hb"/);
  assert.match(agentsHtml, /class="incident-bar"/);
  assert.match(agentsHtml, /id="kv-instant-bar"/);
});

test("the pages hold at phone width: a viewport tag, scrollable tables, no fixed widths", () => {
  const html = text(files(), "index.html");
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  assert.match(html, /class="scroll"/);
  assert.doesNotMatch(html, /(^|[^-])width:\s*\d{4,}px/);
});

test("each server page carries a re-run request form that posts to the dispute endpoint", () => {
  const page = text(files(), "servers/beta.html");
  assert.match(page, /Request a re-run/);
  assert.match(page, /\/api\/verified\/disputes/);
  assert.match(page, /name="contactEmail"[^>]*required/);
  assert.match(page, /<select name="checkId"/);
  assert.match(page, /<option value="L1\.tool_schemas" selected>/);
  assert.match(page, /name="reason"[^>]*maxlength="500"/);
  assert.match(page, /name="website"/);
  assert.match(page, /never edits a result|never change/i);
});

test("an unchecked server has no dispute form, since there is nothing to dispute", () => {
  assert.doesNotMatch(text(files(), "servers/delta.html"), /\/api\/verified\/disputes/);
});

test("the last 30 days of raw runs are published per server and linked from its page", () => {
  const withRuns: SiteData = { ...sample(), rawRuns: { alpha: [{ startedAt: "2026-11-02T10:00:00Z", runKind: "full", checks: [{ id: "L0.initialize", status: "pass" }] }] } };
  const f = buildSite(withRuns, { methodologyMarkdown: MD, now: NOW });
  const raw = JSON.parse(text(f, "servers/alpha.runs.json"));
  assert.equal(raw.slug, "alpha");
  assert.equal(raw.windowDays, 30);
  assert.equal(raw.runs.length, 1);
  assert.equal(raw.runs[0].checks[0].id, "L0.initialize");
  assert.match(text(f, "servers/alpha.html"), /href="\/verified\/servers\/alpha\.runs\.json"/);
  assert.deepEqual(JSON.parse(text(f, "servers/beta.runs.json")).runs, []);
  assert.equal(JSON.parse(text(f, "servers.json")).rawRuns, undefined, "the index stays small");
});

test("llms.txt and the sitemap-free data list mention the raw runs", () => {
  assert.match(text(files(), "llms.txt"), /\.runs\.json/);
});

test("target detail pages render 30-day status bars and latency sparkline when runs exist", () => {
  const withRuns: SiteData = {
    ...sample(),
    servers: sample().servers.map((s) =>
      s.slug === "alpha"
        ? {
            ...s,
            history: [
              { startedAt: "2026-11-02T10:00:00Z", runKind: "full", l0Ok: true, verdict: "alive" },
              { startedAt: "2026-11-01T12:00:00Z", runKind: "full", l0Ok: true, verdict: "degraded" },
              { startedAt: "2026-10-31T08:00:00Z", runKind: "l0", l0Ok: false },
            ],
          }
        : s.slug === "delta"
          ? { ...s, history: [] }
          : s,
    ),
    rawRuns: {
      alpha: [
        { startedAt: "2026-11-02T10:00:00Z", runKind: "full", l0Attempts: [true], metrics: { initializeMs: 120 } },
        { startedAt: "2026-11-01T12:00:00Z", runKind: "full", l0Attempts: [true], metrics: { initializeMs: 240 } },
        { startedAt: "2026-10-31T08:00:00Z", runKind: "l0", l0Attempts: [false], metrics: { initializeMs: 0 } },
      ],
    },
  };
  const f = buildSite(withRuns, { methodologyMarkdown: MD, now: NOW });
  const alpha = text(f, "servers/alpha.html");
  assert.match(alpha, /30-day run history/);
  const dayBars = alpha.match(/class="day-bar /g) ?? [];
  assert.equal(dayBars.length, 30, "expected exactly 30 daily status bars");
  assert.match(alpha, /class="day-bar ok tip-right"/);
  assert.match(alpha, /class="day-bar deg tip-right"/);
  assert.match(alpha, /class="day-bar bad tip-right"/);
  assert.match(alpha, /data-tip="2026-11-01: 1\/1 up, 1 degraded"/);
  assert.match(alpha, /data-tip="2026-10-31: 1 run, all down"/);
  assert.match(alpha, /<svg class="spark-svg"/);
  assert.match(alpha, /<polyline points="/);
  assert.match(alpha, /<circle [^>]*><title>2026-11-02 10:00 UTC: 120 ms \(full, up\)<\/title><\/circle>/);
  assert.match(alpha, /href="\/verified\/servers\/alpha\.runs\.json"/);

  const delta = text(f, "servers/delta.html");
  assert.match(delta, /No runs recorded in the last 30 days\./);
  assert.doesNotMatch(delta, /<svg class="spark-svg"/);
});

test("server meta description and lead facts surface measured uptime, latency, transport, auth, and tool counts without scores or em-dashes", () => {
  const f = files();
  const alpha = text(f, "servers/alpha.html");
  const descMatch = alpha.match(/<meta name="description" content="([^"]+)">/);
  assert.ok(descMatch, "alpha missing meta description");
  const desc = descMatch[1];
  assert.ok(desc.length >= 60 && desc.length <= 165, `unexpected description length ${desc.length}: ${desc}`);
  assert.match(desc, /alive/);
  assert.match(desc, /97\.0%/);
  assert.match(desc, /400 ms/);
  assert.match(desc, /streamable-http/);
  assert.match(desc, /auth: none/);
  assert.match(desc, /3 read-only, 1 destructive/);
  assert.doesNotMatch(alpha, /—/);

  // Above-the-fold factual specs bar inside <main>
  assert.match(alpha, /Streamable HTTP|streamable-http/);
  assert.match(alpha, /97\.0% 30d uptime/);

  // Unverifiable & unchecked degrade cleanly without n/a metric clutter in meta description
  const deltaDesc = text(f, "servers/delta.html").match(/<meta name="description" content="([^"]+)">/)?.[1] ?? "";
  assert.match(deltaDesc, /not yet checked/);
  assert.doesNotMatch(deltaDesc, /n\/a/);

  const gammaDesc = text(f, "servers/gamma.html").match(/<meta name="description" content="([^"]+)">/)?.[1] ?? "";
  assert.match(gammaDesc, /unverifiable/);
  assert.match(gammaDesc, /auth_required|sign-in/);

  const extra = buildSite(data([
    server({ slug: "figma-srv", name: "Figma MCP Server" }),
    server({ slug: "expired-srv", name: "ExpiredSrv", current: { ...server().current!, checkedAt: "2026-10-20T00:00:00Z" } }),
  ]), { methodologyMarkdown: MD, now: NOW });
  const figmaTitle = text(extra, "servers/figma-srv.html").match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
  assert.match(figmaTitle, /^Figma MCP Server:/);
  assert.doesNotMatch(figmaTitle, /MCP Server MCP server/i);

  const expiredHtml = text(extra, "servers/expired-srv.html");
  const expiredTitle = expiredHtml.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
  const expiredDesc = expiredHtml.match(/<meta name="description" content="([^"]+)">/)?.[1] ?? "";
  assert.doesNotMatch(expiredTitle, /alive/i);
  assert.doesNotMatch(expiredTitle, /not yet checked/i);
  assert.doesNotMatch(expiredDesc, /alive/i);
  assert.doesNotMatch(expiredDesc, /not yet checked/i);
  assert.match(expiredDesc, /streamable-http/);
  assert.match(expiredDesc, /auth: none/);
  assert.match(expiredDesc, /3 read-only, 1 destructive tools/);
  assert.match(expiredDesc, /2026-10-20/);
});
