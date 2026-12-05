# Open Agentic Web Ecosystem Launch & PR Checklist

## 1. Ready-to-Open PR Row for `cognizant-ai-labs/agentic-web/docs/agentic_websites.md`

Target file: `https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md`

Append this row to the Markdown table (verify URLs are live in production before opening the PR):

```markdown
|https://connectknot.com/verified/|Knot Verified| Neutral runtime observatory and self-serve pull-request registry for MCP servers and Open Agentic Websites (MVP Profile 0.3): runs scheduled datacenter sweeps and zero-key live browser probes (CORS preflight, JSON-RPC and manifest contracts, bad-input fuzzing, bridge framing and 30-day hash drift) across 51 MCP servers and 81 Open Agentic Websites, exports SHA-256 NANDA AgentFacts JSON receipts, and stages pre-filled registry PRs after visitor confirmation. Callable by any peer via its action bridge (three read-only discovery actions, `callerOrigins: ["*"]`) and public CORS `/api/verified/mcp` endpoint. Open source (Apache-2.0): https://github.com/ConnectKnot/knot-verified| JustinRWong | [Link](https://connectknot.com/verified/knot_verified.network.json) |
```

And second-origin demo row (`https://github.com/cognizant-ai-labs/agentic-web/pull/150`):

```markdown
|https://knot-verified-concierge.pages.dev/|Resilient Open Web Concierge| Second-origin Open Agentic Website that queries Knot Verified across origins after a Consent Card to route around dead or CORS-blocked endpoints before recording a confirmed SHA-256 routing receipt. Callable by peers through its read-only `get_router_state` bridge action (`callerOrigins: ["*"]`). Open source (Apache-2.0): https://github.com/ConnectKnot/knot-verified/tree/main/examples/resilient-concierge| JustinRWong | [Link](https://knot-verified-concierge.pages.dev/resilient_concierge.network.json) |
```

---

## 2. 38-Day Execution Timeline (Dec 4, 2026 -> Jan 11, 2027 8:00 AM PST)

1. **Publish `ConnectKnot/knot-verified` Public Repo:**
   - Create public repo `https://github.com/ConnectKnot/knot-verified` (Apache-2.0).
   - Run:
     ```bash
     KNOT_VERIFIED_PUBLIC_REMOTE=git@github.com:ConnectKnot/knot-verified.git \
       bash scripts/sync-knot-verified-public.sh --push
     ```
2. **Deploy Monorepo Changes (DB Migration `0034`, API Server, Cloudflare Pages `/verified`):**
   - Run migration `0034_verified_open_web.sql` against staging then production Postgres.
   - Sync targets via `POST /api/verified/sync-registry` (with `VERIFIED_INGEST_TOKEN`).
   - Run the probe runner sweep across all 131 targets (`51 mcp` + `80 agentic_web`) every 6h (`--kind l0`) / 24h (`--kind full`) so `connectknot.com/verified/report` accumulates real 30-day telemetry ahead of judging!
   - Rebuild and deploy the frontend (`artifacts/knot`) so `/verified/*` and `_headers` CORS rules are live on `https://connectknot.com/verified/`.
3. **Deploy Second-Origin Demo (`examples/resilient-concierge`)** to a separate Cloudflare Pages project (`https://knot-verified-concierge.pages.dev`) and run:
   ```bash
   node vendor/agentify-website/scripts/check_partner.mjs https://connectknot.com/verified/knot_verified --origin https://knot-verified-concierge.pages.dev
   node vendor/agentify-website/scripts/check_partner.mjs https://knot-verified-concierge.pages.dev/resilient_concierge --origin https://connectknot.com
   ```
4. **Open PRs & Community Proof:**
   - Open PR to `cognizant-ai-labs/agentic-web` adding `Knot Verified`.
   - Open 2 real self-serve PRs on `ConnectKnot/knot-verified` (and invite 5+ external MCP/Agentic Web authors to open PRs and embed `/verified/badge/<slug>.svg` badges) so judges see live Proof-of-Probe CI comments and external adoption before January 11.
5. **Final Official Check & Submit (by Jan 10, 2027):**
   - Run Cognizant's final deadline compliance script once released in `cognizant-ai-labs/agentic-web`.
   - Record the `<2-min` YouTube video following `VIDEO_SCRIPT_1M45S.md` and submit `DEVPOST_SUBMISSION.md` on `cognizant-agenticweb.devpost.com` before **January 11, 2027, 8:00 AM PST**.
