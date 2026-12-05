export interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown; data?: unknown };
  method?: unknown;
}

/** One request and what came back. Kept verbatim (truncated) as public evidence. */
export interface Exchange {
  method: string;
  requestId: number;
  ms: number;
  httpStatus?: number;
  contentType?: string;
  raw?: string;
  message?: JsonRpcMessage;
  netError?: { code: string; message: string };
  /** WWW-Authenticate value on 401 or 403. */
  authChallenge?: string;
  tls?: { protocol: string | null; validTo?: string; authorized: boolean };
}

export interface McpClient {
  readonly transport: "streamable-http" | "stdio";
  readonly exchanges: Exchange[];
  request(method: string, params?: unknown, opts?: { timeoutMs?: number }): Promise<Exchange>;
  notify(method: string, params?: unknown): Promise<void>;
  /** Set after initialize so later requests carry the negotiated version. */
  protocolVersion?: string;
  close(): Promise<void>;
}

export const RAW_LIMIT = 4000;
export const clip = (s: string, n = RAW_LIMIT) => (s.length > n ? s.slice(0, n) + "…[truncated]" : s);
