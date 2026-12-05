#!/usr/bin/env -S npx tsx
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runProbe, type ProbeRun } from "../probe";
import { registryTargetToSeed, validateRegistryTarget } from "../registry";
import { registryVersionResolver } from "../seed";
import type { CheckResult } from "../types";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function dockerReady(): boolean {
  try {
    const res = spawnSync("docker", ["info"], { stdio: "ignore", timeout: 4000 });
    return res.status === 0;
  } catch {
    return false;
  }
}

function formatMarkdown(
  target: ReturnType<typeof validateRegistryTarget> & { ok: true },
  seed: Awaited<ReturnType<typeof registryTargetToSeed>>,
  run: ProbeRun | null,
  note?: string,
): string {
  const t = target.target;
  const v = run?.verdict?.verdict ?? "unverifiable";
  const reason = run?.verdict?.reason ?? note ?? "not_run";
  const initMs = run?.metrics.initializeMs !== undefined ? `${run.metrics.initializeMs} ms` : "n/a";
  const cors = run?.facts.browserCors
    ? (run.facts.browserCors.preflightAllowed ? `allowed (${run.facts.browserCors.allowOrigin ?? "*"})` : "not enabled")
    : "n/a";

  const lines = [
    `## Knot Verified Proof-of-Probe: \`${t.slug}\``,
    "",
    `| Field | Value |`,
    `|---|---|`,
    `| Name | ${t.name} |`,
    `| Surface | \`${t.surface}\` |`,
    `| Kind | \`${t.kind}\` |`,
    `| Target | \`${seed.endpointUrl ?? seed.manifestUrl ?? seed.packageSpec ?? t.sourceUrl}\` |`,
    `| Verdict | **${v}** (\`${reason}\`) |`,
    `| Start latency | ${initMs} |`,
    `| Browser CORS | ${cors} |`,
    `| Methodology | \`${run?.methodologyVersion ?? "1.1.0"}\` |`,
    "",
  ];

  if (note) {
    lines.push(`> Note: ${note}`, "");
  }

  if (run && run.checks.length > 0) {
    lines.push("### Check results", "", "| Check | Result | Latency | Detail |", "|---|---|---|---|");
    for (const c of run.checks as CheckResult[]) {
      const label = c.status === "untested" ? "behavior untested" : c.status;
      const ms = c.durationMs !== undefined ? `${c.durationMs} ms` : "";
      const detail = String(c.detail ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 180);
      lines.push(`| \`${c.id}\`${c.tool ? ` (${c.tool})` : ""} | ${label} | ${ms} | ${detail} |`);
    }
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const filePath = args.find((a) => !a.startsWith("--"));
  if (!filePath) {
    throw new Error("Usage: probe-target <registry-target.json> [--markdown-out FILE] [--json-out FILE] [--fail-on-dead] [--skip-stdio-docker]");
  }

  const mdOut = flag(args, "markdown-out");
  const jsonOut = flag(args, "json-out");
  const failOnDead = args.includes("--fail-on-dead");
  const skipStdioDocker = args.includes("--skip-stdio-docker");

  const resolvedPath = path.resolve(filePath);
  const raw = JSON.parse(readFileSync(resolvedPath, "utf8")) as unknown;
  const validated = validateRegistryTarget(raw);
  if (!validated.ok) {
    throw new Error(`Invalid target schema in ${filePath}: ${validated.errors.join("; ")}`);
  }

  const expectedFile = `${validated.target.slug}.json`;
  if (path.basename(resolvedPath) !== expectedFile) {
    throw new Error(`Filename ${path.basename(resolvedPath)} must match slug ${expectedFile}`);
  }

  const seed = await registryTargetToSeed(validated.target, registryVersionResolver);

  let run: ProbeRun | null = null;
  let note: string | undefined;

  if (seed.kind === "stdio" && (skipStdioDocker || !dockerReady())) {
    note = `Package version resolved and pinned to ${seed.packageSpec}. Stdio Docker runtime is unavailable in this environment, so live execution will run on the scheduled sandbox runner.`;
  } else {
    run = await runProbe({
      slug: seed.slug,
      surface: seed.surface,
      kind: seed.kind,
      url: seed.endpointUrl,
      manifestUrl: seed.manifestUrl,
      packageSpec: seed.packageSpec,
      launch: seed.launch,
    });
  }

  const md = formatMarkdown(validated, seed, run, note);
  if (mdOut) writeFileSync(mdOut, md);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ target: validated.target, seed, run, note }, null, 2));
  process.stdout.write(md);

  if (failOnDead && run?.verdict?.verdict === "dead") {
    console.error(`Target ${validated.target.slug} is dead (${run.verdict.reason}).`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
