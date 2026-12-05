#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const UPSTREAM_URL = "https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/docs/agentic_websites.md";

const DEFAULT_REPO = "ConnectKnot/knot-verified";

export function cleanText(value) {
  return String(value ?? "")
    .replace(/—/g, ", ")
    .replace(/–/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
}

export function stripTrackingParams(rawUrl) {
  const u = new URL(String(rawUrl).trim());
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_|ref$|aff|partner)/i.test(key)) {
      u.searchParams.delete(key);
    }
  }
  return u.toString();
}

export function normalizeSiteKey(rawUrl) {
  const u = new URL(stripTrackingParams(rawUrl));
  const pathname = u.pathname.replace(/\/+$/, "");
  return `${u.origin.toLowerCase()}${pathname}`;
}

export function classifyAgenticCategory(name, description) {
  const text = `${name ?? ""} ${description ?? ""}`;
  if (
    /\b(work-abroad|passport|passports|residence permit|moving home|change-of-address|recall|recalls|federal product|safety|civic|municipal|health insurance|overtime|before you sign|public sources|labour|labor|immigration|worker|repair caf|library of things|shutdown)\b/i.test(
      text,
    )
  ) {
    return "Civic and safety";
  }
  if (
    /\b(prompt injection|ipi|trojan|bidi|camel|guard|security|firewall|quarantine|sly_data|attestation|seal|provenance|policy receipt|verifier|trust|observatory|crash test|customs|license|procurement|flightrights|disruption|quakeshield|gridshift|carbonpulse|factgate)\b/i.test(
      text,
    )
  ) {
    return "Trust and security";
  }
  if (/\b(bond|bondholder|creditor|imf|debt|budget|spend|finance|invoice|tax|ledger|escrow|treasury|bounty|deadline|spare hours|salary)\b/i.test(text)) {
    return "Finance and operations";
  }
  if (/\b(travel|flight|rides|fleet|concierge|hotel|booking|ticket|ticketmaster|face value|commerce|trip)\b/i.test(text)) {
    return "Commerce and travel";
  }
  if (/\b(adk|crewai|converter|portable|portability|studio|meshweave|retrofit|extension|agenticfab|developer|sdk|cli|compiler)\b/i.test(text)) {
    return "Developer tools";
  }
  if (/\b(directory|atlas|search|catalog|pinned|gatehouse|speciate|citation|mirror|brief|pricing|rayo|readout|holovessel|shop)\b/i.test(text)) {
    return "Directories and search";
  }
  return "Knowledge and research";
}

function extractUrlFromCell(cell) {
  const text = String(cell ?? "").trim();
  const mdLink = text.match(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i);
  if (mdLink) return mdLink[1];
  const bare = text.match(/(https?:\/\/[^\s|<>)\]]+)/i);
  return bare ? bare[1] : null;
}

function extractRepoUrl(description) {
  const match = String(description ?? "").match(/https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\/tree\/[^\s),;]+)?/i);
  if (!match) return undefined;
  return match[0].replace(/[.,;:]+$/, "");
}

function deriveManifestUrl(sourceUrl, networkUrl) {
  const baseUrl = new URL(sourceUrl);
  const manifestBase = baseUrl.pathname.endsWith("/")
    ? baseUrl.toString()
    : /\.[a-z0-9]+$/i.test(baseUrl.pathname)
      ? new URL("./", baseUrl).toString()
      : `${baseUrl.origin}${baseUrl.pathname}/`;
  return {
    primary: new URL("agent-manifest.json", manifestBase).toString(),
    networkFallback: networkUrl ? new URL("agent-manifest.json", new URL("./", networkUrl)).toString() : undefined,
  };
}

