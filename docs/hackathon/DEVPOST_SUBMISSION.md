# Devpost Submission Draft: Knot Verified

## Project Title
**Knot Verified: Agentic Uptime & Wire-Policy Observatory for the Open Agentic Web**

## Elevator Pitch (<= 200 chars)
Downdetector meets SSL Labs for agentic traffic: continuous wire probing, browser CORS and policy-drift tracking across 135 MCP servers and Open Agentic Websites via self-serve PRs.

---

## Inspiration
On the human web, monitoring only asks whether a server returns `HTTP 200`. On the Open Agentic Web, **a site can return `HTTP 200` to humans while silently breaking or weakening safety guarantees for visiting agents**:

1. **The Browser CORS Cliff (`B0` / `W0`):** An MCP server or Open Agentic Website answers cleanly from Node or curl, then fails inside a visitor's browser tab because `Access-Control-Allow-Origin` or `Access-Control-Expose-Headers: Mcp-Session-Id` is missing.
2. **Broken Runtime Bridges & HTTP 402 Walls (`W2` / `L2`):** Static manifest files parse cleanly at rest, yet `X-Frame-Options: SAMEORIGIN` blocks `bridge/action-bridge.html`, tool endpoints accept invalid schema inputs (`L2.bad_input`), or live URLs return HTTP `402`.
3. **Silent Policy & Contract Drift:** Outbound `peer_policy.mode` can widen from `closed` to `open` or schemas can mutate between runs without version bumps, while commercial directories remain opaque or popularity-weighted.

---

## What It Does
**Knot Verified** (`https://connectknot.com/verified`) is a neutral, Apache-2.0 **agentic uptime and policy-drift observatory** plus self-serve PR registry covering **both** MCP servers (`registry/mcp/`) and Open Agentic Websites (`registry/agents/`):

- **Downdetector-Style Live Incident Strip & Wire-Policy Tracking (`policyHash`):**
  - Filter instantly to CORS-ready peers, CORS-blocked targets, `L2.bad_input` fuzz failures, `W1/W2` bridge failures, HTTP `402` walls, open peer policies, and 30-day policy drift.
  - Computes a canonical 16-char `policyHash` per full run (`CORS`, `Mcp-Session-Id`, HTTP status, `authModel`, `peer_policy.mode`, `allowed_peers`, bridge framing, `bad_input` guard, `sly_data`, `toolsHash`) and records timestamped transition diffs over 30 days.
- **Dual-Vantage Side-by-Side Diff (Datacenter vs. Your Browser Tab):**
  - Scheduled datacenter probes measure 30-day uptime ticks, p50/p95 latency, JSON-RPC contracts, and bridge framing.
  - Every target page and `/verified/submit` includes a **zero-key in-browser probe** that compares **Datacenter Probe** vs. **Your Browser Tab** side by side.
- **Zero-Key Instant Observatory + Native MVP 0.3 Neuro-SAN Assistant (`#agent-app`):**
  - Any visitor or judge can run instant CORS, blocker, comparison, and drift queries directly on `/verified/` and `/verified/agents` with zero API key, or connect Mozilla Otari / OpenRouter / BYOK to drive the 3-agent HOCON network (`verified_concierge`, `protocol_diagnostician`, `registry_composer`) backed by our CORS-open `/api/verified/mcp` server (`search_verified`, `get_verified_target`, `check_target_drift`, `check_policy_drift`, `compare_verified_targets`).
- **Drop-In Community Circuit Breaker (`/verified/preflight.js`):**
  - A 1-import CORS-enabled ESM module (`preflightPeer()`) and `<knot-verified-status>` Web Component that any Open Agentic Website can embed to gate peer calls on live verdict, CORS readiness, `closed` peer policy, and pinned `policyHash`.
- **Self-Serve PR Commons (`Proof-of-Probe` CI), Automated Upstream Sync, & Strict Neutrality:**
  - Zero product upsells, zero numeric composite scores, zero LLM judges, and zero popularity ranking; Knot's own MCP server (`knot`) is marked `unverifiable (auth_required)` by the exact same rules.
  - A daily GitHub Actions sync engine (`sync-upstream-directory.yml`) also parses Cognizant's `docs/agentic_websites.md` so newly added sites are probed automatically via Proof-of-Probe PRs.

