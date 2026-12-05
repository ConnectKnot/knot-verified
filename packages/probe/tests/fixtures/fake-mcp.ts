import http from "node:http";

/**
 * A configurable local MCP server (streamable HTTP) for tests. Every tools/call is recorded so a
 * test can prove which tools the probe did and did not invoke.
 */
export type FakeMode = "healthy" | "sse" | "bad_schema" | "bad_unknown_method" | "bad_envelope" | "auth" | "http500" | "not_mcp" | "slow_call" | "bad_input_accepted" | "old_protocol" | "no_server_info" | "internal_error";

export const TOOLS = [
  { name: "get_weather", description: "Current weather for a city.", annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: { city: { type: "string", enum: ["Paris", "Tokyo"] } }, required: ["city"], additionalProperties: false } },
  { name: "list_things", description: "List things.", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } },
  { name: "delete_item", description: "Delete an item.", annotations: { destructiveHint: true }, inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "send_message", description: "Send a message to a user.", inputSchema: { type: "object", properties: { to: { type: "string" }, text: { type: "string" } }, required: ["to", "text"] } },
  // Annotated read-only by mistake. The name check must still keep it from being called.
  { name: "create_issue", description: "Create an issue.", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
];

export interface FakeHandle { url: string; calls: string[]; requests: string[]; close(): Promise<void>; }

export async function startFake(mode: FakeMode = "healthy", opts: { tools?: unknown[]; noResources?: boolean } = {}): Promise<FakeHandle> {
  const calls: string[] = [];
  const requests: string[] = [];
  const tools = opts.tools ?? (mode === "bad_schema" ? [{ name: "broken", inputSchema: { type: "banana" } }] : TOOLS);
  const server = http.createServer((req, res) => {
    if (mode === "http500") { res.statusCode = 500; return res.end("boom"); }
    if (mode === "auth") { res.statusCode = 401; res.setHeader("www-authenticate", 'Bearer resource_metadata="https://x.test/.well-known/oauth-protected-resource"'); return res.end(); }
    if (mode === "not_mcp") { res.setHeader("content-type", "text/html"); return res.end("<html>hello</html>"); }
    if (req.method === "GET") { res.statusCode = 405; return res.end(); }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let msg: { id?: number; method: string; params?: Record<string, unknown> };
      try { msg = JSON.parse(raw); } catch { res.statusCode = 400; return res.end(); }
      requests.push(msg.method);
      if (msg.id === undefined) { res.statusCode = 202; return res.end(); }
      const send = (body: unknown, extra: Record<string, string> = {}) => {
        const id = mode === "bad_envelope" ? 9999 : msg.id;
        const payload = JSON.stringify(typeof body === "object" && body && "error" in body ? { jsonrpc: "2.0", id, ...body } : { jsonrpc: "2.0", id, result: body });
        for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
        if (mode === "sse") { res.setHeader("content-type", "text/event-stream"); return res.write(`event: message\ndata: ${payload}\n\n`); }
        res.setHeader("content-type", "application/json"); res.end(payload);
      };
      switch (msg.method) {
        case "initialize":
          return send({
            protocolVersion: mode === "old_protocol" ? "1999-01-01" : "2025-06-18",
            capabilities: { tools: {}, ...(opts.noResources ? {} : { resources: {}, prompts: {} }) },
            ...(mode === "no_server_info" ? {} : { serverInfo: { name: "fake", version: "1.2.3" } }),
          }, { "mcp-session-id": "sess-1" });
        case "tools/list": return send({ tools });
        case "resources/list": return send({ resources: [{ uri: "file:///a", name: "a" }] });
        case "prompts/list": return send({ prompts: [{ name: "p" }] });
        case "tools/call": {
          const name = String(msg.params?.name);
          calls.push(name);
          if (mode === "slow_call") return; // never answers
          if (mode === "internal_error") return send({ error: { code: -32603, message: "failed to read: file does not exist" } });
          const tool = TOOLS.find((t) => t.name === name);
          const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
          if (tool?.name === "get_weather" && !["Paris", "Tokyo"].includes(String(args.city)) && mode !== "bad_input_accepted") {
            return send({ error: { code: -32602, message: "invalid city" } });
          }
          return send({ content: [{ type: "text", text: "ok" }] });
        }
        default:
          if (mode === "bad_unknown_method") return send({ ok: true });
          return send({ error: { code: -32601, message: "Method not found" } });
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/mcp`, calls, requests, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

/** A URL that refuses connections. */
export async function deadUrl(): Promise<string> {
  const s = http.createServer().listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  const port = (s.address() as { port: number }).port;
  await new Promise((r) => s.close(r));
  return `http://127.0.0.1:${port}/mcp`;
}