export function parseUpstreamMarkdown(markdown) {
  const rows = [];
  for (const rawLine of String(markdown ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    if (/^[-:\s]+$/.test(cells[0])) continue;
    if (/^website$/i.test(cells[0].replace(/[*`]/g, "").trim())) continue;

    const rawSourceUrl = extractUrlFromCell(cells[0]);
    if (!rawSourceUrl || !/^https:\/\//i.test(rawSourceUrl)) continue;
    const sourceUrl = stripTrackingParams(rawSourceUrl);

    const name = cleanText(cells[1]);
    if (!name) continue;

    const description = cleanText(cells[2] ?? "");
    const rawAuthor = cleanText(String(cells[3] ?? "").replace(/`/g, ""));
    const repoUrl = extractRepoUrl(description);

    let author = rawAuthor && rawAuthor !== "-" ? rawAuthor : "";
    if (!author && repoUrl) {
      const m = repoUrl.match(/github\.com\/([^/]+)/i);
      if (m) author = m[1];
    }
    if (!author) {
      author = new URL(sourceUrl).hostname;
    }

    const networkUrl = extractUrlFromCell(cells[4] ?? "");
    const manifests = deriveManifestUrl(sourceUrl, networkUrl ?? undefined);
    const category = classifyAgenticCategory(name, description);

    rows.push({
      name,
      author,
      description,
      sourceUrl,
      manifestUrl: manifests.primary,
      networkManifestUrl: manifests.networkFallback,
      networkUrl: networkUrl ?? undefined,
      repoUrl,
      category,
    });
  }
  return rows;
}

function collectRegistryState(registryDir, extraSlugs = []) {
  const existingSlugs = new Set(extraSlugs);
  const existingKeys = new Set();

  for (const sub of ["mcp", "agents"]) {
    const dir = path.join(registryDir, sub);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      const item = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
      if (typeof item.slug === "string") existingSlugs.add(item.slug);
      if (sub === "agents") {
        if (item.sourceUrl) {
          existingKeys.add(normalizeSiteKey(item.sourceUrl));
        }
        if (item.manifestUrl) {
          existingKeys.add(normalizeSiteKey(item.manifestUrl));
          existingKeys.add(normalizeSiteKey(item.manifestUrl.replace(/\/agent-manifest\.json$/i, "")));
        }
      }
    }
  }

  return { existingSlugs, existingKeys };
}

export function discoverMissingTargets({ markdown, registryDir, existingSlugs = [] }) {
  const { existingSlugs: seenSlugs, existingKeys } = collectRegistryState(registryDir, existingSlugs);
  const rows = parseUpstreamMarkdown(markdown);
  const discovered = [];

  for (const row of rows) {
    const sourceKey = normalizeSiteKey(row.sourceUrl);
    const manifestKey = normalizeSiteKey(row.manifestUrl);
    if (existingKeys.has(sourceKey) || existingKeys.has(manifestKey)) {
      continue;
    }
    existingKeys.add(sourceKey);
    existingKeys.add(manifestKey);

    let baseSlug = slugify(row.name);
    if (!baseSlug) {
      baseSlug = slugify(new URL(row.sourceUrl).hostname) || "agentic-site";
    }
    let slug = baseSlug;
    if (seenSlugs.has(slug)) {
      slug = `${baseSlug}-agent`;
    }
    let idx = 2;
    while (seenSlugs.has(slug)) {
      slug = `${baseSlug}-agent-${idx++}`;
    }
    seenSlugs.add(slug);

    const target = {
      $schema: "../../schema/target.schema.json",
      slug,
      surface: "agentic_web",
      name: row.name,
      author: row.author,
      tier: "agentic-web",
      category: row.category,
      kind: "remote",
      manifestUrl: row.manifestUrl,
      sourceUrl: row.sourceUrl,
      ...(row.repoUrl ? { repoUrl: row.repoUrl } : {}),
    };
    discovered.push(target);
  }

  return discovered;
}

async function resolveWorkingManifestUrl(target, row) {
  const candidates = [target.manifestUrl];
  if (row?.networkManifestUrl && row.networkManifestUrl !== target.manifestUrl) {
    candidates.push(row.networkManifestUrl);
  }
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        return url;
      }
    } catch {
      // try next candidate
    }
  }
  return target.manifestUrl;
}