---

## How Knot Verified Complements Static Checkers
We built Knot Verified to complement static manifest pinners and directory crawlers like **Pinned** and **Gatehouse**:
- Static checkers verify published `.network.json` manifests at rest and hash local files.
- **Knot Verified** adds continuous runtime wire telemetry across **both** the MCP ecosystem and Open Agentic Websites: Streamable HTTP JSON-RPC + negative fuzzing (`L2.bad_input`), foreign-origin browser `OPTIONS` CORS preflights (`B0`), iframe bridge framing checks (`W2`), `policyHash` drift history, dual-vantage browser diffs, and a drop-in `/verified/preflight.js` circuit breaker.

---

## How We Built It (Criteria Alignment)

### Technological Implementation
- **Deterministic Probe & Policy Engine (`@connectknot/verified`, Apache-2.0):** SSRF-safe DNS-rebinding-protected HTTP guard, Docker-sandboxed `stdio` execution, schema-driven safe + negative `bad_input` fuzzing, `W0–W2` Open Agentic Web checks, `B0` CORS preflights, `policy-drift.ts`, NANDA `AgentFacts` SHA-256 receipts, and automated neutrality firewall tests.
- **MVP Profile 0.3 Conformance:** Validated cleanly with Cognizant's `build_network.mjs --check` and bidirectional `check_partner.mjs` between `connectknot.com/verified` and `knot-verified-concierge.pages.dev`.

### Design
- Clean editorial paper-and-ink UI with zero product upsell CTAs, clickable Downdetector incident chips, honest run-history heartbeat ticks (`n=runs`), keyboard-accessible `ⓘ` tooltips, accessible SVG badges with date and word verdict, zero-key instant queries alongside Otari/BYOK chat, and a 2-click self-serve PR workbench.

### Potential Impact
- **Bootstrapped Coverage + Real Ecosystem Findings:** Seeded with 52 MCP servers (30 major vendor anchors + 20 keyless tools and official reference servers from `registry.modelcontextprotocol.io/v0`, Knot's own server, and `knot-verified-mcp`) and all 83 Open Agentic Websites (`135` total). Live sweeps immediately surfaced 4 degraded Open Agentic Websites (`W1/W2`), 2 HTTP-402 dead sites, 2 MCP servers failing negative schema fuzzing (`L2.bad_input`), 3 open peer delegation policies, and 15 remote targets explicitly blocking browser CORS preflights (`99` of `135` allow browser CORS; `21` are `stdio`).
- **Shared Community Building Blocks:** Apache-2.0 probe CLI, GitHub Actions `Proof-of-Probe` & upstream auto-sync workflows, CORS-open MCP server, NANDA `AgentFacts` receipts, and zero-dependency `/verified/preflight.js` circuit breaker.

---

## Built With
TypeScript, Node.js, Open Agentic Web MVP 0.3 Runtime, Neuro SAN HOCON, Mozilla Otari, NANDA AgentFacts, Model Context Protocol (MCP), GitHub Actions, Cloudflare Pages, PostgreSQL.

## Public Links
- Live Observatory: `https://connectknot.com/verified`
- Agentic Websites Observatory: `https://connectknot.com/verified/agents`
- Wire & Policy Report: `https://connectknot.com/verified/report`
- Live Browser Tester & PR Builder: `https://connectknot.com/verified/submit`
- Drop-in Preflight ESM Helper: `https://connectknot.com/verified/preflight.js`
- Open-Source Repository: `https://github.com/ConnectKnot/knot-verified`
- Proof-of-Probe Self-Serve PRs (all verified & merged): `#1` (`https://github.com/ConnectKnot/knot-verified/pull/1`), `#2` (`https://github.com/ConnectKnot/knot-verified/pull/2`), `#3` (`https://github.com/ConnectKnot/knot-verified/pull/3`), and `#4` (`https://github.com/ConnectKnot/knot-verified/pull/4`)
- Upstream `cognizant-ai-labs/agentic-web` PR (merged `d1a93f3`): `https://github.com/cognizant-ai-labs/agentic-web/pull/150`
- Second-Origin Partner Demo: `https://knot-verified-concierge.pages.dev`
- Demo Video: `<YOUTUBE_URL>`
