# Knot Verified

**Neutral, reproducible runtime telemetry and self-serve pull-request registry for MCP servers and Open Agentic Websites.**

Live observatory: [connectknot.com/verified](https://connectknot.com/verified)

---

## Why Knot Verified Exists

Static registries and manifest linters validate JSON at rest. In production, browser agents and MCP clients fail on runtime realities static checks miss:

- **Broken CORS preflights (`B0` / `W0`):** An MCP endpoint answers from a CLI or datacenter node, yet fails in browser agents because `Access-Control-Allow-Origin` or `Access-Control-Expose-Headers: Mcp-Session-Id` is missing.
- **Hung bridges and silent contract failures (`L1–L2` / `W1–W2`):** An endpoint accepts TCP connections, then returns malformed JSON-RPC envelopes, fails bad-input validation, or blocks `action-bridge.html` cross-origin framing via `X-Frame-Options`.
- **Silent capability drift (`L3`):** Tools, schemas, or agent instructions mutate over time without a version bump.
- **Opaque curation:** Most directories rely on manual allowlists, stars, or sponsored rankings.

## Constitutional Neutrality

1. **Measured facts only:** Verdicts (`alive`, `degraded`, `dead`, `unverifiable`) are derived mechanically from deterministic checks. No LLM judges, no user reviews, no star weighting, and no composite numeric score.
2. **Unverifiable is not failure:** Targets gated by OAuth or private credentials are marked `unverifiable`, never scored down.
3. **Append-only dispute protocol:** Nothing is edited by hand. Disputes re-run the deterministic probe (`reprobe-dispute.yml`) and publish the fresh wire transcript.
4. **Equal rules:** Knot's own MCP server (`registry/mcp/knot.json`) and Knot Verified's own Open Agentic Website (`registry/agents/knot-verified.json`) are measured by the exact same code and rules.

---

## Repository Layout

| Path | Purpose |
|---|---|
| `registry/mcp/*.json` | Self-serve MCP server target definitions |
| `registry/agents/*.json` | Self-serve Open Agentic Website definitions (MVP Profile 0.3) |
| `registry/index.json` | Validated deterministic index consumed by `connectknot.com/verified` |
| `packages/probe/` | Standalone Apache-2.0 `@connectknot/verified` probe, `W0-W2` / `L0-L2` / `B0` checks, `AgentFacts` emitter and static generator |
| `examples/resilient-concierge/` | Second-origin Open Agentic Website (`knot-verified-concierge.pages.dev`) demonstrating cross-origin pre-flight routing via Knot Verified |
| `.github/workflows/` | Automated Proof-of-Probe CI (`verify-pr.yml`), post-merge sync (`sync-on-merge.yml`) and self-serve dispute re-probes (`reprobe-dispute.yml`) |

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
