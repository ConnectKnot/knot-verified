import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { HttpMcpClient } from "../client/http";
import { clip } from "../client/types";
import type { AgenticWebFacts } from "../l4";
import { ProbeNetError, readBody, safeRequest, type SafeRequestOptions } from "../net/guard";
import { PROBE_VERSION, type CheckResult } from "../types";
import type { BrowserCorsFacts } from "./b0";
import { runL0 } from "./l0";
import { runL1 } from "./l1";

const ORIGIN = "https://connectknot.com";
const CONNECT_FAILURES = new Set([
  "dns_failed", "connection_refused", "connection_reset", "timeout", "network_error",
  "enetunreach", "ehostunreach", "etimedout", "blocked_address", "scheme_not_allowed",
]);

interface FetchJsonResult {
  url: string;
  ms: number;
  httpStatus?: number;
  allowOrigin: string | null;
  corsOk: boolean;
  tls?: { protocol: string | null; validTo?: string; authorized: boolean };
  authChallenge?: string;
  raw?: string;
  json?: Record<string, unknown>;
  netError?: { code: string; message: string };
}

function headerStr(headers: Record<string, unknown>, name: string): string | null {
  const v = headers[name.toLowerCase()];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return null;
}

async function fetchPublicJson(url: string, net?: SafeRequestOptions, timeoutMs = 10_000): Promise<FetchJsonResult> {
  const t0 = performance.now();
  try {
    const res = await safeRequest(url, {
      ...net,
      method: "GET",
      headers: {
        origin: ORIGIN,
        accept: "application/json",
        "user-agent": `KnotVerifiedProbe/${PROBE_VERSION} (+https://connectknot.com/verified)`,
      },
      timeoutMs,
    });
    const allowOrigin = headerStr(res.headers as Record<string, unknown>, "access-control-allow-origin");
    const corsOk = allowOrigin === "*" || allowOrigin === ORIGIN;
    const authChallenge = res.status === 401 || res.status === 403 ? headerStr(res.headers as Record<string, unknown>, "www-authenticate") ?? undefined : undefined;
    const text = (await readBody(res, 1_500_000)).toString("utf8");
    let json: Record<string, unknown> | undefined;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
    } catch { /* non-JSON body */ }
    return {
      url,
      ms: Math.round(performance.now() - t0),
      httpStatus: res.status,
      allowOrigin,
      corsOk,
      tls: res.tls,
      authChallenge,
      raw: clip(text),
      json,
    };
  } catch (e) {
    const err = e instanceof ProbeNetError ? e : new ProbeNetError("network_error", (e as Error).message);
    return {
      url,
      ms: Math.round(performance.now() - t0),
      allowOrigin: null,
      corsOk: false,
      netError: { code: err.code, message: err.message },
    };
  }
}

