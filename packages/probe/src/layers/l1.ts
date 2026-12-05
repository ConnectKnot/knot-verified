import { checkSchema } from "../schema";
import type { McpClient, Exchange } from "../client/types";
import type { CheckResult } from "../types";
import type { L0Outcome } from "./l0";

export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export interface L1Outcome {
  checks: CheckResult[];
  tools: ToolDef[];
}

const nonEmpty = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const resultOf = (ex: Exchange) => (ex.message && ex.message.jsonrpc === "2.0" && ex.message.result && typeof ex.message.result === "object" ? (ex.message.result as Record<string, unknown>) : undefined);

async function listAll(client: McpClient, method: string, key: string): Promise<{ items: unknown[]; ok: boolean; detail?: string; ex?: Exchange }> {
  const items: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const ex = await client.request(method, cursor ? { cursor } : {});
    const r = resultOf(ex);
    if (!r || !Array.isArray(r[key])) return { items, ok: false, detail: ex.netError ? ex.netError.code : ex.message?.error ? `error ${JSON.stringify(ex.message.error).slice(0, 200)}` : `no ${key} array in result`, ex };
    items.push(...(r[key] as unknown[]));
    if (typeof r.nextCursor === "string" && r.nextCursor) cursor = r.nextCursor; else break;
  }
  return { items, ok: true };
}

export async function runL1(client: McpClient, l0: L0Outcome): Promise<L1Outcome> {
  const checks: CheckResult[] = [];
  const caps = (l0.init?.capabilities ?? {}) as Record<string, unknown>;
  await client.notify("notifications/initialized");

  const info = l0.init?.serverInfo;
  const infoOk = !!info && nonEmpty(info.name) && nonEmpty(info.version);
  checks.push({ id: "L1.server_info", status: infoOk ? "pass" : "fail", detail: infoOk ? `${String(info!.name)} ${String(info!.version)}` : `serverInfo ${JSON.stringify(info ?? null)}` });

  let tools: ToolDef[] = [];
  if (caps.tools) {
    const t = await listAll(client, "tools/list", "tools");
    checks.push({ id: "L1.tools_list", status: t.ok ? "pass" : "fail", detail: t.ok ? `${t.items.length} tools` : t.detail });
    tools = t.items.filter((x): x is ToolDef => !!x && typeof x === "object") as ToolDef[];
    if (t.ok) {
      const problems: string[] = [];
      for (const tool of t.items as ToolDef[]) {
        if (!tool || !nonEmpty(tool.name)) { problems.push("tool without a name"); continue; }
        const schema = tool.inputSchema;
        if (!schema || typeof schema !== "object" || Array.isArray(schema)) { problems.push(`${tool.name}: inputSchema missing`); continue; }
        const sc = checkSchema(schema);
        if (!sc.ok) problems.push(`${tool.name}: invalid JSON Schema (${sc.error})`);
        else if ((schema as { type?: unknown }).type !== "object") problems.push(`${tool.name}: inputSchema root type is not object`);
      }
      checks.push({ id: "L1.tool_schemas", status: problems.length ? "fail" : "pass", detail: problems.length ? problems.slice(0, 10).join("; ") : `${t.items.length} schemas valid` });
    } else checks.push({ id: "L1.tool_schemas", status: "skipped", detail: "tools/list failed" });
  } else {
    checks.push({ id: "L1.tools_list", status: "skipped", detail: "tools capability not declared" }, { id: "L1.tool_schemas", status: "skipped" });
  }

  for (const [cap, method, key, id, req] of [
    ["resources", "resources/list", "resources", "L1.resources_list", ["uri", "name"]],
    ["prompts", "prompts/list", "prompts", "L1.prompts_list", ["name"]],
  ] as const) {
    if (!caps[cap]) { checks.push({ id, status: "skipped", detail: `${cap} capability not declared` }); continue; }
    const r = await listAll(client, method, key);
    const bad = r.ok ? r.items.filter((i) => !i || typeof i !== "object" || req.some((f) => !nonEmpty((i as Record<string, unknown>)[f]))) : [];
    checks.push({ id, status: r.ok && bad.length === 0 ? "pass" : "fail", detail: r.ok ? (bad.length ? `${bad.length} entries missing ${req.join(" or ")}` : `${r.items.length} entries`) : r.detail });
  }

  const unk = await client.request("knot/verified-probe-unknown-method");
  const code = unk.message?.error?.code;
  const unkOk = unk.message?.jsonrpc === "2.0" && code === -32601;
  checks.push({ id: "L1.unknown_method", status: unkOk ? "pass" : "fail", durationMs: unk.ms, detail: unkOk ? undefined : unk.netError ? unk.netError.code : `expected JSON-RPC error -32601, got ${unk.raw ? unk.raw.slice(0, 160) : `http ${unk.httpStatus}`}`, evidence: { httpStatus: unk.httpStatus, raw: unk.raw } });

  const bad = client.exchanges.filter((e) => e.message && !(e.message.jsonrpc === "2.0" && e.message.id === e.requestId && ("result" in e.message !== "error" in e.message)));
  checks.push({ id: "L1.envelope", status: bad.length ? "fail" : "pass", detail: bad.length ? `${bad.length} replies are not valid JSON-RPC 2.0 for their request: ${bad.map((b) => b.method).join(", ")}` : `${client.exchanges.filter((e) => e.message).length} replies valid` });
  return { checks, tools };
}
