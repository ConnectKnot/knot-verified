import type { Facts } from "../l4";
import type { L3 } from "../l3";
import type { PolicySummary } from "../policy-drift";
import type { CheckResult, Surface, Verdict } from "../types";

export interface ServerView {
  slug: string;
  surface?: Surface;
  name: string;
  author: string;
  category: string;
  tier: string;
  kind: "remote" | "stdio";
  endpointUrl?: string;
  manifestUrl?: string;
  packageSpec?: string;
  sourceUrl: string;
  repoUrl?: string;
  /** Shown beside a listing and never read by any verdict. */
  enrichment: { stars?: number; downloads?: { source: string; lastMonth: number } };
  current?: {
    verdict: Verdict;
    reason: string;
    failedChecks: string[];
    untestedTools: number;
    checkedAt: string;
    methodologyVersion: string;
    serverVersion?: string;
    checks: CheckResult[];
    metrics: Record<string, unknown>;
    facts: Partial<Facts>;
  };
  l3: L3;
  policy?: PolicySummary;
  /** Last 30 days, newest first, without raw evidence. */
  history: { startedAt: string; runKind: "full" | "l0"; l0Ok: boolean; verdict?: Verdict }[];
}

export interface SiteData {
  generatedAt: string;
  methodologyVersion: string;
  environment: "staging" | "production";
  servers: ServerView[];
  /** Raw check runs for the last 30 days by slug, newest first. Published as one file per server. */
  rawRuns?: Record<string, unknown[]>;
}

export const SITE = "https://connectknot.com";