function getArg(args, name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function openPrsForTargets(rootDir, targets, repo) {
  const openPrRaw = execFileSync("gh", ["pr", "list", "--repo", repo, "--state", "open", "--json", "number,headRefName,title"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  const openPrs = JSON.parse(openPrRaw);
  const created = [];

  execFileSync("git", ["fetch", "origin", "main", "--quiet"], { cwd: rootDir, stdio: "inherit" });

  try {
    for (const target of targets) {
      const existingPr = openPrs.find(
        (pr) =>
          pr.headRefName === `upstream/${target.slug}` ||
          pr.headRefName === `submit/${target.slug}` ||
          String(pr.title || "").includes(`(${target.slug})`),
      );
      if (existingPr) {
        console.log(`Skipping ${target.slug}: open PR #${existingPr.number} already exists (${existingPr.headRefName}).`);
        continue;
      }

      const branch = `upstream/${target.slug}`;
      execFileSync("git", ["checkout", "-B", branch, "origin/main"], { cwd: rootDir, stdio: "inherit" });

      const targetPath = path.join(rootDir, "registry", "agents", `${target.slug}.json`);
      writeFileSync(targetPath, `${JSON.stringify(target, null, 2)}\n`);

      execFileSync("node", ["scripts/build-registry-index.mjs"], { cwd: rootDir, stdio: "inherit" });
      execFileSync("git", ["checkout", "--", "registry/index.json"], { cwd: rootDir, stdio: "inherit" });

      execFileSync("git", ["add", `registry/agents/${target.slug}.json`], { cwd: rootDir, stdio: "inherit" });
      execFileSync("git", ["commit", "-m", `feat(registry): add ${target.name} from upstream agentic_websites.md`], {
        cwd: rootDir,
        stdio: "inherit",
      });
      execFileSync("git", ["push", "-f", "origin", branch], { cwd: rootDir, stdio: "inherit" });

      const prBody = [
        `Adds **${target.name}** (\`${target.slug}\`) to the Knot Verified Open Agentic Web observatory via upstream directory discovery.`,
        "",
        `- Upstream source: https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md`,
        `- Site URL: ${target.sourceUrl}`,
        `- Manifest URL: ${target.manifestUrl}`,
        `- Category: ${target.category}`,
        "",
        "Automated `Proof-of-Probe` CI verifies live `W0` to `W2` conformance and browser CORS headers before merge.",
      ].join("\n");

      const prUrl = execFileSync(
        "gh",
        [
          "pr",
          "create",
          "--repo",
          repo,
          "--head",
          branch,
          "--base",
          "main",
          "--title",
          `Add ${target.name} (${target.slug}) from upstream agentic_websites.md`,
          "--body",
          prBody,
        ],
        { cwd: rootDir, encoding: "utf8" },
      ).trim();

      console.log(`Created PR for ${target.slug}: ${prUrl}`);
      created.push({ slug: target.slug, prUrl });
    }
  } finally {
    execFileSync("git", ["checkout", "main"], { cwd: rootDir, stdio: "inherit" });
  }

  return created;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const openPrs = args.includes("--open-prs");
  const skipVerify = args.includes("--no-verify-manifest");
  const markdownFile = getArg(args, "--markdown-file");
  const writeDir = getArg(args, "--write-dir");
  const repo = getArg(args, "--repo") ?? DEFAULT_REPO;

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const registryDir = path.join(rootDir, "registry");

  let markdown;
  if (markdownFile) {
    markdown = readFileSync(markdownFile, "utf8");
  } else {
    const res = await fetch(UPSTREAM_URL, { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${UPSTREAM_URL}: HTTP ${res.status}`);
    }
    markdown = await res.text();
  }

  const parsedRows = parseUpstreamMarkdown(markdown);
  const rowBySource = new Map(parsedRows.map((r) => [normalizeSiteKey(r.sourceUrl), r]));
  const targets = discoverMissingTargets({ markdown, registryDir });

  if (!skipVerify && targets.length > 0) {
    for (const target of targets) {
      const row = rowBySource.get(normalizeSiteKey(target.sourceUrl));
      target.manifestUrl = await resolveWorkingManifestUrl(target, row);
    }
  }

  if (writeDir && targets.length > 0) {
    mkdirSync(writeDir, { recursive: true });
    for (const target of targets) {
      writeFileSync(path.join(writeDir, `${target.slug}.json`), `${JSON.stringify(target, null, 2)}\n`);
    }
  }

  if (dryRun || (!openPrs && !writeDir)) {
    console.log(JSON.stringify(targets, null, 2));
    return;
  }

  if (openPrs) {
    if (targets.length === 0) {
      console.log("Upstream agentic_websites.md is already in sync with registry/agents (0 missing).");
      return;
    }
    openPrsForTargets(rootDir, targets, repo);
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
