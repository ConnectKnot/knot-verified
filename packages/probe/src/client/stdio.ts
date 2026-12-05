import { spawn, type ChildProcess } from "node:child_process";
import { performance } from "node:perf_hooks";
import { clip, type Exchange, type JsonRpcMessage, type McpClient } from "./types";

export interface StdioSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** Container image when the spec runs under docker. */
  image?: string;
}

export interface StdioOptions {
  timeoutMs?: number;
  /** First request may include package install time. */
  startupTimeoutMs?: number;
  onClose?: () => Promise<void> | void;
}

/** Newline-delimited JSON-RPC over a child process. The child never inherits our environment. */
export class StdioMcpClient implements McpClient {
  readonly transport = "stdio" as const;
  readonly exchanges: Exchange[] = [];
  protocolVersion?: string;
  private proc?: ChildProcess;
  private seq = 0;
  private buf = "";
  private stderr = "";
  private waiting = new Map<number, (m: JsonRpcMessage | { __exit: string }) => void>();
  private failure?: { code: string; message: string };
  private first = true;
  constructor(private spec: StdioSpec, private opts: StdioOptions = {}) {}

  stderrTail(): string { return this.stderr.slice(-2000); }

  private start(): void {
    if (this.proc || this.failure) return;
    try {
      this.proc = spawn(this.spec.command, this.spec.args, { env: { PATH: process.env.PATH ?? "", ...this.spec.env }, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) { this.failure = { code: "spawn_failed", message: (e as Error).message }; return; }
    const p = this.proc;
    p.on("error", (e) => { this.failure = { code: "spawn_failed", message: e.message }; this.flush(); });
    p.stdin?.on("error", () => { /* process gone; exit handler reports it */ });
    p.stderr?.on("data", (d) => { this.stderr = (this.stderr + d.toString()).slice(-8000); });
    p.stdout?.on("data", (d) => {
      this.buf += d.toString();
      let i: number;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        try {
          const m = JSON.parse(line) as JsonRpcMessage;
          if (typeof m.id === "number" && this.waiting.has(m.id) && !("method" in m)) this.waiting.get(m.id)!(m);
        } catch { /* a non-JSON line is not a reply */ }
      }
    });
    p.on("exit", (code, signal) => {
      this.failure ??= { code: "process_exited", message: `exited with ${signal ?? code}; stderr: ${clip(this.stderr.slice(-500), 500)}` };
      this.flush();
    });
  }

  private flush(): void {
    for (const resolve of this.waiting.values()) resolve({ __exit: this.failure?.code ?? "process_exited" });
    this.waiting.clear();
  }

  async request(method: string, params?: unknown, o: { timeoutMs?: number } = {}): Promise<Exchange> {
    const requestId = ++this.seq;
    const ex: Exchange = { method, requestId, ms: 0 };
    const t0 = performance.now();
    this.start();
    const timeoutMs = o.timeoutMs ?? (this.first ? this.opts.startupTimeoutMs : undefined) ?? this.opts.timeoutMs ?? 10000;
    this.first = false;
    if (this.failure) {
      ex.netError = { ...this.failure };
    } else {
      const reply = new Promise<JsonRpcMessage | { __exit: string }>((resolve) => this.waiting.set(requestId, resolve));
      this.proc!.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id: requestId, method, ...(params === undefined ? {} : { params }) }) + "\n");
      let timer: NodeJS.Timeout;
      const timeout = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), timeoutMs); });
      const got = await Promise.race([reply, timeout]);
      clearTimeout(timer!);
      this.waiting.delete(requestId);
      if (got === "timeout") ex.netError = { code: "timeout", message: `no reply within ${timeoutMs} ms` };
      else if ("__exit" in got) ex.netError = { ...(this.failure ?? { code: got.__exit, message: "process exited" }) };
      else { ex.message = got; ex.raw = clip(JSON.stringify(got)); }
    }
    ex.ms = Math.round(performance.now() - t0);
    this.exchanges.push(ex);
    return ex;
  }

  async notify(method: string, params?: unknown): Promise<void> {
    this.start();
    if (this.failure || !this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) }) + "\n");
  }

  async close(): Promise<void> {
    this.proc?.kill("SIGKILL");
    try { await this.opts.onClose?.(); } catch { /* best effort */ }
  }
}

/** True when stderr says the server cannot start without credentials. */
export function detectsMissingCredentials(text: string): boolean {
  return /kubeconfig|no current-context|[A-Z][A-Z0-9_]{3,}\b[^\n]{0,30}\bis not configured|\b401\b|unauthori[sz]ed|not logged in|login required|(api[_ -]?key|token|secret|credential|password)\b[^\n]{0,60}\b(required|missing|not set|must be|invalid)|\b(set|provide|export|missing|requires?)\b[^\n]{0,40}\b(api[_ -]?key|[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD))\b|\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET)\b[^\n]{0,40}\b(required|missing|not set)/i.test(text);
}

/** From a pinned package spec ("npm:name@1.2.3", "pypi:name@1.2.3") to the command a container runs. */
export interface LaunchSettings { bin?: string; args?: string[] }

export function stdioSpecFor(packageSpec: string, launchSettings?: LaunchSettings | null): StdioSpec {
  const launch = launchSettings ?? {};
  const [kind, rest = ""] = [packageSpec.slice(0, packageSpec.indexOf(":")), packageSpec.slice(packageSpec.indexOf(":") + 1)];
  if (kind === "oci") {
    const tag = rest.slice(rest.lastIndexOf(":") + 1);
    if (!rest.includes(":") || tag.includes("/") || tag === "latest") throw new Error(`image must be pinned to a tag: ${packageSpec}`);
    return { image: rest, command: "", args: launch.args ?? [] };
  }
  const at = rest.lastIndexOf("@");
  if (kind !== "npm" && kind !== "pypi") throw new Error(`unsupported package type ${kind}`);
  if (at <= 0) throw new Error(`package must be pinned to a version: ${packageSpec}`);
  const name = rest.slice(0, at);
  const version = rest.slice(at + 1);
  const extra = launch.args ?? [];
  if (kind === "npm") return { image: "node:22-slim", command: "npx", args: ["-y", `${name}@${version}`, ...extra] };
  const image = "ghcr.io/astral-sh/uv:python3.12-bookworm";
  if (launch.bin) return { image, command: "uvx", args: ["--from", `${name}==${version}`, launch.bin, ...extra] };
  return { image, command: "uvx", args: [`${name}==${version}`, ...extra] };
}

/**
 * docker run arguments for a stdio server: no mounts, no secrets, no extra privileges, small limits.
 * Network stays on so tools that read the web can answer. The VM blocks the metadata address.
 */
export function dockerRunArgs(spec: StdioSpec, name: string): string[] {
  if (!spec.image) throw new Error("spec has no image");
  return [
    "run", "--rm", "-i", "--name", name,
    "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pids-limit=256", "--memory=1g", "--cpus=1", "--user=65532:65532",
    "--tmpfs", "/tmp:rw,exec,nosuid,size=768m",
    "-e", "HOME=/tmp", "-e", "npm_config_cache=/tmp/.npm", "-e", "UV_CACHE_DIR=/tmp/.uv", "-e", "XDG_CACHE_HOME=/tmp/.cache", "-e", "CI=1",
    spec.image, ...(spec.command ? [spec.command] : []), ...spec.args,
  ];
}
