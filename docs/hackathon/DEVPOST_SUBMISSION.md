# Devpost Submission Draft: Knot Verified

## Project Title
**Knot Verified: Dual-Vantage Runtime Telemetry & Self-Serve Registry for the Open Agentic Web**

## Elevator Pitch (<= 200 chars)
Neutral, continuous runtime verification for MCP servers and Open Agentic Websites: detects broken browser CORS, hung bridges, bad-input crashes, and silent drift via self-serve PRs.

---

## Inspiration
Every MCP directory and agent manifest linter today checks **static JSON at rest**. None of them solve the three failures that break real browser agents in production:

1. **The Datacenter-vs-Browser CORS Cliff:** An MCP server answers cleanly from Node or curl, then silently fails inside a visitor's browser agent because `Access-Control-Allow-Origin` or `Access-Control-Expose-Headers: Mcp-Session-Id` is missing.
2. **The Linter Fallacy:** An Open Agentic Website publishes a valid `agent-manifest.json`, yet `.network.json` fails CORS, `X-Frame-Options: SAMEORIGIN` blocks `bridge/action-bridge.html` in hidden frames, or an advertised `agent_mcp` endpoint is dead.
3. **Silent Drift & Biased Curation:** Tool schemas or agent instructions mutate without version bumps, while commercial directories rank by stars, sponsorships, or opaque human approvals.

---

## What It Does
**Knot Verified** (`https://connectknot.com/verified`) is an open-source, self-serve **behavioral observatory and pre-flight trust plane** covering **both** MCP servers (`registry/mcp/`) and Open Agentic Websites (`registry/agents/`):

- **Dual-Vantage Probing (`L0–L2` + `W0–W2` + `B0`):**
  - *Datacenter Observatory:* Continuously measures liveness (`L0`/`W0`), JSON-RPC and Neuro-SAN manifest contracts (`L1`/`W1`), read-only tool behavior + bad-input fuzzing (`L2`), bridge framing (`W2.bridge_reachable`), 30-day p50/p95 latency and silent hash drift (`L3`), and TLS/auth/CORS security posture (`L4`/`B0`).
  - *Live In-Browser Vantage (`/verified/submit`):* Runs CORS, JSON-RPC, manifest, and iframe bridge probes directly inside the visitor's tab with **zero API key required**, revealing discrepancies between server-side health and browser-agent reachability.
- **Self-Serve PR Commons (`Proof-of-Probe` CI):**
  - Anyone (maintainer or AI agent) submits a 1-file JSON target via GitHub Pull Request, or generates it in 2 clicks from `/verified/submit`.
  - GitHub Actions validates SSRF/schema rules, runs `probe-target` live against the endpoint, and posts the raw wire transcript on the PR.
  - Constitutional neutrality: verdicts (`alive`, `degraded`, `dead`, `unverifiable`) are derived mechanically with zero LLM judges, zero numeric scores, and zero popularity ranking; disputes only trigger an automated re-probe (`reprobe-dispute.yml`).
- **Open Agentic Web MVP 0.3 Native + NANDA `AgentFacts`:**
  - `connectknot.com/verified` itself runs a 3-agent Neuro-SAN network in the browser (`verified_concierge`, `protocol_diagnostician`, `registry_composer`) on Mozilla Otari / BYOK, backed by a public CORS-enabled Streamable HTTP MCP server (`/api/verified/mcp`), cross-origin `bridge/action-bridge.html` (`callerOrigins: ["*"]`), and NANDA-compatible SHA-256 `AgentFacts` receipts (`/verified/agentfacts/<slug>.json`).
- **Second-Origin Failover Demo (`examples/resilient-concierge`):**
  - Demonstrates a separate-origin Open Agentic Website querying `Knot Verified` across origins after a Consent Card to skip dead and CORS-blocked endpoints before spending user tokens.

---

## How We Built It (Criteria Alignment)

### Technological Implementation
- **Deterministic Probe Engine (`@connectknot/verified`, Apache-2.0):** SSRF-safe DNS-rebinding-protected network guard (`net/guard.ts`), Docker-sandboxed `stdio` execution, schema-driven safe read-only + negative (`bad_input`) fuzzing, `W0–W2` Open Agentic Web checks, and `B0` OPTIONS preflight verification.
- **Zero-Edit Neutrality Firewall:** Automated test assertions verify that scoring/verdict modules never read enrichment (`stars`, `downloads`), commercial accounts, or billing tables.
- **MVP Profile 0.3 Conformance:** Built with Cognizant's reference browser runtime, `build_network.mjs --check`, and `check_partner.mjs` passing with 0 errors and 0 warnings across both origins.

### Design
- **Progressive Disclosure & Accessibility:** Clean static-first HTML, keyboard- and tap-accessible `ⓘ` tooltips explaining every metric, SVG badges displaying both word verdict and check date (never color alone), and a 2-click self-serve PR workbench usable without any API key or CLI.

### Potential Impact
- **Bootstrapped Day-1 Coverage:** Seeded with 51 MCP servers (30 major vendor anchors + 20 keyless tools and official MCP reference servers curated one-per-product from `registry.modelcontextprotocol.io/v0`, plus Knot's own MCP server) and 81 Open Agentic Websites (including Knot Verified itself and Resilient Open Web Concierge). Across live full sweeps on December 5, 2026 (`132` total targets), `75` Open Agentic Websites passed all checks (`alive`), `4` degraded on runtime manifest or action-bridge contracts, and `2` returned HTTP 402 (`dead`), while `25` MCP servers passed `alive`, `24` were honestly marked `unverifiable` (OAuth/auth-gated), `2` failed negative `L2.bad_input` fuzzing (`degraded`), and `36` targets overall blocked browser CORS preflights (`96` of `132` allowed browser CORS).

---

## Built With
TypeScript, Node.js, Open Agentic Web MVP 0.3 Runtime, Neuro SAN HOCON, Mozilla Otari, NANDA AgentFacts, Model Context Protocol (MCP), GitHub Actions, Cloudflare Pages, PostgreSQL.

## Public Links
- Live Agentic Site: `https://connectknot.com/verified`
- Agentic Websites Directory: `https://connectknot.com/verified/agents`
- Empirical Telemetry Report: `https://connectknot.com/verified/report`
- Live Browser Tester & PR Builder: `https://connectknot.com/verified/submit`
- Open-Source Repository: `https://github.com/ConnectKnot/knot-verified`
- Proof-of-Probe Self-Serve PRs: `https://github.com/ConnectKnot/knot-verified/pull/1` (merged) and `https://github.com/ConnectKnot/knot-verified/pull/2` (open)
- Upstream `cognizant-ai-labs/agentic-web` PR: `https://github.com/cognizant-ai-labs/agentic-web/pull/150`
- Second-Origin Partner Demo: `https://knot-verified-concierge.pages.dev`
- 1m45s Demo Video: `<YOUTUBE_URL>`
