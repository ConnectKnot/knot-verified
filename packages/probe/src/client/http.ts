import { performance } from "node:perf_hooks";
import { ProbeNetError, readBody, safeRequest, type SafeRequestOptions } from "../net/guard";
import { PROBE_VERSION } from "../types";
import { clip, type Exchange, type JsonRpcMessage, type McpClient } from "./types";

export const LATEST_PROTOCOL = "2025-11-25";

export interface HttpClientOptions {
  net?: SafeRequestOptions;
  timeoutMs?: number;
}

/** Streamable HTTP client. Reads JSON or event-stream replies until the matching message. */
export class HttpMcpClient implements McpClient {
  readonly transport = "streamable-http" as const;
  readonly exchanges: Exchange[] = [];
  private seq = 0;
  private sessionId?: string;
  protocolVersion?: string;
  constructor(private url: string, private opts: HttpClientOptions = {}) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": `KnotVerifiedProbe/${PROBE_VERSION} (+https://connectknot.com/verified)`,
    };
    if (this.sessionId) h["mcp-session-id"] = this.sessionId;
    if (this.protocolVersion) h["mcp-protocol-version"] = this.protocolVersion;
    return h;
  }

  async request(method: string, params?: unknown, o: { timeoutMs?: number } = {}): Promise<Exchange> {
    const requestId = ++this.seq;
    const timeoutMs = o.timeoutMs ?? this.opts.timeoutMs ?? 10000;
    const ex: Exchange = { method, requestId, ms: 0 };
    const t0 = performance.now();
    try {
      const body = JSON.stringify({ jsonrpc: "2.0", id: requestId, method, ...(params === undefined ? {} : { params }) });
      const res = await safeRequest(this.url, { ...this.opts.net, method: "POST", headers: this.headers(), body, timeoutMs });
      ex.httpStatus = res.status;
      ex.tls = res.tls;
      ex.contentType = String(res.headers["content-type"] ?? "");
      const sid = res.headers["mcp-session-id"];
      if (typeof sid === "string") this.sessionId = sid;
      if (res.status === 401 || res.status === 403) {
        ex.authChallenge = String(res.headers["www-authenticate"] ?? "");
        ex.raw = clip((await readBody(res, 20000).catch(() => Buffer.alloc(0))).toString());
      } else if (ex.contentType.includes("text/event-stream")) {
        const { raw, message } = await this.readEventStream(res, requestId, timeoutMs - (performance.now() - t0));
        ex.raw = clip(raw);
        ex.message = message;
      } else {
        const text = (await readBody(res)).toString();
        ex.raw = clip(text);
        try { ex.message = JSON.parse(text) as JsonRpcMessage; } catch { /* not JSON: left without a message */ }
      }
    } catch (e) {
      const err = e instanceof ProbeNetError ? e : new ProbeNetError("network_error", (e as Error).message);
      ex.netError = { code: err.code, message: err.message };
    }
    ex.ms = Math.round(performance.now() - t0);
    this.exchanges.push(ex);
    return ex;
  }

  private async readEventStream(res: Awaited<ReturnType<typeof safeRequest>>, id: number, budgetMs: number) {
    let buf = "";
    let raw = "";
    const deadline = new Promise<never>((_, rej) => setTimeout(() => { res.abort(); rej(new ProbeNetError("timeout", "event stream ended no reply in time")); }, Math.max(budgetMs, 1)));
    const read = (async () => {
      for await (const chunk of res.stream) {
        buf += (chunk as Buffer).toString();
        raw += (chunk as Buffer).toString();
        if (raw.length > 2_000_000) { res.abort(); throw new ProbeNetError("body_too_large", "event stream too large"); }
        let idx: number;
        while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
          const event = buf.slice(0, idx);
          buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
          const data = event.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
          if (!data) continue;
          try {
            const message = JSON.parse(data) as JsonRpcMessage;
            if (message.id === id || (message.id === null && message.error)) { res.abort(); return { raw, message }; }
          } catch { /* ignore non-JSON events */ }
        }
      }
      return { raw, message: undefined as JsonRpcMessage | undefined };
    })().catch((e) => { if ((e as { code?: string }).code === "ECONNRESET" || (e as Error).name === "AbortError") return { raw, message: undefined }; throw e; });
    return Promise.race([read, deadline]);
  }

  async notify(method: string, params?: unknown): Promise<void> {
    try {
      const body = JSON.stringify({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
      const res = await safeRequest(this.url, { ...this.opts.net, method: "POST", headers: this.headers(), body, timeoutMs: this.opts.timeoutMs ?? 10000 });
      res.abort();
    } catch { /* a failed notification is visible through later requests */ }
  }

  async close(): Promise<void> {
    if (!this.sessionId) return;
    try {
      const res = await safeRequest(this.url, { ...this.opts.net, method: "DELETE", headers: this.headers(), timeoutMs: 3000 });
      res.abort();
    } catch { /* best effort */ }
  }
}
