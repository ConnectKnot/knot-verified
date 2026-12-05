// Tiny stdio MCP server for tests. MODE=healthy | needs_key | garbage | exit_silently
import readline from "node:readline";
const mode = process.env.MODE || "healthy";
if (mode === "needs_key") { console.error("Error: BRAVE_API_KEY environment variable is required"); process.exit(1); }
if (mode === "exit_silently") process.exit(0);
const rl = readline.createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\n");
rl.on("line", (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (mode === "garbage") return process.stdout.write("not json\n");
  switch (m.method) {
    case "initialize": return send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake-stdio", version: "0.0.1" } } });
    case "tools/list": return send({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "get_time", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } }] } });
    case "tools/call": return send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "12:00" }] } });
    default: return send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  }
});
