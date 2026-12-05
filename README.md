# Knot Verified

**Open-source agentic uptime and wire-policy observatory ("Downdetector for Agentic Traffic") covering MCP servers and Open Agentic Websites.**

Live observatory: [connectknot.com/verified](https://connectknot.com/verified)

---

## Why HTTP 200 Is No Longer Enough

On the open agentic web, a website or API can return `HTTP 200` to human browsers while silently failing or weakening safety boundaries for visiting AI agents:

- **Datacenter vs. browser CORS cliffs (`B0` / `W0`):** An endpoint answers cleanly from Node or curl, yet fails inside a visitor's browser tab because `Access-Control-Allow-Origin` or `Access-Control-Expose-Headers: Mcp-Session-Id` is missing.
- **Blocked action bridges (`W2`):** `agent-manifest.json` looks valid on disk, while `X-Frame-Options` or `frame-ancestors` prevents `action-bridge.html` from mounting cross-origin.
- **Silent policy & schema drift (`policyHash` / `L2`):** Peer allowlists widen from `closed` to `open`, endpoints accept invalid tool inputs (`L2.bad_input`), HTTP `402` payment walls appear behind live URLs, or tool graphs mutate without version bumps.
- **Biased or hand-curated directories:** Most registries rank by GitHub stars, upvotes, or paid placement instead of reproducible wire evidence.

## How Knot Verified Complements Static Checkers

Great tools in the Open Agentic Web ecosystem such as [Pinned](https://kaushik-srinivasan.github.io/pinned/) and [Gatehouse](https://zuhairhalawa.github.io/gatehouse/) audit published static files at rest and lockfile hashes. Knot Verified provides the **runtime wire and policy layer** alongside them:

| Capability | Static manifest crawlers | Knot Verified Observatory |
|---|---|---|
| Published `.network.json` file linting & SHA-256 pinfiles | Primary focus | Checked (`W1.network_resolved`, `toolsHash`) |
| Live Streamable HTTP MCP JSON-RPC + negative input fuzzing (`L0–L2`) | Not covered | Every sweep (`L2.call_ok`, `L2.bad_input`, `L2.output_schema`) |
| Foreign-origin browser `OPTIONS` CORS preflight & `Mcp-Session-Id` exposure | Partial / none | Measured across every remote MCP + Agentic Web target (`B0`/`W0`) |
| Hidden-frame bridge reachability (`X-Frame-Options` / `CSP` headers) | Not covered | Probed live (`W2.bridge_reachable`) |
| Wire & runtime policy posture hash + 30-day drift timeline | Static files only | Continuous `policyHash` & `check_policy_drift` MCP tool |
| Dual-vantage diff (Datacenter probe vs. visitor's own browser tab) | Not covered | One click on every target page + `/verified/submit` |
| Unified coverage across MCP servers & Open Agentic Websites | Open Agentic Web only | Both surfaces (`52` MCP + `83` Agentic Web = `135` targets, auto-synced daily) |

---

## Constitutional Neutrality

1. **Measured facts only:** Verdicts (`alive`, `degraded`, `dead`, `unverifiable`) are derived mechanically from deterministic checks. No LLM judges, no user reviews, no star weighting, and no numeric composite scores.
2. **Unverifiable is not failure:** Targets gated by OAuth or private credentials are marked `unverifiable`, never scored down.
3. **Equal rules:** Knot's own MCP server (`registry/mcp/knot.json`) is marked `unverifiable (auth_required)` by the exact same probe that measures Stripe, Notion, GitHub, and every community Open Agentic Website.
4. **Append-only dispute protocol:** Nothing is edited by hand. Disputes re-run the deterministic probe (`reprobe-dispute.yml`) and publish the fresh wire transcript.

---

## Use Knot Verified in Your Open Agentic Website (3 Lines)

Import our zero-dependency CORS-enabled ES module or drop in the Web Component before dispatching cross-origin calls:

```html
<knot-verified-status slug="context7" surface="mcp"></knot-verified-status>
<script type="module">
  import { preflightPeer } from "https://connectknot.com/verified/preflight.js";

  const check = await preflightPeer("context7", {
    requireAlive: true,
    requireBrowserCors: true,
    disallowOpenPeerPolicy: true,
  });
  if (!check.ok) throw new Error(`Peer skipped: ${check.reason}`);
</script>
```

---

## Repository Layout

| Path | Purpose |
|---|---|
| `registry/mcp/*.json` | Self-serve MCP server target definitions |
| `registry/agents/*.json` | Self-serve Open Agentic Website definitions (MVP Profile 0.3) |
| `registry/index.json` | Validated deterministic index consumed by `connectknot.com/verified` |
| `packages/probe/` | Standalone Apache-2.0 `@connectknot/verified` probe, `W0-W2` / `L0-L2` / `B0` checks, `policy-drift`, `AgentFacts` emitter and static site generator |
| `examples/resilient-concierge/` | Second-origin Open Agentic Website (`knot-verified-concierge.pages.dev`) using `preflight.js` and cross-origin agent composition |
| `.github/workflows/` | Automated Proof-of-Probe CI (`verify-pr.yml`), daily upstream directory discovery (`sync-upstream-directory.yml`), post-merge sync (`sync-on-merge.yml`) and dispute re-probes (`reprobe-dispute.yml`) |

---

## Add Your MCP Server or Open Agentic Website in 60 Seconds

### Option A: Zero-CLI Browser Workbench
1. Open [connectknot.com/verified/submit](https://connectknot.com/verified/submit).
2. Paste your `https://` MCP server URL or Open Agentic Website URL and click **Run live browser check**.
3. Click **Open pull request on GitHub** to pre-fill `registry/{mcp,agents}/<slug>.json`.

### Option B: Pull Request via Git / CLI
1. Add one file under `registry/mcp/<slug>.json` or `registry/agents/<slug>.json` matching `schema/target.schema.json`.
2. Run validation and a local probe:
   ```bash
   node scripts/build-registry-index.mjs
   npm --prefix packages/probe install
   npm run probe:target -- registry/mcp/<slug>.json
   ```
3. Open a pull request. `Proof-of-Probe` CI probes your live endpoint and posts the raw check report directly on your PR.

---

## Run Tests and Local Multi-Origin Demo

```bash
npm --prefix packages/probe install
npm run typecheck
npm test
npm run demo:check
```

Licensed under the [Apache License 2.0](LICENSE).
