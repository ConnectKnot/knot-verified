# Knot Verified: 1m45s Demo Video Script (< 2:00 Hard Limit)

**Preparation before recording:**
- Open 4 browser tabs:
  1. `https://connectknot.com/verified/report` (Empirical Telemetry Report)
  2. `https://connectknot.com/verified/submit` (Zero-Key Live Browser Tester)
  3. GitHub `ConnectKnot/knot-verified` open PR showing the `Proof-of-Probe` bot comment
  4. Second-origin partner demo (`https://knot-verified-concierge.pages.dev`) with Mozilla Otari / BYOK key configured in AI model settings (and `https://connectknot.com/verified/agent-manifest.json` ready to show).

---

### 0:00 – 0:20 | The Blind Spot (Tab 1: `/verified` & `/verified/report`)
> **[Visual]** Show `/verified` index -> click `/verified/agents` -> click `/verified/report`.
> **[Narration]**
> "Today's MCP registries and agent linters only inspect static JSON files. That leaves three real failures invisible: endpoints that pass CLI checks yet block browser agents on CORS, hung `action-bridge.html` frames, and silent schema drift. Meet **Knot Verified**: an open-source, self-serve observatory measuring both MCP servers and Open Agentic Websites every day with zero LLM bias and zero sponsored rankings."

### 0:20 – 0:55 | Zero-Key Browser Probe & Proof-of-Probe PR (Tab 2 -> Tab 3)
> **[Visual]** On `/verified/submit`, paste an Open Agentic Website or CORS-enabled MCP URL (`https://api.connectknot.com/api/verified/mcp`), click **Run live browser check**. Watch `L0–L1` / `W0–W2` pass in <2 seconds and `registry/.../*.json` preview appear. Click **Open pull request on GitHub** -> switch to Tab 3 showing an actual GitHub PR with the `Proof-of-Probe` bot comment (`Verdict: alive`, latency, Browser CORS, full check table).
> **[Narration]**
> "Every listing enters through a public pull request. Anyone can paste their URL right in the browser with no API key required to run a live Browser-Vantage check. Clicking **Open pull request on GitHub** pre-fills a single target JSON file. Our Proof-of-Probe GitHub Action validates SSRF rules, executes the deterministic probe live, and posts the raw check transcript on the PR. OAuth-gated endpoints are honestly marked `unverifiable`, never failed, and disputes can only trigger a fresh automated re-probe."

### 0:55 – 1:30 | Second-Origin Composition + Live Failover (Tab 4: `Resilient Open Web Concierge`)
> **[Visual]** On the second-origin `Resilient Open Web Concierge` page, show the 3 candidate targets (`legacy-cli-docs`, `stale-unpinned-peer`, `context7`). In the browser agent chat (running on Mozilla Otari / BYOK), type: *"Check Knot Verified for our candidates and record a routing receipt for the healthy CORS-ready one."*
> **[Visual]** Pause 2 seconds on the **Consent Card** asking permission to call `connectknot.com/verified`. Click **Allow**. Show Knot Verified replying over cross-origin `action-bridge.html` with `context7`'s real 30-day uptime and browser CORS status, then confirm the `<dialog>` to record the SHA-256 routing receipt on the page.
> **[Narration]**
> "Because Knot Verified is itself a conforming MVP 0.3 Open Agentic Website, other agentic sites can use it as a live circuit breaker. Here, a separate-origin concierge asks Knot Verified across origins after an explicit Consent Card, avoids spending user tokens on a dead or CORS-blocked peer, and locks a verified SHA-256 routing receipt."

### 1:30 – 1:45 | Architecture & Open Ecosystem Close
> **[Visual]** Briefly show `/verified/agentfacts/context7.json` (NANDA `AgentFacts`) and the `ConnectKnot/knot-verified` Apache-2.0 repo.
> **[Narration]**
> "Every listing exports raw 30-day runs, NANDA-compatible `AgentFacts` receipts, and a CORS Streamable HTTP MCP endpoint. Knot Verified turns empirical trust on the Open Agentic Web into a public commons. Check it out at `connectknot.com/verified`."
