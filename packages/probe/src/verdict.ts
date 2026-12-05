import type { CheckId, VerdictInput, VerdictResult } from "./types";

/**
 * Methodology v1.1.0: the verdict follows mechanically from the check results.
 * Only L0-L2 and W0-W2 checks count. L3 numbers and L4/B0 facts never reach it.
 */
export function deriveVerdict(input: VerdictInput): VerdictResult {
  const untestedTools = input.checks.filter((c) => c.status === "untested").length;
  const done = (verdict: VerdictResult["verdict"], reason: VerdictResult["reason"], failedChecks: CheckId[] = []): VerdictResult =>
    ({ verdict, reason, failedChecks, untestedTools });

  // Unverifiable is never the target's fault, so it is decided before any failure counts.
  if (!input.controlOk) return done("unverifiable", "control_failed");

  const l0AllFailed = input.l0Attempts.length >= 3 && input.l0Attempts.slice(0, 3).every((ok) => !ok);
  if (l0AllFailed) {
    if (input.needsCredentials) return done("unverifiable", "needs_credentials");
    const w0Failed = input.checks.filter((c) => c.status === "fail" && c.id.startsWith("W0.")).map((c) => c.id);
    if (w0Failed.length) return done("dead", "w0_failed_3x", w0Failed);
    const hasW = input.checks.some((c) => c.id.startsWith("W0."));
    return done("dead", hasW ? "w0_failed_3x" : "l0_failed_3x", input.checks.filter((c) => c.status === "fail" && c.id.startsWith("L0.")).map((c) => c.id));
  }

  if (input.authRequired) return done("unverifiable", "auth_required");

  const failed = input.checks.filter((c) => c.status === "fail");
  const byPrefix = (prefix: string) => failed.filter((c) => c.id.startsWith(prefix)).map((c) => c.id);
  const l0 = byPrefix("L0.");
  if (l0.length) return done("degraded", "l0_failed", l0);
  const w0 = byPrefix("W0.");
  if (w0.length) return done("degraded", "w0_failed", w0);
  const l1 = byPrefix("L1.");
  if (l1.length) return done("degraded", "l1_failed", l1);
  const w1 = byPrefix("W1.");
  if (w1.length) return done("degraded", "w1_failed", w1);
  const l2 = byPrefix("L2.");
  if (l2.length) return done("degraded", "l2_failed", l2);
  const w2 = byPrefix("W2.");
  if (w2.length) return done("degraded", "w2_failed", w2);
  return done("alive", "all_passed");
}
