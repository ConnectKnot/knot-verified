import { validateWith } from "../schema";
import type { Exchange, McpClient } from "../client/types";
import { buildBadArgs, buildSafeArgs, classifyTool } from "../safe-calls";
import type { CheckResult } from "../types";
import type { ToolDef } from "./l1";

export interface L2Options {
  callTimeoutMs?: number;
  maxCalls?: number;
  /** Reviewed allowlist of tool names. Replaces the annotation rule only. */
  allow?: ReadonlySet<string>;
}

function callResult(ex: Exchange): "ok" | "refused" | "error" | "timeout" | "malformed" {
  if (ex.netError) return ex.netError.code === "timeout" ? "timeout" : "error";
  const m = ex.message;
  if (!m || m.jsonrpc !== "2.0" || m.id !== ex.requestId) return "malformed";
  if (m.error) return m.error.code === -32602 ? "refused" : "error";
  const r = m.result as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object" || !(Array.isArray(r.content) || r.structuredContent !== undefined)) return "malformed";
  return "ok";
}

export async function runL2(client: McpClient, tools: ToolDef[], opts: L2Options = {}): Promise<{ checks: CheckResult[] }> {
  const callTimeoutMs = opts.callTimeoutMs ?? 30000;
  const maxCalls = opts.maxCalls ?? 5;
  const checks: CheckResult[] = [];
  const untested = (tool: string, reason: string) => checks.push({ id: "L2.call_ok", status: "untested", tool, detail: reason });
  let called = 0;
  let timedOut = false;

  for (const tool of [...tools].sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    if (!tool || typeof tool.name !== "string") continue;
    const cls = classifyTool(tool, opts.allow);
    if (!cls.safe) { untested(tool.name, cls.reason); continue; }
    if (timedOut) { untested(tool.name, "stopped_after_timeout"); continue; }
    const built = buildSafeArgs(tool.inputSchema);
    if (!built.ok) { untested(tool.name, built.reason); continue; }
    if (called >= maxCalls) { untested(tool.name, "per_run_cap"); continue; }
    called++;

    const ex = await client.request("tools/call", { name: tool.name, arguments: built.args }, { timeoutMs: callTimeoutMs });
    const outcome = callResult(ex);
    const evidence = { arguments: built.args, httpStatus: ex.httpStatus, raw: ex.raw };
    if (outcome === "timeout") {
      timedOut = true;
      checks.push({ id: "L2.call_ok", status: "skipped", tool: tool.name, detail: "timed out, see L2.timeout", durationMs: ex.ms });
      checks.push({ id: "L2.timeout", status: "fail", tool: tool.name, detail: `no reply within ${callTimeoutMs} ms`, durationMs: ex.ms, evidence });
      continue;
    }
    if ((outcome === "error" && !ex.netError) && built.synthetic) {
      // The server refused a value we made up. Any sensible server does, so this says nothing about it.
      checks.push({ id: "L2.call_ok", status: "untested", tool: tool.name, durationMs: ex.ms, evidence, detail: `sandbox argument refused: ${JSON.stringify(ex.message?.error).slice(0, 160)}` });
      continue;
    }
    checks.push({
      id: "L2.call_ok", tool: tool.name, durationMs: ex.ms, evidence,
      status: outcome === "ok" || outcome === "refused" ? "pass" : "fail",
      detail: outcome === "refused" ? "server refused the sandbox arguments with -32602" : outcome === "ok" ? undefined : ex.netError ? ex.netError.code : outcome === "malformed" ? "reply is not a valid tools/call result" : `JSON-RPC error ${JSON.stringify(ex.message?.error).slice(0, 160)}`,
    });
    if (outcome !== "ok") continue;

    if (tool.outputSchema && typeof tool.outputSchema === "object") {
      const r = ex.message!.result as Record<string, unknown>;
      if (r.isError === true) checks.push({ id: "L2.output_schema", status: "skipped", tool: tool.name, detail: "tool reported isError" });
      else if (r.structuredContent === undefined) checks.push({ id: "L2.output_schema", status: "fail", tool: tool.name, detail: "outputSchema declared but no structuredContent returned" });
      else {
        const v = validateWith(tool.outputSchema, r.structuredContent);
        checks.push({ id: "L2.output_schema", status: v.ok ? "pass" : "fail", tool: tool.name, detail: v.ok ? undefined : v.error });
      }
    }

    const bad = buildBadArgs(tool.inputSchema);
    if (!bad) { checks.push({ id: "L2.bad_input", status: "skipped", tool: tool.name, detail: "no schema violation can be crafted" }); continue; }
    const bx = await client.request("tools/call", { name: tool.name, arguments: bad }, { timeoutMs: callTimeoutMs });
    if (bx.netError?.code === "timeout") {
      timedOut = true;
      checks.push({ id: "L2.timeout", status: "fail", tool: tool.name, detail: `no reply within ${callTimeoutMs} ms to bad input`, durationMs: bx.ms });
      checks.push({ id: "L2.bad_input", status: "skipped", tool: tool.name, detail: "timed out, see L2.timeout" });
      continue;
    }
    const clean = !!bx.message && bx.message.jsonrpc === "2.0" && (!!bx.message.error || (bx.message.result as { isError?: boolean } | undefined)?.isError === true);
    checks.push({ id: "L2.bad_input", status: clean ? "pass" : "fail", tool: tool.name, durationMs: bx.ms, detail: clean ? undefined : "invalid arguments were accepted or answered without a clean error", evidence: { arguments: bad, raw: bx.raw } });
  }

  if (!checks.some((c) => c.id === "L2.timeout")) {
    checks.push({ id: "L2.timeout", status: called > 0 ? "pass" : "skipped", detail: called > 0 ? `${called} calls answered within ${callTimeoutMs} ms` : "no calls made" });
  }
  return { checks };
}
