const CANDIDATES = [
  {
    slug: "legacy-cli-docs",
    surface: "mcp",
    endpoint: "https://cli-only-docs.example/mcp",
    note: "Responds from CLI/datacenter, blocks browser CORS preflights",
  },
  {
    slug: "stale-unpinned-peer",
    surface: "agentic_web",
    endpoint: "https://stale-peer.example/agent-manifest.json",
    note: "Timed out or failed W0 manifest check on recent runs",
  },
  {
    slug: "context7",
    surface: "mcp",
    endpoint: "https://mcp.context7.com/mcp",
    note: "Live streamable HTTP MCP endpoint with browser CORS enabled",
  },
];

class ConciergePage {
  constructor() {
    this.version = 1;
    this.candidates = CANDIDATES;
    this.latestReceipt = null;
  }

  getState() {
    const link = typeof document !== "undefined" ? document.querySelector("#knot-verified-link")?.href : null;
    return {
      version: this.version,
      candidates: structuredClone(this.candidates),
      latestReceipt: this.latestReceipt ? structuredClone(this.latestReceipt) : null,
      partnerLink: link || "https://connectknot.com/verified",
    };
  }

  simulateCandidates() {
    return {
      candidates: structuredClone(this.candidates),
      instruction: "Ask Knot Verified across origins before selecting a peer.",
    };
  }

  checkRoutingReceipt(args) {
    if (!args || typeof args !== "object") return { ok: false, reason: "Missing arguments" };
    if (args.expectedVersion !== this.version) {
      return { ok: false, reason: `State changed (version ${this.version}). Call website_get_router_state first.` };
    }
    const slug = String(args.slug || "").trim();
    if (!slug) return { ok: false, reason: "slug is required", field: "slug" };
    const rationale = String(args.rationale || "").trim();
    if (!rationale) return { ok: false, reason: "rationale is required", field: "rationale" };
    return { ok: true, slug, rationale };
  }

  async recordRoutingReceipt(args) {
    const check = this.checkRoutingReceipt(args);
    if (!check.ok) return check;
    this.version += 1;
    const policyHash = typeof args.policyHash === "string" && args.policyHash.trim() ? args.policyHash.trim() : null;
    const raw = JSON.stringify({ slug: check.slug, rationale: check.rationale, policyHash, at: new Date().toISOString() });
    let digest = "sha256-local";
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
      digest = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    this.latestReceipt = {
      version: this.version,
      selectedSlug: check.slug,
      rationale: check.rationale,
      ...(policyHash ? { policyHash } : {}),
      sha256: digest,
      recordedAt: new Date().toISOString(),
    };
    if (typeof document !== "undefined") {
      const pre = document.getElementById("latest-receipt");
      if (pre) pre.textContent = JSON.stringify(this.latestReceipt, null, 2);
    }
    return { ok: true, receipt: structuredClone(this.latestReceipt) };
  }

  mount() {
    if (typeof document === "undefined") return;
    const tbody = document.getElementById("candidate-rows");
    if (tbody) {
      tbody.innerHTML = this.candidates
        .map((c) => `<tr><td><code>${c.slug}</code></td><td>${c.surface}</td><td><code>${c.endpoint}</code></td><td>${c.note}</td></tr>`)
        .join("");
    }
    const btn = document.getElementById("run-local-preflight");
    const status = document.getElementById("local-preflight-status");
    if (btn && status) {
      btn.addEventListener("click", async () => {
        status.textContent = "Querying Knot Verified wire and policy snapshot...";
        try {
          let preflight;
          try {
            const mod = await import("https://connectknot.com/verified/preflight.js");
            preflight = await mod.preflightPeer("context7", {
              baseUrl: "https://connectknot.com/verified/",
              surface: "mcp",
              requireAlive: true,
              requireBrowserCors: true,
            });
          } catch {
            const res = await fetch("https://connectknot.com/verified/servers.json", { mode: "cors" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const snap = await res.json();
            const match = (snap.servers || []).find((s) => s.slug === "context7");
            if (match) {
              const corsOk = Boolean(match.current?.facts?.browserCors?.preflightAllowed);
              const verdict = match.current?.verdict || "listed";
              preflight = {
                ok: verdict === "alive" && corsOk,
                slug: match.slug,
                verdict,
                browserCorsOk: corsOk,
                policyHash: match.policy?.hash || null,
                uptime30d: match.l3?.uptime?.["30d"] ?? null,
              };
            }
          }
          if (preflight) {
            const policyPart = preflight.policyHash ? `, policyHash: ${preflight.policyHash}` : "";
            status.textContent = `Context7 preflight ${preflight.ok ? "PASSED" : "BLOCKED"}: verdict=${preflight.verdict}, cors=${preflight.browserCorsOk}${policyPart}`;
          } else {
            status.textContent = "Loaded Knot Verified public catalog.";
          }
        } catch (err) {
          status.textContent = `Could not reach remote catalog in preview (${err.message}). Local candidates remain listed above.`;
        }
      });
    }
  }
}

export const App = { page: new ConciergePage() };
if (typeof document !== "undefined") {
  App.page.mount();
}
