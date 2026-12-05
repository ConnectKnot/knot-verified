export const METHODOLOGY_VERSION = "1.1.0";
export const PROBE_VERSION = "0.2.0";

export type Surface = "mcp" | "agentic_web";

export const CHECK_IDS = [
  "L0.reachable", "L0.tls", "L0.initialize", "L0.protocol_version", "L0.capabilities",
  "L1.server_info", "L1.envelope", "L1.tools_list", "L1.tool_schemas", "L1.resources_list", "L1.prompts_list", "L1.unknown_method",
  "L2.call_ok", "L2.output_schema", "L2.bad_input", "L2.timeout",
  "W0.reachable", "W0.tls", "W0.manifest_json", "W0.cors_public_artifacts",
  "W1.manifest_schema", "W1.network_resolved", "W1.links_json", "W1.action_schemas",
  "W2.bridge_reachable", "W2.agent_mcp_probe",
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

/** pass and fail count. skipped means the check did not apply. untested means no safe way to run it. */
export type CheckStatus = "pass" | "fail" | "skipped" | "untested";

export interface CheckResult {
  id: CheckId;
  status: CheckStatus;
  durationMs?: number;
  detail?: string;
  /** Raw response or value the check judged. Public. */
  evidence?: unknown;
  /** Which tool a L2 check ran against. */
  tool?: string;
}

export type Verdict = "alive" | "degraded" | "dead" | "unverifiable";
export type UnverifiableReason = "auth_required" | "needs_credentials" | "control_failed";

export interface VerdictInput {
  /** Pass or fail of root liveness (L0 or W0) on each attempt in this run, oldest first. At most three. */
  l0Attempts: boolean[];
  /** The probe's own control check: could it reach a known-good public host. */
  controlOk: boolean;
  /** The target answered but demands credentials or OAuth. */
  authRequired: boolean;
  /** A stdio server exited at start and said it needs credentials. */
  needsCredentials: boolean;
  /** Check results from the attempt that is judged. */
  checks: CheckResult[];
}

export interface VerdictResult {
  verdict: Verdict;
  reason:
    | UnverifiableReason
    | "l0_failed_3x"
    | "l0_failed"
    | "l1_failed"
    | "l2_failed"
    | "w0_failed_3x"
    | "w0_failed"
    | "w1_failed"
    | "w2_failed"
    | "all_passed";
  failedChecks: CheckId[];
  /** Count of tools that had no safe call. Shown beside the verdict. */
  untestedTools: number;
}
