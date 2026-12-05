import { LATEST_PROTOCOL } from "../client/http";
import { clip, type Exchange, type McpClient } from "../client/types";
import type { CheckResult } from "../types";

/** Protocol versions published in the MCP spec. Kept in code and named in raw results. */
export const KNOWN_PROTOCOL_VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];

export interface InitResult {
  protocolVersion?: unknown;
  capabilities?: Record<string, unknown>;
  serverInfo?: { name?: unknown; version?: unknown };
}

export interface L0Outcome {
  ok: boolean;
  authRequired: boolean;
  authChallenge?: string;
  checks: CheckResult[];
  init?: InitResult;
  exchange: Exchange;
}

const CONNECT_FAILURES = new Set(["dns_failed", "connection_refused", "connection_reset", "timeout", "network_error", "enetunreach", "ehostunreach", "etimedout", "blocked_address", "scheme_not_allowed"]);

/** One L0 attempt: connect and initialize. */
export async function runL0(client: McpClient, opts: { https?: boolean } = {}): Promise<L0Outcome> {
  const ex = await client.request("initialize", {
    protocolVersion: LATEST_PROTOCOL,
    capabilities: {},
    clientInfo: { name: "knot-verified-probe", version: "0.1.0" },
  });
  const net = ex.netError;
  const checks: CheckResult[] = [];
  const reachableFail = !!net && (client.transport === "stdio" ? net.code === "spawn_failed" : CONNECT_FAILURES.has(net.code));
  checks.push({ id: "L0.reachable", status: reachableFail ? "fail" : "pass", durationMs: ex.ms, detail: net ? `${net.code}: ${net.message}` : `http ${ex.httpStatus}` });
  const tlsApplies = opts.https ?? client.transport === "streamable-http";
  const tlsFail = net?.code === "tls_failed";
  checks.push({ id: "L0.tls", status: !tlsApplies ? "skipped" : tlsFail ? "fail" : reachableFail ? "skipped" : "pass", detail: tlsFail ? net!.message : undefined });

  const authRequired = ex.httpStatus === 401 || ex.httpStatus === 403;
  const result = ex.message && typeof ex.message.result === "object" && ex.message.result !== null && ex.message.jsonrpc === "2.0" ? (ex.message.result as InitResult) : undefined;
  const base = { durationMs: ex.ms, evidence: { httpStatus: ex.httpStatus, contentType: ex.contentType, raw: ex.raw } };

  if (authRequired) {
    checks.push({ id: "L0.initialize", status: "skipped", detail: `auth_required: ${clip(ex.authChallenge ?? "", 300)}`, ...base });
    checks.push({ id: "L0.protocol_version", status: "skipped" }, { id: "L0.capabilities", status: "skipped" });
    return { ok: false, authRequired: true, authChallenge: ex.authChallenge, checks, exchange: ex };
  }
  if (!result) {
    checks.push({ id: "L0.initialize", status: reachableFail || tlsFail ? "skipped" : "fail", detail: net ? `${net.code}: ${net.message}` : ex.message?.error ? `error ${JSON.stringify(ex.message.error).slice(0, 200)}` : `no initialize result (http ${ex.httpStatus})`, ...base });
    checks.push({ id: "L0.protocol_version", status: "skipped" }, { id: "L0.capabilities", status: "skipped" });
    return { ok: false, authRequired: false, checks, exchange: ex };
  }
  const idOk = ex.message!.id === ex.requestId;
  checks.push({ id: "L0.initialize", status: idOk ? "pass" : "fail", detail: idOk ? undefined : `response id ${String(ex.message!.id)} does not match request ${ex.requestId}`, ...base });
  const pv = result.protocolVersion;
  const pvOk = typeof pv === "string" && KNOWN_PROTOCOL_VERSIONS.includes(pv);
  checks.push({ id: "L0.protocol_version", status: pvOk ? "pass" : "fail", detail: `server reported ${JSON.stringify(pv)}; published versions: ${KNOWN_PROTOCOL_VERSIONS.join(", ")}` });
  const capOk = typeof result.capabilities === "object" && result.capabilities !== null && !Array.isArray(result.capabilities);
  checks.push({ id: "L0.capabilities", status: capOk ? "pass" : "fail", detail: capOk ? Object.keys(result.capabilities!).join(", ") : "missing capabilities object" });
  const ok = !checks.some((c) => c.status === "fail");
  if (ok && typeof pv === "string") client.protocolVersion = pv;
  return { ok, authRequired: false, checks, init: result, exchange: ex };
}