export function resolveManifestUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/\/agent-manifest\.json(?:[?#].*)?$/.test(trimmed)) return trimmed;
  if (/\.json(?:[?#].*)?$/.test(trimmed)) return new URL("./agent-manifest.json", trimmed).toString();
  return `${trimmed.replace(/\/+$/, "")}/agent-manifest.json`;
}

export interface W0Outcome {
  ok: boolean;
  authRequired: boolean;
  authChallenge?: string;
  manifestUrl: string;
  manifest?: Record<string, unknown>;
  checks: CheckResult[];
  fetchMs: number;
  tls?: { protocol: string | null; validTo?: string; authorized: boolean };
  browserCors: BrowserCorsFacts;
}

/** One W0 attempt: fetch agent-manifest.json and verify HTTPS + CORS headers. */
export async function runW0(manifestUrl: string, opts: { net?: SafeRequestOptions; timeoutMs?: number } = {}): Promise<W0Outcome> {
  const res = await fetchPublicJson(manifestUrl, opts.net, opts.timeoutMs ?? 10_000);
  const net = res.netError;
  const reachableFail = !!net && CONNECT_FAILURES.has(net.code);
  const tlsApplies = opts.net?.allowHttp ? manifestUrl.startsWith("https:") : true;
  const tlsFail = net?.code === "tls_failed";
  const authRequired = res.httpStatus === 401 || res.httpStatus === 403;

  const checks: CheckResult[] = [
    {
      id: "W0.reachable",
      status: reachableFail ? "fail" : "pass",
      durationMs: res.ms,
      detail: net ? `${net.code}: ${net.message}` : `http ${res.httpStatus}`,
    },
    {
      id: "W0.tls",
      status: !tlsApplies ? "skipped" : tlsFail ? "fail" : reachableFail ? "skipped" : "pass",
      detail: tlsFail ? net!.message : undefined,
    },
  ];

  const networks = res.json?.networks;
  const manifestOk = !authRequired && res.httpStatus === 200 && Array.isArray(networks) && networks.length > 0;
  const baseEvidence = { httpStatus: res.httpStatus, allowOrigin: res.allowOrigin, raw: res.raw };

  if (authRequired) {
    checks.push(
      { id: "W0.manifest_json", status: "skipped", durationMs: res.ms, detail: `auth_required: ${clip(res.authChallenge ?? "", 300)}`, evidence: baseEvidence },
      { id: "W0.cors_public_artifacts", status: "skipped", detail: "auth_required" },
    );
    return {
      ok: false,
      authRequired: true,
      authChallenge: res.authChallenge,
      manifestUrl,
      checks,
      fetchMs: res.ms,
      tls: res.tls,
      browserCors: { preflightAllowed: res.corsOk, allowOrigin: res.allowOrigin, exposesSessionId: false, httpStatus: res.httpStatus },
    };
  }

  checks.push({
    id: "W0.manifest_json",
    status: reachableFail || tlsFail ? "skipped" : manifestOk ? "pass" : "fail",
    durationMs: res.ms,
    detail: manifestOk ? `${(networks as unknown[]).length} network(s)` : net ? `${net.code}: ${net.message}` : `invalid or missing networks in agent-manifest.json (http ${res.httpStatus})`,
    evidence: baseEvidence,
  });

  checks.push({
    id: "W0.cors_public_artifacts",
    status: !manifestOk ? "skipped" : res.corsOk ? "pass" : "fail",
    detail: !manifestOk ? "manifest unavailable" : res.corsOk ? `Access-Control-Allow-Origin: ${res.allowOrigin}` : `missing Access-Control-Allow-Origin on agent-manifest.json (got ${JSON.stringify(res.allowOrigin)})`,
  });

  const ok = !checks.some((c) => c.status === "fail");
  return {
    ok: !reachableFail && !tlsFail && manifestOk,
    authRequired: false,
    manifestUrl,
    manifest: manifestOk ? res.json : undefined,
    checks,
    fetchMs: res.ms,
    tls: res.tls,
    browserCors: { preflightAllowed: res.corsOk, allowOrigin: res.allowOrigin, exposesSessionId: false, httpStatus: res.httpStatus },
  };
}

function hashNetwork(frontMan: unknown, tools: unknown[], allowedPeers: unknown[]): string {
  const canonical = JSON.stringify({
    front_man: frontMan ?? null,
    allowed_peers: [...allowedPeers].map(String).sort(),
    tools: [...tools]
      .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
      .map((t) => ({ name: String(t.name ?? ""), instructions: t.instructions ?? null, tools: t.tools ?? [], function: t.function ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export interface W1W2Outcome {
  checks: CheckResult[];
  serverVersion?: string;
  toolsHash?: string;
  agenticWeb: AgenticWebFacts;
  callMs: number[];
}

const nonEmpty = (v: unknown) => typeof v === "string" && v.trim().length > 0;

/** Runs W1 contract checks and W2 bridge / agent_mcp checks. Updates W0.cors_public_artifacts in place if a secondary artifact lacks CORS. */
export async function runW1W2(
  w0: W0Outcome,
  w0Checks: CheckResult[],
  opts: { net?: SafeRequestOptions; timeoutMs?: number } = {},
): Promise<W1W2Outcome> {
  const checks: CheckResult[] = [];
  const callMs: number[] = [];
  const manifest = w0.manifest;
  if (!manifest) return { checks, agenticWeb: {}, callMs };

  const baseDir = new URL(".", w0.manifestUrl).toString();
  const baseOrigin = new URL(w0.manifestUrl).origin;
  const networks = (manifest.networks as Record<string, unknown>[]) ?? [];
  const net0 = networks[0] ?? {};
  const peerPolicy = manifest.peer_policy as Record<string, unknown> | undefined;
  const allowedPeers = Array.isArray(manifest.allowed_peers) ? (manifest.allowed_peers as unknown[]) : [];
  const actions = manifest.actions as Record<string, unknown> | undefined;
  const llmRouter = manifest.llm_router as Record<string, unknown> | undefined;
  const deployment = manifest.deployment as Record<string, unknown> | undefined;

  const agenticWeb: AgenticWebFacts = {
    peerPolicyMode: typeof peerPolicy?.mode === "string" ? peerPolicy.mode : undefined,
    allowedPeersCount: allowedPeers.length,
    allowedPeers: [...new Set(allowedPeers.map(String))].sort().slice(0, 25),
    routerBaseUrl: typeof llmRouter?.base_url === "string" ? llmRouter.base_url : undefined,
    byokSupported: Boolean(llmRouter?.byok_router || deployment?.direct_byok),
    actionCount: Array.isArray(actions?.agentTools) ? actions!.agentTools.length : 0,
    bridgeDeclared: nonEmpty(actions?.bridge),
    slyDataDeclared: Boolean((manifest as { sly_data?: unknown; sly_data_schema?: unknown }).sly_data || (manifest as { sly_data_schema?: unknown }).sly_data_schema),
  };

  const manifestProblems: string[] = [];
  if (!nonEmpty(net0.name)) manifestProblems.push("networks[0].name missing");
  if (!nonEmpty(net0.front_man)) manifestProblems.push("networks[0].front_man missing");
  if (!nonEmpty(net0.hocon)) manifestProblems.push("networks[0].hocon missing");
  if (!peerPolicy || typeof peerPolicy !== "object" || !nonEmpty(peerPolicy.mode)) manifestProblems.push("peer_policy.mode missing");
  if (!Array.isArray(manifest.allowed_peers)) manifestProblems.push("allowed_peers must be an array");
  checks.push({
    id: "W1.manifest_schema",
    status: manifestProblems.length ? "fail" : "pass",
    detail: manifestProblems.length ? manifestProblems.join("; ") : `${String(net0.name)} -> ${String(net0.front_man)}`,
  });

  // Fetch links.json and .network.json (links.json is optional when no link slots are used)
  const linksUrl = new URL("./links.json", baseDir).toString();
  const linksRes = await fetchPublicJson(linksUrl, opts.net, opts.timeoutMs);
  const linksNetworks = linksRes.json?.networks as Record<string, Record<string, string>> | undefined;
  if (linksRes.httpStatus === 404) {
    checks.push({
      id: "W1.links_json",
      status: "skipped",
      durationMs: linksRes.ms,
      detail: "links.json not present (optional when no link slots are used)",
    });
  } else {
    const linksOk = linksRes.httpStatus === 200 && !!linksNetworks && typeof linksNetworks === "object" && !Array.isArray(linksNetworks);
    checks.push({
      id: "W1.links_json",
      status: linksOk ? "pass" : "fail",
      durationMs: linksRes.ms,
      detail: linksOk ? undefined : linksRes.netError ? `${linksRes.netError.code}: ${linksRes.netError.message}` : `invalid or missing links.json (http ${linksRes.httpStatus})`,
      evidence: { httpStatus: linksRes.httpStatus, allowOrigin: linksRes.allowOrigin, raw: linksRes.raw },
    });
  }

  const missingCors: string[] = [];
  if (!w0.browserCors.preflightAllowed) missingCors.push(w0.manifestUrl);
  if (linksRes.httpStatus === 200 && !linksRes.corsOk) missingCors.push(linksUrl);

  let toolsHash: string | undefined;
  let serverVersion: string | undefined = typeof manifest.version === "string" && manifest.version ? manifest.version : undefined;

  if (nonEmpty(net0.hocon)) {
    const netUrl = new URL(String(net0.hocon), baseDir).toString();
    const netRes = await fetchPublicJson(netUrl, opts.net, opts.timeoutMs);
    if (netRes.httpStatus === 200 && !netRes.corsOk) missingCors.push(netUrl);

    const netProblems: string[] = [];
    const tools = netRes.json?.tools;
    if (netRes.httpStatus !== 200 || !netRes.json || !Array.isArray(tools)) {
      netProblems.push(netRes.netError ? `${netRes.netError.code}: ${netRes.netError.message}` : `network JSON failed (http ${netRes.httpStatus})`);
    } else {
      if (netRes.json.demo_mode === true) netProblems.push("demo_mode is enabled");
      const names = new Set(tools.filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && nonEmpty(t.name)).map((t) => String(t.name)));
      if (nonEmpty(net0.front_man) && !names.has(String(net0.front_man))) netProblems.push(`front_man ${String(net0.front_man)} not found in tools`);
      const slotMap = nonEmpty(net0.name) && linksNetworks && typeof linksNetworks[String(net0.name)] === "object" ? linksNetworks[String(net0.name)] : {};
      const rawLinkSlots = netRes.json.link_slots;
      const rawLinks = netRes.json.links;
      const declaredSlots = new Set<string>([
        ...Object.keys(slotMap ?? {}),
        ...(rawLinkSlots && typeof rawLinkSlots === "object" && !Array.isArray(rawLinkSlots) ? Object.keys(rawLinkSlots as Record<string, unknown>) : []),
        ...(rawLinks && typeof rawLinks === "object" && !Array.isArray(rawLinks) ? Object.keys(rawLinks as Record<string, unknown>) : []),
      ]);
      const peerSet = new Set(allowedPeers.map((p) => String(p)));
      for (const t of tools as Record<string, unknown>[]) {
        if (!t || typeof t !== "object") continue;
        if (t.demo_mode === true) netProblems.push(`${String(t.name ?? "tool")}: demo_mode enabled`);
        const deps = Array.isArray(t.tools) ? t.tools : [];
        for (const dep of deps) {
          if (typeof dep === "string") {
            if (/^https?:\/\//i.test(dep)) {
              try {
                const depOrigin = new URL(dep).origin;
                if (depOrigin !== baseOrigin && peerPolicy?.mode !== "open" && !peerSet.has("*") && !peerSet.has(depOrigin)) {
                  netProblems.push(`${String(t.name)}: peer ${depOrigin} missing from allowed_peers`);
                }
              } catch {
                netProblems.push(`${String(t.name)}: invalid peer URL ${dep}`);
              }
            } else if (!names.has(dep) && !declaredSlots.has(dep)) {
              netProblems.push(`${String(t.name)}: unresolved tool reference ${dep}`);
            }
          } else if (dep && typeof dep === "object" && typeof (dep as { url?: unknown }).url === "string") {
            try {
              const mcpOrigin = new URL((dep as { url: string }).url).origin;
              if (mcpOrigin !== baseOrigin && peerPolicy?.mode !== "open" && !peerSet.has("*") && !peerSet.has(mcpOrigin)) {
                netProblems.push(`${String(t.name)}: MCP origin ${mcpOrigin} missing from allowed_peers`);
              }
            } catch {
              netProblems.push(`${String(t.name)}: invalid MCP URL`);
            }
          }
        }
      }
      if (!netProblems.length) {
        toolsHash = hashNetwork(net0.front_man, tools, allowedPeers);
        const metaVer = (netRes.json.metadata as { version?: unknown } | undefined)?.version;
        if (!serverVersion && typeof metaVer === "string" && metaVer) serverVersion = metaVer;
        if (!serverVersion) serverVersion = "mvp-0.3";
      }
      if (!agenticWeb.slyDataDeclared && netRes.raw && /sly_data/i.test(netRes.raw)) {
        agenticWeb.slyDataDeclared = true;
      }
    }

    checks.push({
      id: "W1.network_resolved",
      status: netProblems.length ? "fail" : "pass",
      durationMs: netRes.ms,
      detail: netProblems.length ? netProblems.slice(0, 6).join("; ") : `${Array.isArray(tools) ? tools.length : 0} agent(s)`,
      evidence: { url: netUrl, httpStatus: netRes.httpStatus, allowOrigin: netRes.allowOrigin },
    });
  } else {
    checks.push({ id: "W1.network_resolved", status: "skipped", detail: "hocon path missing in manifest" });
  }

  // Update W0.cors_public_artifacts once all fetched public JSON files are known.
  const corsIdx = w0Checks.findIndex((c) => c.id === "W0.cors_public_artifacts");
  if (corsIdx >= 0) {
    w0Checks[corsIdx] = {
      id: "W0.cors_public_artifacts",
      status: missingCors.length ? "fail" : "pass",
      detail: missingCors.length ? `missing Access-Control-Allow-Origin on: ${missingCors.join(", ")}` : "all public JSON artifacts send Access-Control-Allow-Origin",
    };
  }

  if (!actions) {
    checks.push({ id: "W1.action_schemas", status: "skipped", detail: "actions not declared" });
  } else {
    const ok = typeof actions === "object" && nonEmpty(actions.module) && Array.isArray(actions.agentTools) && (actions.agentTools as unknown[]).every((t) => typeof t === "string" && t.length > 0);
    checks.push({
      id: "W1.action_schemas",
      status: ok ? "pass" : "fail",
      detail: ok ? `${(actions.agentTools as unknown[]).length} agent tool(s)` : "actions.module or actions.agentTools is invalid",
    });
  }

  // W2.bridge_reachable
  if (!nonEmpty(actions?.bridge)) {
    checks.push({ id: "W2.bridge_reachable", status: "skipped", detail: "actions.bridge not declared" });
  } else {
    const bridgeUrl = new URL(String(actions!.bridge), baseDir).toString();
    const t0 = performance.now();
    try {
      const res = await safeRequest(bridgeUrl, {
        ...opts.net,
        method: "GET",
        headers: { "user-agent": `KnotVerifiedProbe/${PROBE_VERSION} (+https://connectknot.com/verified)` },
        timeoutMs: opts.timeoutMs ?? 10_000,
      });
      await readBody(res, 500_000);
      const dur = Math.round(performance.now() - t0);
      callMs.push(dur);
      const xfo = headerStr(res.headers as Record<string, unknown>, "x-frame-options") ?? "";
      const csp = headerStr(res.headers as Record<string, unknown>, "content-security-policy") ?? "";
      const xfoBlocked = /deny|sameorigin/i.test(xfo);
      const cspBlocked = /frame-ancestors\s+(?:'none'|'self')(?:\s|;|$)/i.test(csp);
      const ok = res.status === 200 && !xfoBlocked && !cspBlocked;
      agenticWeb.bridgeFrameable = ok;
      checks.push({
        id: "W2.bridge_reachable",
        status: ok ? "pass" : "fail",
        durationMs: dur,
        detail: ok ? "bridge reachable and frameable" : xfoBlocked || cspBlocked ? `framing blocked (${xfo || csp})` : `bridge returned http ${res.status}`,
        evidence: { url: bridgeUrl, httpStatus: res.status, xFrameOptions: xfo || undefined },
      });
    } catch (e) {
      const dur = Math.round(performance.now() - t0);
      const err = e instanceof ProbeNetError ? e : new ProbeNetError("network_error", (e as Error).message);
      agenticWeb.bridgeFrameable = false;
      checks.push({
        id: "W2.bridge_reachable",
        status: "fail",
        durationMs: dur,
        detail: `${err.code}: ${err.message}`,
        evidence: { url: bridgeUrl },
      });
    }
  }

  // W2.agent_mcp_probe
  const agentMcp = manifest.agent_mcp as { available?: unknown; url?: unknown } | undefined;
  if (agentMcp?.available !== true || !nonEmpty(agentMcp?.url)) {
    checks.push({ id: "W2.agent_mcp_probe", status: "skipped", detail: "agent_mcp not available" });
  } else {
    const mcpUrl = String(agentMcp.url);
    const client = new HttpMcpClient(mcpUrl, { net: opts.net, timeoutMs: opts.timeoutMs });
    try {
      const l0 = await runL0(client, { https: mcpUrl.startsWith("https:") });
      if (l0.authRequired) {
        checks.push({ id: "W2.agent_mcp_probe", status: "skipped", durationMs: l0.exchange.ms, detail: "agent_mcp requires auth" });
      } else if (!l0.ok) {
        const failDetail = l0.checks.find((c) => c.status === "fail")?.detail ?? "MCP initialize failed";
        checks.push({ id: "W2.agent_mcp_probe", status: "fail", durationMs: l0.exchange.ms, detail: failDetail, evidence: { url: mcpUrl } });
      } else {
        const l1 = await runL1(client, l0);
        const failedL1 = l1.checks.find((c) => c.status === "fail");
        const dur = l0.exchange.ms;
        callMs.push(dur);
        checks.push({
          id: "W2.agent_mcp_probe",
          status: failedL1 ? "fail" : "pass",
          durationMs: dur,
          detail: failedL1 ? `${failedL1.id}: ${failedL1.detail ?? "failed"}` : `${l1.tools.length} tools via MCP`,
          evidence: { url: mcpUrl, toolCount: l1.tools.length },
        });
      }
    } finally {
      await client.close();
    }
  }

  return { checks, serverVersion, toolsHash, agenticWeb, callMs };
}
