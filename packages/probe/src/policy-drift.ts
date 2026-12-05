import { createHash } from "node:crypto";
import type { CheckResult, Surface } from "./types";

export interface PolicyPosture {
  corsPreflightAllowed: boolean | null;
  corsAllowOrigin: string | null;
  exposesSessionId: boolean | null;
  httpStatus: number | null;
  authModel: string | null;
  peerPolicyMode: string | null;
  allowedPeersCount: number | null;
  allowedPeers: string[] | null;
  bridgeFrameable: boolean | null;
  badInputRejected: boolean | null;
  slyDataDeclared: boolean | null;
  toolsHash: string | null;
}

export type PolicyIssueCode =
  | "cors_blocked"
  | "http_402_gate"
  | "bridge_framing_blocked"
  | "w1_contract_failed"
  | "bad_input_accepted"
  | "open_peer_policy"
  | "auth_gated";

export interface PolicyIssue {
  code: PolicyIssueCode;
  label: string;
  detail: string;
}

export type PolicyChangeField =
  | "browser_cors"
  | "mcp_session_header"
  | "http_status"
  | "auth_gate"
  | "peer_policy"
  | "allowed_peers"
  | "bridge_framing"
  | "bad_input_guard"
  | "tools_contract";

export interface PolicyChangeEvent {
  at: string;
  field: PolicyChangeField;
  kind: "regression" | "widened" | "restored" | "changed";
  before: string;
  after: string;
  summary: string;
}

export interface PolicySummary {
  hash: string;
  posture: PolicyPosture;
  activeIssues: PolicyIssue[];
  drift: PolicyChangeEvent[];
  runCount: number;
}

export interface PolicyRunInput {
  startedAt: string;
  runKind: "full" | "l0" | string;
  controlOk: boolean;
  signals?: { authRequired?: boolean; needsCredentials?: boolean };
  checks?: CheckResult[];
  facts?: Record<string, unknown>;
  toolsHash?: string | null;
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function extractHttpStatus(checks: CheckResult[], browserCors: Record<string, unknown> | undefined): number | null {
  if (typeof browserCors?.httpStatus === "number") return browserCors.httpStatus;
  for (const id of ["W0.manifest_json", "L0.initialize", "L0.reachable", "W0.reachable"] as const) {
    const chk = checks.find((c) => c.id === id);
    if (!chk) continue;
    const ev = asRecord(chk.evidence);
    if (typeof ev?.httpStatus === "number") return ev.httpStatus;
    if (typeof chk.detail === "string") {
      const m = /\bhttp\s+(\d{3})\b/i.exec(chk.detail);
      if (m) return Number(m[1]);
    }
  }
  return null;
}

function findCheckStatus(checks: CheckResult[], id: string): string | null {
  return checks.find((c) => c.id === id)?.status ?? null;
}

/** Extracts deterministic wire and runtime policy posture from a single probe run. */
export function extractPolicyPosture(run: PolicyRunInput): PolicyPosture {
  const facts = asRecord(run.facts) ?? {};
  const browserCors = asRecord(facts.browserCors);
  const aw = asRecord(facts.agenticWeb);
  const checks = Array.isArray(run.checks) ? run.checks : [];

  let corsPreflightAllowed: boolean | null =
    typeof browserCors?.preflightAllowed === "boolean" ? browserCors.preflightAllowed : null;
  if (corsPreflightAllowed === null) {
    const w0Cors = findCheckStatus(checks, "W0.cors_public_artifacts");
    if (w0Cors === "pass") corsPreflightAllowed = true;
    else if (w0Cors === "fail") corsPreflightAllowed = false;
  }

  const corsAllowOrigin = typeof browserCors?.allowOrigin === "string" ? browserCors.allowOrigin : null;
  const exposesSessionId = typeof browserCors?.exposesSessionId === "boolean" ? browserCors.exposesSessionId : null;
  const httpStatus = extractHttpStatus(checks, browserCors);
  const authModel =
    typeof facts.authModel === "string"
      ? facts.authModel
      : run.signals?.authRequired
        ? "required"
        : null;

  const peerPolicyMode = typeof aw?.peerPolicyMode === "string" ? aw.peerPolicyMode : null;
  const allowedPeersCount = typeof aw?.allowedPeersCount === "number" ? aw.allowedPeersCount : null;
  const allowedPeers = Array.isArray(aw?.allowedPeers)
    ? [...new Set(aw!.allowedPeers.map(String))].sort()
    : null;

  let bridgeFrameable: boolean | null = typeof aw?.bridgeFrameable === "boolean" ? aw.bridgeFrameable : null;
  if (bridgeFrameable === null) {
    const w2Bridge = findCheckStatus(checks, "W2.bridge_reachable");
    if (w2Bridge === "pass") bridgeFrameable = true;
    else if (w2Bridge === "fail") bridgeFrameable = false;
  }

  const badInputStatus = findCheckStatus(checks, "L2.bad_input");
  const badInputRejected = badInputStatus === "pass" ? true : badInputStatus === "fail" ? false : null;

  const slyDataDeclared = typeof aw?.slyDataDeclared === "boolean" ? aw.slyDataDeclared : null;
  const toolsHash =
    typeof facts.toolsHash === "string" && facts.toolsHash
      ? facts.toolsHash
      : typeof run.toolsHash === "string" && run.toolsHash
        ? run.toolsHash
        : null;

  return {
    corsPreflightAllowed,
    corsAllowOrigin,
    exposesSessionId,
    httpStatus,
    authModel,
    peerPolicyMode,
    allowedPeersCount,
    allowedPeers,
    bridgeFrameable,
    badInputRejected,
    slyDataDeclared,
    toolsHash,
  };
}

/** Stable 16-char SHA-256 hash over the normalized policy posture. */
export function hashPolicyPosture(posture: PolicyPosture): string {
  return createHash("sha256").update(JSON.stringify(posture)).digest("hex").slice(0, 16);
}

function collectActiveIssues(latest: PolicyRunInput, posture: PolicyPosture, surface: Surface): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  const checks = Array.isArray(latest.checks) ? latest.checks : [];

