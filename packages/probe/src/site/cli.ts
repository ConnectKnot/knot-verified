#!/usr/bin/env -S npx tsx
import { spawnSync } from "node:child_process";
import dns from "node:dns";
import { cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistryDir } from "../registry";
import type { Candidate } from "../seed";
import { registryVersionResolver } from "../seed";
import { buildSite } from "./build";
import { loadFromSpool } from "./load";
import type { SiteData } from "./types";
import { writeSite } from "./write";

dns.setDefaultResultOrder("ipv4first");

async function fetchWithRetry(url: string, attempts = 4, timeoutMs = 20_000): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.status !== 429 && res.status < 500) {
        return res;
      }
      lastError = new Error(`HTTP ${res.status} (${res.statusText || "retryable status"})`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 500 * Math.pow(2, attempt)));
    }
  }
  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  const cause = lastError instanceof Error && lastError.cause !== undefined ? ` (cause: ${String(lastError.cause)})` : "";
  throw new Error(`fetch ${url} failed after ${attempts} attempts: ${msg}${cause}`, { cause: lastError });
}

function firstExisting(paths: string[]): string | undefined {
  return paths.find((p) => existsSync(p));
}

/**
 * Builds the static Knot Verified site.
 *
 *   build-site --out dist/verified --spool ~/knot-verified-spool [--registry dir] [--production]
 *   build-site --out dist/verified --api https://api.connectknot.com [--production]
 *
 * Default is a staging build: every page is noindex. Copy the output to dist/public/verified in the web build.
 */
async function main() {
  const args = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const out = flag("out");
  if (!out) throw new Error("--out <dir> is required");
  const environment = args.includes("--production") ? "production" : "staging";
  const skipAgentic = args.includes("--no-agentic-bundle");
  const pkgDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const monorepoRoot = path.resolve(pkgDir, "..", "..");
  const standaloneRoot = path.resolve(pkgDir, "..", "..");
  const methodologyPath = flag("methodology") ?? firstExisting([
    path.join(monorepoRoot, "docs", "verified", "methodology-v1.md"),
    path.join(standaloneRoot, "docs", "methodology.md"),
  ]);
  if (!methodologyPath) throw new Error("methodology markdown file not found");
  const methodologyMarkdown = readFileSync(methodologyPath, "utf8");

  let data: SiteData;
  if (flag("api")) {
    const base = flag("api")!.replace(/\/+$/, "");
    const res = await fetchWithRetry(`${base}/api/verified/public/snapshot`);
    if (!res.ok) throw new Error(`snapshot returned ${res.status}`);
    data = { ...((await res.json()) as SiteData), environment };
    const rawRuns: NonNullable<SiteData["rawRuns"]> = {};
    data.rawRuns = rawRuns;
    let nextIdx = 0;
    const concurrency = Math.min(6, Math.max(1, data.servers.length));
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (nextIdx < data.servers.length) {
          const sv = data.servers[nextIdx++];
          const r = await fetchWithRetry(`${base}/api/verified/public/servers/${sv.slug}/runs`);
          if (r.ok) rawRuns[sv.slug] = ((await r.json()) as { runs: NonNullable<SiteData["rawRuns"]>[string] }).runs;
        }
      }),
    );
  } else {
    const spoolDir = flag("spool");
    if (!spoolDir) throw new Error("--spool <dir> or --api <url> is required");
    const regDir = flag("registry") ?? firstExisting([
      path.join(monorepoRoot, "open-source", "knot-verified", "registry"),
      path.join(standaloneRoot, "registry"),
    ]);
    if (!flag("candidates") && regDir) {
      const registryTargets = loadRegistryDir(regDir);
      data = await loadFromSpool({ spoolDir: spoolDir.replace(/^~/, process.env.HOME ?? "~"), registryTargets, environment, resolveVersion: registryVersionResolver });
    } else {
      const candPath = flag("candidates") ?? firstExisting([
        path.join(monorepoRoot, "docs", "verified", "candidates.json"),
        path.join(standaloneRoot, "docs", "candidates.json"),
      ]);
      if (!candPath) throw new Error("candidates.json not found");
      const candidates = JSON.parse(readFileSync(candPath, "utf8")) as Candidate[];
      data = await loadFromSpool({ spoolDir: spoolDir.replace(/^~/, process.env.HOME ?? "~"), candidates, environment, resolveVersion: registryVersionResolver });
    }
  }

  const files = buildSite(data, { methodologyMarkdown });
  writeSite(files, out);

  if (!skipAgentic) {
    const vendorDir = firstExisting([
      path.join(monorepoRoot, "open-source", "knot-verified", "vendor", "agentify-website"),
      path.join(standaloneRoot, "vendor", "agentify-website"),
    ]);
    if (vendorDir) {
      const runtimeSrc = path.join(vendorDir, "runtime");
      const buildScript = path.join(vendorDir, "scripts", "build_network.mjs");
      if (existsSync(runtimeSrc) && existsSync(buildScript)) {
        cpSync(runtimeSrc, path.join(out, "runtime"), { recursive: true });
        const res = spawnSync(process.execPath, [buildScript, path.join(out, "knot_verified.hocon"), "--manifest", path.join(out, "agent-manifest.json")], {
          stdio: "inherit",
        });
        if (res.status !== 0) {
          throw new Error(`build_network.mjs exited with status ${res.status}`);
        }
      }
    }
  }

  console.log(`wrote ${files.size} files to ${out} (${environment}, ${data.servers.length} targets)`);
}

main().catch((e) => {
  const err = e as Error;
  const cause = err.cause !== undefined ? ` | cause: ${String(err.cause)}` : "";
  console.error(`${err.message}${cause}`);
  process.exit(1);
});