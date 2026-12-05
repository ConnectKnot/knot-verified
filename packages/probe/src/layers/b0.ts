import { safeRequest, type SafeRequestOptions } from "../net/guard";

export interface BrowserCorsFacts {
  preflightAllowed: boolean;
  allowOrigin: string | null;
  exposesSessionId: boolean;
  httpStatus?: number;
}

const ORIGIN = "https://connectknot.com";

/** Checks whether a remote endpoint responds to a cross-origin browser preflight. Never throws. */
export async function probeBrowserCors(url: string, net?: SafeRequestOptions): Promise<BrowserCorsFacts> {
  try {
    const res = await safeRequest(url, {
      ...net,
      method: "OPTIONS",
      headers: {
        origin: ORIGIN,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, mcp-session-id, mcp-protocol-version",
      },
      timeoutMs: 5000,
    });
    res.abort();
    const rawOrigin = res.headers["access-control-allow-origin"];
    const allowOrigin = typeof rawOrigin === "string" ? rawOrigin : Array.isArray(rawOrigin) ? rawOrigin[0] ?? null : null;
    const rawExpose = res.headers["access-control-expose-headers"];
    const exposeStr = Array.isArray(rawExpose) ? rawExpose.join(", ") : String(rawExpose ?? "");
    const preflightAllowed = res.status >= 200 && res.status < 300 && (allowOrigin === "*" || allowOrigin === ORIGIN);
    const exposesSessionId = /\*|mcp-session-id/i.test(exposeStr);
    return { preflightAllowed, allowOrigin, exposesSessionId, httpStatus: res.status };
  } catch {
    return { preflightAllowed: false, allowOrigin: null, exposesSessionId: false };
  }
}