  if (posture.httpStatus === 402) {
    issues.push({
      code: "http_402_gate",
      label: "HTTP 402 payment or quota wall",
      detail: "Public endpoint returned HTTP 402 to unauthenticated agent requests.",
    });
  }
  if (posture.corsPreflightAllowed === false) {
    issues.push({
      code: "cors_blocked",
      label: "Browser CORS blocked",
      detail: "Foreign browser origins fail Access-Control-Allow-Origin preflight.",
    });
  }
  if (surface === "agentic_web" && posture.bridgeFrameable === false) {
    const detail = checks.find((c) => c.id === "W2.bridge_reachable")?.detail ?? "Bridge blocked cross-origin framing.";
    issues.push({
      code: "bridge_framing_blocked",
      label: "Bridge framing blocked",
      detail,
    });
  }
  if (surface === "agentic_web") {
    const failedW1 = checks.filter((c) => c.id.startsWith("W1.") && c.status === "fail");
    if (failedW1.length > 0) {
      issues.push({
        code: "w1_contract_failed",
        label: "Manifest or network contract failed",
        detail: failedW1.map((c) => `${c.id}: ${c.detail ?? "failed"}`).join("; "),
      });
    }
  }
  if (posture.badInputRejected === false) {
    const detail = checks.find((c) => c.id === "L2.bad_input")?.detail ?? "Accepted invalid tool input without a schema error.";
    issues.push({
      code: "bad_input_accepted",
      label: "Bad-input schema fuzzing failed",
      detail,
    });
  }
  if (posture.peerPolicyMode === "open") {
    issues.push({
      code: "open_peer_policy",
      label: "Open peer delegation policy",
      detail: "peer_policy.mode is open; outbound destinations are unrestricted in the manifest.",
    });
  }
  if (latest.signals?.authRequired || (posture.authModel !== null && posture.authModel !== "none")) {
    issues.push({
      code: "auth_gated",
      label: `Auth gated (${posture.authModel ?? "required"})`,
      detail: "Endpoint requires credentials or OAuth beyond public liveness.",
    });
  }
  return issues;
}

