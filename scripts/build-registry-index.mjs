#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const registryDir = path.join(root, "registry");

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]$|^[a-z0-9]$/;
const PKG_RE = /^(?:npm:(?:@[^/\s]+\/[^@\s]+|[^@/\s][^@\s]*)(?:@[^\s]+)?|pypi:[^@\s]+(?:@[^\s]+)?|oci:[^\s]+)$/;
const blocked = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(addr, bits, "ipv4");
for (const [addr, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["64:ff9b::", 96]]) {
  blocked.addSubnet(addr, bits, "ipv6");
}

function isSafeHttps(raw) {
  if (typeof raw !== "string" || raw.length > 500) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (!host.includes(".") && !net.isIP(host))) {
      return false;
    }
    const family = net.isIP(host);
    if (family && blocked.check(host, family === 4 ? "ipv4" : "ipv6")) return false;
    for (const k of u.searchParams.keys()) {
      if (/^(utm_|ref$|aff|partner)/i.test(k)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function validateTarget(raw, expectedSurface, expectedSlug) {
  const errs = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ["must be a JSON object"];
  if (typeof raw.slug !== "string" || !SLUG_RE.test(raw.slug)) errs.push("invalid slug");
  if (raw.slug !== expectedSlug) errs.push(`slug ${raw.slug} does not match filename ${expectedSlug}.json`);
  if (raw.surface !== expectedSurface) errs.push(`surface must be ${expectedSurface}`);
  for (const k of ["name", "author", "category"]) {
    if (typeof raw[k] !== "string" || !raw[k].trim()) errs.push(`${k} is required`);
  }
  if (raw.kind !== "remote" && raw.kind !== "stdio") errs.push("kind must be remote or stdio");
  if (expectedSurface === "agentic_web" && raw.kind !== "remote") errs.push("agentic_web targets must be remote");
  if (!isSafeHttps(raw.sourceUrl)) errs.push("sourceUrl must be a public https URL");
  if (raw.repoUrl !== undefined && raw.repoUrl !== null && !isSafeHttps(raw.repoUrl)) errs.push("repoUrl must be a public https URL");
  if (expectedSurface === "mcp" && raw.kind === "remote" && !isSafeHttps(raw.endpointUrl)) errs.push("endpointUrl must be a public https URL");
  if (expectedSurface === "agentic_web" && !isSafeHttps(raw.manifestUrl)) errs.push("manifestUrl must be a public https URL");
  if (raw.kind === "stdio" && (typeof raw.packageSpec !== "string" || !PKG_RE.test(raw.packageSpec))) errs.push("stdio packageSpec invalid");
  for (const banned of ["verdict", "rank", "score", "featured"]) {
    if (banned in raw) errs.push(`disallowed field: ${banned}`);
  }
  return errs;
}

const checkOnly = process.argv.includes("--check");
const targets = [];
const seen = new Set();
const errors = [];

for (const [sub, expectedSurface] of [["mcp", "mcp"], ["agents", "agentic_web"]]) {
  const dir = path.join(registryDir, sub);
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const slug = file.replace(/\.json$/, "");
    let raw;
    try {
      raw = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
    } catch (e) {
      errors.push(`${sub}/${file}: invalid JSON (${e.message})`);
      continue;
    }
    const errs = validateTarget(raw, expectedSurface, slug);
    if (errs.length) {
      errors.push(`${sub}/${file}: ${errs.join("; ")}`);
      continue;
    }
    if (seen.has(slug)) {
      errors.push(`${sub}/${file}: duplicate slug ${slug}`);
      continue;
    }
    seen.add(slug);
    const copy = { ...raw };
    delete copy.$schema;
    targets.push(copy);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

targets.sort((a, b) => a.slug.localeCompare(b.slug));
const indexPath = path.join(registryDir, "index.json");
let generatedAt = new Date().toISOString();
if (existsSync(indexPath)) {
  try {
    const prev = JSON.parse(readFileSync(indexPath, "utf8"));
    if (JSON.stringify(prev.targets) === JSON.stringify(targets) && typeof prev.generatedAt === "string") {
      generatedAt = prev.generatedAt;
    }
  } catch { /* rebuild timestamp */ }
}

const serialized = `${JSON.stringify({ version: 1, generatedAt, targets }, null, 2)}\n`;
if (checkOnly) {
  if (!existsSync(indexPath) || readFileSync(indexPath, "utf8") !== serialized) {
    console.error("registry/index.json is out of date. Run: node scripts/build-registry-index.mjs");
    process.exit(1);
  }
  console.log(`OK: registry/index.json is up to date (${targets.length} targets)`);
} else {
  writeFileSync(indexPath, serialized);
  const mcpCount = targets.filter((t) => t.surface === "mcp").length;
  const agentCount = targets.filter((t) => t.surface === "agentic_web").length;
  console.log(`wrote registry/index.json (${targets.length} targets: ${mcpCount} mcp, ${agentCount} agentic_web)`);
}
