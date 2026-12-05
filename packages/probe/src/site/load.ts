import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { computeL3, type RunSummary } from "../l3";
import { computePolicySummary } from "../policy-drift";
import type { ProbeRun } from "../probe";
import { registryTargetToSeed, type RegistryTarget } from "../registry";
import { candidateToServer, type Candidate, type VersionResolver } from "../seed";
import { METHODOLOGY_VERSION, type Surface } from "../types";
import { deriveVerdict } from "../verdict";
import type { ServerView, SiteData } from "./types";

type CandidateWithEnrichment = Candidate & { stars?: number | null; downloads?: [string, number | null] | null };

export interface LoadInput {
  spoolDir: string;
  candidates?: CandidateWithEnrichment[];
  registryTargets?: RegistryTarget[];
  now?: number;
  environment: "staging" | "production";
  resolveVersion: VersionResolver;
}

const DAY = 86_400_000;
const l0Ok = (r: ProbeRun) => r.signals.authRequired || r.l0Attempts[r.l0Attempts.length - 1] === true;

/**
 * Builds the site data from runs saved by the runner, with no database. The verdict is derived here from
 * the checks, and any verdict stored in a file is ignored.
 */
export async function loadFromSpool(input: LoadInput): Promise<SiteData> {
  const now = input.now ?? Date.now();
  const runs: ProbeRun[] = readdirSync(input.spoolDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(path.join(input.spoolDir, f), "utf8")) as ProbeRun);
  const servers: ServerView[] = [];
  const rawRuns: Record<string, unknown[]> = {};

  interface NormalizedEntry {
    slug: string;
    surface: Surface;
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
    enrichment: ServerView["enrichment"];
  }

  const entries: NormalizedEntry[] = [];
  if (input.registryTargets) {
    for (const t of input.registryTargets) {
      const seed = await registryTargetToSeed(t, input.resolveVersion);
      entries.push({
        slug: seed.slug,
        surface: seed.surface,
        name: seed.name,
        author: seed.author,
        category: seed.category,
        tier: seed.tier,
        kind: seed.kind,
        endpointUrl: seed.endpointUrl,
        manifestUrl: seed.manifestUrl,
        packageSpec: seed.packageSpec,
        sourceUrl: seed.sourceUrl,
        repoUrl: seed.repoUrl,
        enrichment: (seed.enrichment ?? {}) as ServerView["enrichment"],
      });
    }
  } else {
    for (const c of input.candidates ?? []) {
      const seed = await candidateToServer(c, input.resolveVersion);
      entries.push({
        slug: seed.slug,
        surface: "mcp",
        name: seed.name,
        author: seed.author,
        category: seed.category,
        tier: seed.tier,
        kind: seed.kind,
        endpointUrl: seed.endpointUrl,
        packageSpec: seed.packageSpec,
        sourceUrl: seed.sourceUrl,
        repoUrl: seed.repoUrl,
        enrichment: {
          ...(c.stars ? { stars: c.stars } : {}),
          ...(c.downloads && c.downloads[1] ? { downloads: { source: c.downloads[0], lastMonth: c.downloads[1] } } : {}),
        },
      });
    }
  }

  for (const seed of entries) {
    const mine = runs
      .filter((r) => r.slug === seed.slug && now - Date.parse(r.startedAt) <= 30 * DAY)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    rawRuns[seed.slug] = mine;
    const latestFull = mine.find((r) => r.runKind === "full");
    // A run the probe could not judge says nothing about uptime.
    const summaries: RunSummary[] = mine
      .filter((r) => r.controlOk && !r.signals.needsCredentials)
      .map((r) => ({
        startedAt: r.startedAt,
        l0Ok: l0Ok(r),
        initializeMs: seed.kind === "remote" ? r.metrics.initializeMs : undefined,
        callMs: r.metrics.callMs ?? [],
        version: r.serverVersion,
        toolsHash: r.toolsHash,
      }));
    const verdictOf = (r: ProbeRun) =>
      deriveVerdict({
        l0Attempts: r.l0Attempts,
        controlOk: r.controlOk,
        authRequired: r.signals.authRequired,
        needsCredentials: r.signals.needsCredentials,
        checks: r.checks,
      });
    const v = latestFull ? verdictOf(latestFull) : undefined;
    servers.push({
      slug: seed.slug,
      surface: seed.surface,
      name: seed.name,
      author: seed.author,
      category: seed.category,
      tier: seed.tier,
      kind: seed.kind,
      endpointUrl: seed.endpointUrl,
      manifestUrl: seed.manifestUrl,
      packageSpec: seed.packageSpec,
      sourceUrl: seed.sourceUrl,
      repoUrl: seed.repoUrl,
      enrichment: seed.enrichment,
      current:
        latestFull && v
          ? {
              verdict: v.verdict,
              reason: v.reason,
              failedChecks: v.failedChecks,
              untestedTools: v.untestedTools,
              checkedAt: latestFull.finishedAt,
              methodologyVersion: latestFull.methodologyVersion,
              serverVersion: latestFull.serverVersion,
              checks: latestFull.checks,
              metrics: latestFull.metrics,
              facts: latestFull.facts,
            }
          : undefined,
      l3: computeL3(summaries, now),
      policy: computePolicySummary(mine, seed.surface),
      history: mine.map((r) => ({
        startedAt: r.startedAt,
        runKind: r.runKind,
        l0Ok: l0Ok(r),
        verdict: r.runKind === "full" ? verdictOf(r).verdict : undefined,
      })),
    });
  }

  servers.sort((a, b) => a.name.localeCompare(b.name));
  return {
    generatedAt: new Date(now).toISOString(),
    methodologyVersion: METHODOLOGY_VERSION,
    environment: input.environment,
    servers,
    rawRuns,
  };
}
