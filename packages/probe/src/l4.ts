import type { BrowserCorsFacts } from "./layers/b0";

export interface AgenticWebFacts {
  peerPolicyMode?: string;
  allowedPeersCount?: number;
  allowedPeers?: string[];
  routerBaseUrl?: string;
  byokSupported?: boolean;
  actionCount?: number;
  bridgeDeclared?: boolean;
  bridgeFrameable?: boolean;
  slyDataDeclared?: boolean;
}

/** L4 and B0 facts. They describe a target and never enter a verdict. */
export interface Facts {
  transport: string;
  authModel: "none" | "bearer" | "basic" | "oauth" | "other";
  credentialsInUrl: boolean;
  tls?: { protocol: string | null; validTo?: string; daysToExpiry?: number };
  capabilities: string[];
  toolAnnotations: { readOnly: number; destructive: number; unmarked: number };
  browserCors?: BrowserCorsFacts;
  agenticWeb?: AgenticWebFacts;
  toolsHash?: string;
}

export interface FactsInput {
  url?: string;
  transport: string;
  authChallenge?: string;
  tls?: { protocol: string | null; validTo?: string };
  capabilities?: Record<string, unknown>;
  tools: { name: string; annotations?: Record<string, unknown> }[];
  browserCors?: BrowserCorsFacts;
  agenticWeb?: AgenticWebFacts;
  toolsHash?: string;
  now?: number;
}

export function collectFacts(i: FactsInput): Facts {
  const c = i.authChallenge;
  const authModel: Facts["authModel"] = !c ? "none" : /resource_metadata|oauth|authorization_uri/i.test(c) ? "oauth" : /^\s*bearer/i.test(c) ? "bearer" : /^\s*basic/i.test(c) ? "basic" : "other";
  let credentialsInUrl = false;
  try { for (const k of new URL(i.url ?? "").searchParams.keys()) if (/key|token|secret|password|auth|sig/i.test(k)) credentialsInUrl = true; } catch { /* not a URL */ }
  const validTo = i.tls?.validTo ? Date.parse(i.tls.validTo) : NaN;
  const annotations = { readOnly: 0, destructive: 0, unmarked: 0 };
  for (const t of i.tools) {
    const a = t.annotations ?? {};
    if (a.destructiveHint === true) annotations.destructive++;
    else if (a.readOnlyHint === true) annotations.readOnly++;
    else annotations.unmarked++;
  }
  return {
    transport: i.transport,
    authModel,
    credentialsInUrl,
    ...(i.tls ? { tls: { protocol: i.tls.protocol, validTo: i.tls.validTo, ...(Number.isNaN(validTo) ? {} : { daysToExpiry: Math.floor((validTo - (i.now ?? Date.now())) / 86_400_000) }) } } : {}),
    capabilities: Object.keys(i.capabilities ?? {}).sort(),
    toolAnnotations: annotations,
    ...(i.browserCors ? { browserCors: i.browserCors } : {}),
    ...(i.agenticWeb ? { agenticWeb: i.agenticWeb } : {}),
    ...(i.toolsHash ? { toolsHash: i.toolsHash } : {}),
  };
}
