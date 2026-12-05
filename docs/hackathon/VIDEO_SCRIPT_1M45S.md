# Knot Verified: 1m50s Demo Video Script (< 2:00 Hard Limit)

**Note on Devpost Rules:** Devpost requires entrant-narrated audio (not AI-generated voiceover). No camera or face is required. Record each of the 4 short clips in our local Teleprompter Studio (`http://127.0.0.1:4321`) and stitch onto the `110.0s` `1920x1080` screen recording.

**Visual timeline (`110.0s` exact, `20 fps`):**
- `0:00–0:30`: `/verified/` incident chips & run heartbeats (52 MCP servers, including `knot` marked `unverifiable`) -> `/verified/agents` (83 Open Agentic Websites) -> `/verified/report` wire & policy posture breakdown
- `0:30–1:02`: Click into `context7` -> click **`Check live from my browser`** side-by-side Datacenter vs. Browser Tab diff -> **Wire and policy posture** (`policyHash`) -> **Zero-key instant query bar** (`#kv-instant-bar`)
- `1:02–1:34`: `/verified/submit` live browser probe -> `ConnectKnot/knot-verified#3` `Proof-of-Probe` bot comment -> second-origin `knot-verified-concierge.pages.dev` using `preflight.js` + Consent Card + SHA-256 routing receipt
- `1:34–1:50`: `/verified/agentfacts/context7.json` -> `github.com/ConnectKnot/knot-verified` Apache-2.0 repo

---

### Clip 1 (`0:00–0:30`, ~24s spoken) | Why "Agentic Downdetector + Policy Observatory" Must Exist
> **[Narration]**
> "Hi, I'm Justin. On the open agentic web, returning HTTP 200 to humans isn't enough anymore. An endpoint can look up in curl while silently breaking browser agents on missing CORS headers, blocked iframe bridges, HTTP 402 walls, or widened peer policies. So I built Knot Verified, an open-source uptime and wire-policy observatory across 52 MCP servers from the official MCP Registry and all 83 Open Agentic Websites. Even Knot's own server is marked `unverifiable` by the exact same neutral probe."

### Clip 2 (`0:30–1:02`, ~21s spoken) | Policy Hash, Dual-Vantage Diff & Zero-Key UX
> **[Narration]**
> "While static tools lint files at rest, Knot Verified probes live wire behavior. Every listing tracks a deterministic `policyHash`, 30-day policy and schema drift, and a live side-by-side comparison between our datacenter probe and your own browser tab right in the page. Visitors and peer agents can also query live CORS readiness and policy blockers right here with zero API key, or connect Mozilla Otari for full Neuro SAN multi-agent synthesis."

### Clip 3 (`1:02–1:34`, ~21s spoken) | Self-Serve PRs & Drop-In `preflight.js` Circuit Breaker
> **[Narration]**
> "Anyone can test a public URL in the browser and open a single-file pull request, where our Proof-of-Probe GitHub Action verifies it live with zero LLM judges or popularity scores. And any Open Agentic Website can import our three-line `preflight.js` module, shown here on a second domain, Resilient Concierge, to check live verdict, CORS headers, and policy hashes after a Consent Card before dispatching user tokens."

### Clip 4 (`1:34–1:50`, ~10s spoken) | Open Ecosystem Close
> **[Narration]**
> "Every target exports 30-day raw runs, NANDA AgentFacts receipts, and a CORS-open MCP endpoint, all Apache-2.0 open source at `connectknot.com/verified`."
