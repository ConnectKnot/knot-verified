import { createHash } from "node:crypto";
import type { ServerView } from "./site/types";

export interface AgentFactsReceipt {
  schema: string;
  id: string;
  slug: string;
  surface: "mcp" | "agentic_web";
  subject: {
    name: string;
    author: string;
    kind: "remote" | "stdio";
    endpointUrl?: string;
    manifestUrl?: string;
    sourceUrl: string;
    repoUrl?: string;
  };
  verdict: {
    status: string;
    reason?: string;
    checkedAt?: string;
    methodologyVersion?: string;
    version?: string;
    failedChecks: string[];
    untestedTools: number;
  };
  telemetry30d: ServerView["l3"];
  facts: ServerView["current"] extends { facts: infer F } ? F : Record<string, unknown>;
  evidenceSha256: string;
  generatedAt: string;
  verifyUrl: string;
  rawRunsUrl: string;
}

/** Deterministic, NANDA-interoperable empirical measurement attestation per listed target. */
export function buildAgentFacts(view: ServerView, generatedAt: string): AgentFactsReceipt {
  const surface = view.surface ?? "mcp";
  const prefix = surface === "agentic_web" ? "agents" : "servers";
  const canonical = JSON.stringify({
    slug: view.slug,
    surface,
    current: view.current ? {
      verdict: view.current.verdict,
      reason: view.current.reason,
      checkedAt: view.current.checkedAt,
      methodologyVersion: view.current.methodologyVersion,
      serverVersion: view.current.serverVersion ?? null,
      checks: view.current.checks.map((c) => ({ id: c.id, status: c.status, tool: c.tool ?? null, detail: c.detail ?? null })),
    } : null,
    l3: view.l3,
  });
  const evidenceSha256 = createHash("sha256").update(canonical).digest("hex");

  return {
    schema: "https://connectknot.com/verified/schema/agentfacts-v1.json",
    id: `urn:knot-verified:${surface}:${view.slug}`,
    slug: view.slug,
    surface,
    subject: {
      name: view.name,
      author: view.author,
      kind: view.kind,
      ...(view.endpointUrl ? { endpointUrl: view.endpointUrl } : {}),
      ...(view.manifestUrl ? { manifestUrl: view.manifestUrl } : {}),
      sourceUrl: view.sourceUrl,
      ...(view.repoUrl ? { repoUrl: view.repoUrl } : {}),
    },
    verdict: {
      status: view.current?.verdict ?? "not_yet_checked",
      ...(view.current?.reason ? { reason: view.current.reason } : {}),
      ...(view.current?.checkedAt ? { checkedAt: view.current.checkedAt } : {}),
      ...(view.current?.methodologyVersion ? { methodologyVersion: view.current.methodologyVersion } : {}),
      ...(view.current?.serverVersion ? { version: view.current.serverVersion } : {}),
      failedChecks: view.current?.failedChecks ?? [],
      untestedTools: view.current?.untestedTools ?? 0,
    },
    telemetry30d: view.l3,
    facts: (view.current?.facts ?? {}) as AgentFactsReceipt["facts"],
    evidenceSha256,
    generatedAt,
    verifyUrl: `https://connectknot.com/verified/${prefix}/${view.slug}`,
    rawRunsUrl: `https://connectknot.com/verified/${prefix}/${view.slug}.runs.json`,
  };
}
