import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";

/** Reason codes appear in raw results, so they are stable strings. */
export class ProbeNetError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const blocked = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(addr, bits, "ipv4");
for (const [addr, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["64:ff9b::", 96]] as const) {
  blocked.addSubnet(addr, bits, "ipv6");
}

/** True for any address a probe must never connect to. */
export function isBlockedAddress(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return blocked.check(mapped[1], "ipv4");
  const family = net.isIP(ip);
  if (!family) return true;
  return blocked.check(ip, family === 4 ? "ipv4" : "ipv6");
}

export interface SafeRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Tests only. Real runs leave both unset: https and public addresses. */
  allowHttp?: boolean;
  allowAddress?: (ip: string) => boolean;
  limiter?: HostRateLimiter;
  signal?: AbortSignal;
}

export interface SafeResponse {
  status: number;
  headers: IncomingHttpHeaders;
  finalUrl: string;
  stream: IncomingMessage;
  /** Resolved address the connection used. */
  address: string;
  tls?: { protocol: string | null; validTo?: string; authorized: boolean };
  abort(): void;
}

/** Per-host minimum interval between requests. */
export class HostRateLimiter {
  private next = new Map<string, number>();
  constructor(private minIntervalMs = 1000) {}
  async wait(host: string): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.next.get(host) ?? 0);
    this.next.set(host, at + this.minIntervalMs);
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}

function checkUrl(u: URL, opts: SafeRequestOptions): void {
  if (u.username || u.password) throw new ProbeNetError("credentials_in_url", "URL carries credentials");
  if (u.protocol !== "https:" && !(opts.allowHttp && u.protocol === "http:")) throw new ProbeNetError("scheme_not_allowed", `scheme ${u.protocol} not allowed`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const allow = opts.allowAddress ?? ((ip) => !isBlockedAddress(ip));
  if (net.isIP(host) && !allow(host)) throw new ProbeNetError("blocked_address", `address ${host} is not public`);
}

/**
 * Connects only to addresses that pass the check, and validates at connect time through the
 * lookup hook, so a name that changes its answer between check and connect (DNS rebinding) is refused.
 */
export async function safeRequest(rawUrl: string, opts: SafeRequestOptions = {}): Promise<SafeResponse> {
  const maxRedirects = opts.maxRedirects ?? 3;
  const allow = opts.allowAddress ?? ((ip: string) => !isBlockedAddress(ip));
  let url = new URL(rawUrl);
  let method = opts.method ?? "GET";
  let body = opts.body;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    checkUrl(url, opts);
    if (opts.limiter) await opts.limiter.wait(url.hostname);
    const res = await once(url, method, body, opts, allow);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      res.abort();
      url = new URL(res.headers.location as string, url);
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) { method = "GET"; body = undefined; }
      continue;
    }
    return res;
  }
  throw new ProbeNetError("too_many_redirects", `more than ${maxRedirects} redirects`);
}

function once(url: URL, method: string, body: string | undefined, opts: SafeRequestOptions, allow: (ip: string) => boolean): Promise<SafeResponse> {
  return new Promise((resolve, reject) => {
    let address = "";
    const lookup = (hostname: string, options: dns.LookupOptions, cb: (err: Error | null, address: string | dns.LookupAddress[], family?: number) => void) => {
      dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
        if (err) return cb(err, "", 0);
        const list = addrs as dns.LookupAddress[];
        const bad = list.find((a) => !allow(a.address));
        if (bad || list.length === 0) return cb(new ProbeNetError("blocked_address", `address ${bad?.address ?? "none"} is not public`), "", 0);
        address = list[0].address;
        if (options.all) return cb(null, list);
        cb(null, list[0].address, list[0].family);
      });
    };
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, { method, headers: opts.headers, lookup: lookup as never, signal: opts.signal }, (res) => {
      clearTimeout(timer);
      const sock = res.socket as import("node:tls").TLSSocket;
      const tls = typeof sock.getProtocol === "function" ? { protocol: sock.getProtocol(), validTo: sock.getPeerCertificate?.()?.valid_to, authorized: sock.authorized } : undefined;
      resolve({ status: res.statusCode ?? 0, headers: res.headers, finalUrl: url.toString(), stream: res, address, tls, abort: () => req.destroy() });
    });
    const timer = setTimeout(() => { req.destroy(); reject(new ProbeNetError("timeout", `no response within ${opts.timeoutMs ?? 10000} ms`)); }, opts.timeoutMs ?? 10000);
    req.on("error", (e) => {
      clearTimeout(timer);
      reject(e instanceof ProbeNetError ? e : (e as { cause?: unknown }).cause instanceof ProbeNetError ? (e as { cause: ProbeNetError }).cause : new ProbeNetError(codeFor(e), e.message));
    });
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function codeFor(e: Error & { code?: string }): string {
  if (e.code === "ENOTFOUND" || e.code === "EAI_AGAIN") return "dns_failed";
  if (e.code === "ECONNREFUSED") return "connection_refused";
  if (e.code === "ECONNRESET") return "connection_reset";
  if (e.code && /CERT|TLS|SSL|ERR_TLS/.test(e.code)) return "tls_failed";
  if (e.name === "AbortError") return "aborted";
  return e.code ? e.code.toLowerCase() : "network_error";
}

export async function readBody(res: SafeResponse, maxBytes = 2_000_000): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of res.stream) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) { res.abort(); throw new ProbeNetError("body_too_large", `body exceeds ${maxBytes} bytes`); }
      chunks.push(chunk as Buffer);
    }
  } catch (e) {
    if (e instanceof ProbeNetError) throw e;
    throw new ProbeNetError(codeFor(e as Error), (e as Error).message);
  }
  return Buffer.concat(chunks);
}
