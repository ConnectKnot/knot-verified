# Knot Verified: 1m52s Demo Video Script (< 2:00 Hard Limit)

**Note on Devpost Rules:** Devpost requires entrant-narrated audio (not AI-generated voiceover). No camera or face is required. Record each of the 4 short clips casually (`10s–24s` each) and stitch onto `knot-verified-demo-1080p.mp4`.

**Preparation before recording (handled by `knot-verified-demo-1080p.mp4`):**
- `0:00–0:30`: Live `connectknot.com/verified/` (51 MCP servers) -> `/verified/agents` (81 Open Agentic Websites) -> `/verified/report` (`132` targets total)
- `0:30–1:02`: Zero-key browser probe on `connectknot.com/verified/submit` -> live `ConnectKnot/knot-verified#2` Proof-of-Probe PR comment
- `1:02–1:37`: Second-origin partner demo `https://knot-verified-concierge.pages.dev/` + cross-origin preflight + confirmation dialog + SHA-256 routing receipt
- `1:37–1:52`: `connectknot.com/verified/agentfacts/context7.json` (NANDA `AgentFacts`) -> `github.com/ConnectKnot/knot-verified` Apache-2.0 repo

---

### Clip 1 (`0:00–0:30`, ~24s spoken) | Problem Stakes, 51 MCP Provenance, & Live Failures
> **[Visual]** `/verified/` -> `/verified/agents` -> `/verified/report` (`51` MCP: `25 alive, 24 unverifiable, 2 degraded`; `81` Open Agentic Websites: `75 alive, 4 degraded, 2 dead`; `96/132` CORS ready).
> **[Narration]**
> "Hi, I'm Justin. On the Open Agentic Web, browser agents call tools and peer websites directly. When a static manifest goes stale or misses a browser CORS header, the whole workflow stalls and wastes user tokens. So I built Knot Verified, an open-source runtime observatory. We seeded it with 51 MCP servers from the official MCP Registry (30 major vendor anchors plus 20 keyless tools and reference servers, alongside Knot's own server) and all 81 Open Agentic Websites. Today's live sweep already caught 6 broken or HTTP-402 dead agentic sites, 2 MCP servers failing negative input checks, and 36 endpoints blocking browser CORS."

### Clip 2 (`0:30–1:02`, ~19s spoken) | Zero-Key Browser Probe & Proof-of-Probe PRs
> **[Visual]** `/verified/submit` live probe on `https://api.connectknot.com/api/verified/mcp` -> `ConnectKnot/knot-verified#2` Proof-of-Probe bot comment.
> **[Narration]**
> "On `/verified/submit`, anyone can test a URL right in their browser with no API key, then open a single-file GitHub pull request. Our Proof-of-Probe Action runs deterministic checks on the PR, marks OAuth-gated servers `unverifiable` instead of failing them, and bans LLM judges or paid rankings so trust stays neutral."

### Clip 3 (`1:02–1:37`, ~20s spoken) | Cross-Origin Circuit Breaker (`knot-verified-concierge.pages.dev`)
> **[Visual]** Second-origin `knot-verified-concierge.pages.dev` cross-origin preflight check -> confirmation dialog -> SHA-256 routing receipt.
> **[Narration]**
> "Because Knot Verified is itself a conforming Open Agentic Website, peer sites can query it before calling another origin. Here on a separate domain, Resilient Concierge checks Knot Verified across origins, skips dead or CORS-blocked peers, and asks for confirmation before sealing a SHA-256 routing receipt."

### Clip 4 (`1:37–1:52`, ~10s spoken) | Open Ecosystem Close
> **[Visual]** `/verified/agentfacts/context7.json` -> `https://github.com/ConnectKnot/knot-verified`.
> **[Narration]**
> "Every listing exports 30-day raw runs, NANDA AgentFacts receipts, and a public CORS MCP endpoint, all Apache-2.0 open source at `connectknot.com/verified`."