function diffPostures(at: string, prev: PolicyPosture, curr: PolicyPosture): PolicyChangeEvent[] {
  const events: PolicyChangeEvent[] = [];

  if (prev.corsPreflightAllowed !== null && curr.corsPreflightAllowed !== null && prev.corsPreflightAllowed !== curr.corsPreflightAllowed) {
    events.push({
      at,
      field: "browser_cors",
      kind: curr.corsPreflightAllowed ? "restored" : "regression",
      before: prev.corsPreflightAllowed ? "allowed" : "blocked",
      after: curr.corsPreflightAllowed ? "allowed" : "blocked",
      summary: curr.corsPreflightAllowed ? "Browser CORS preflight restored." : "Browser CORS preflight started failing.",
    });
  }

  if (prev.exposesSessionId !== null && curr.exposesSessionId !== null && prev.exposesSessionId !== curr.exposesSessionId) {
    events.push({
      at,
      field: "mcp_session_header",
      kind: curr.exposesSessionId ? "restored" : "regression",
      before: prev.exposesSessionId ? "exposed" : "hidden",
      after: curr.exposesSessionId ? "exposed" : "hidden",
      summary: curr.exposesSessionId ? "Mcp-Session-Id exposed in CORS headers." : "Stopped exposing Mcp-Session-Id to browser origins.",
    });
  }

  if (prev.httpStatus !== null && curr.httpStatus !== null && prev.httpStatus !== curr.httpStatus) {
    const isNowBad = curr.httpStatus >= 400;
    const wasBad = prev.httpStatus >= 400;
    events.push({
      at,
      field: "http_status",
      kind: isNowBad && !wasBad ? "regression" : !isNowBad && wasBad ? "restored" : "changed",
      before: `HTTP ${prev.httpStatus}`,
      after: `HTTP ${curr.httpStatus}`,
      summary: curr.httpStatus === 402 ? "Endpoint began returning HTTP 402." : `HTTP status changed from ${prev.httpStatus} to ${curr.httpStatus}.`,
    });
  }

  if (prev.authModel !== null && curr.authModel !== null && prev.authModel !== curr.authModel) {
    events.push({
      at,
      field: "auth_gate",
      kind: prev.authModel === "none" ? "regression" : curr.authModel === "none" ? "restored" : "changed",
      before: prev.authModel,
      after: curr.authModel,
      summary: `Auth posture changed from ${prev.authModel} to ${curr.authModel}.`,
    });
  }

  if (prev.peerPolicyMode !== null && curr.peerPolicyMode !== null && prev.peerPolicyMode !== curr.peerPolicyMode) {
    events.push({
      at,
      field: "peer_policy",
      kind: curr.peerPolicyMode === "open" ? "widened" : "changed",
      before: prev.peerPolicyMode,
      after: curr.peerPolicyMode,
      summary: curr.peerPolicyMode === "open" ? "Peer policy widened from closed to open." : `Peer policy changed from ${prev.peerPolicyMode} to ${curr.peerPolicyMode}.`,
    });
  }

  if (prev.allowedPeers !== null && curr.allowedPeers !== null) {
    const beforeStr = prev.allowedPeers.join(", ") || "none";
    const afterStr = curr.allowedPeers.join(", ") || "none";
    if (beforeStr !== afterStr) {
      const added = curr.allowedPeers.filter((p) => !prev.allowedPeers!.includes(p));
      events.push({
        at,
        field: "allowed_peers",
        kind: added.length > 0 ? "widened" : "changed",
        before: beforeStr,
        after: afterStr,
        summary: added.length > 0 ? `Added allowed peer origin(s): ${added.join(", ")}.` : `Allowed peers updated (${prev.allowedPeers.length} to ${curr.allowedPeers.length}).`,
      });
    }
  } else if (prev.allowedPeersCount !== null && curr.allowedPeersCount !== null && prev.allowedPeersCount !== curr.allowedPeersCount) {
    events.push({
      at,
      field: "allowed_peers",
      kind: curr.allowedPeersCount > prev.allowedPeersCount ? "widened" : "changed",
      before: `${prev.allowedPeersCount} peers`,
      after: `${curr.allowedPeersCount} peers`,
      summary: `Allowed peer count changed from ${prev.allowedPeersCount} to ${curr.allowedPeersCount}.`,
    });
  }

  if (prev.bridgeFrameable !== null && curr.bridgeFrameable !== null && prev.bridgeFrameable !== curr.bridgeFrameable) {
    events.push({
      at,
      field: "bridge_framing",
      kind: curr.bridgeFrameable ? "restored" : "regression",
      before: prev.bridgeFrameable ? "frameable" : "blocked",
      after: curr.bridgeFrameable ? "frameable" : "blocked",
      summary: curr.bridgeFrameable ? "Action bridge cross-origin framing restored." : "Action bridge framing blocked by X-Frame-Options or CSP.",
    });
  }

  if (prev.badInputRejected !== null && curr.badInputRejected !== null && prev.badInputRejected !== curr.badInputRejected) {
    events.push({
      at,
      field: "bad_input_guard",
      kind: curr.badInputRejected ? "restored" : "regression",
      before: prev.badInputRejected ? "rejected" : "accepted",
      after: curr.badInputRejected ? "rejected" : "accepted",
      summary: curr.badInputRejected ? "Invalid tool input guard restored." : "Tool began accepting invalid schema inputs.",
    });
  }

  if (prev.toolsHash !== null && curr.toolsHash !== null && prev.toolsHash !== curr.toolsHash) {
    events.push({
      at,
      field: "tools_contract",
      kind: "changed",
      before: prev.toolsHash,
      after: curr.toolsHash,
      summary: `Tool or network graph hash mutated (${prev.toolsHash} to ${curr.toolsHash}).`,
    });
  }

  return events;
}

/** Computes wire and runtime policy posture plus chronological drift events across judgeable full runs. */
export function computePolicySummary(runs: PolicyRunInput[], surface: Surface = "mcp"): PolicySummary | undefined {
  const fullRuns = runs
    .filter((r) => r.runKind === "full" && r.controlOk !== false)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  if (!fullRuns.length) return undefined;

  const postures = fullRuns.map((r) => extractPolicyPosture(r));
  const drift: PolicyChangeEvent[] = [];
  for (let i = 1; i < fullRuns.length; i++) {
    drift.push(...diffPostures(fullRuns[i].startedAt, postures[i - 1], postures[i]));
  }
  drift.reverse();

  const latestRun = fullRuns[fullRuns.length - 1];
  const latestPosture = postures[postures.length - 1];

  return {
    hash: hashPolicyPosture(latestPosture),
    posture: latestPosture,
    activeIssues: collectActiveIssues(latestRun, latestPosture, surface),
    drift: drift.slice(0, 20),
    runCount: fullRuns.length,
  };
}
