import { existsSync, readdirSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { isBlockedAddress, readBody, safeRequest, type SafeRequestOptions } from "./net/guard";
import { registryVersionResolver, type ServerSeed, type VersionResolver } from "./seed";
import type { Surface } from "./types";

export interface RegistryTarget {
  slug: string;
  surface: Surface;
  name: string;
  author: string;
  category: string;
  kind: "remote" | "stdio";
  tier?: string;
  registryName?: string;
  endpointUrl?: string;
  manifestUrl?: string;
  packageSpec?: string;
  launch?: { bin?: string; args?: string[] };
  sourceUrl: string;
  repoUrl?: string;
  safeCallAllowlist?: string[];
  enrichment?: { stars?: number; downloads?: { source: string; lastMonth: number } };
}

export interface RegistryIndex {
  version: 1;
  generatedAt: string;
  targets: RegistryTarget[];
}

export const DEFAULT_OPEN_REGISTRY_URL = "https://raw.githubusercontent.com/ConnectKnot/knot-verified/main/registry/index.json";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]$|^[a-z0-9]$/;
const PKG_RE = /^(?:npm:(?:@[^/\s]+\/[^@\s]+|[^@/\s][^@\s]*)(?:@[^\s]+)?|pypi:[^@\s]+(?:@[^\s]+)?|oci:[^\s]+)$/;

export function isSafePublicHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 500) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (!host.includes(".") && !net.isIP(host))) {
      return false;
    }
    if (net.isIP(host) && isBlockedAddress(host)) return false;
    for (const k of u.searchParams.keys()) {
      if (/^(utm_|ref$|aff|partner)/i.test(k)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function validateRegistryTarget(raw: unknown): { ok: true; target: RegistryTarget } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["target must be a JSON object"] };
  const r = raw as Record<string, unknown>;
  const reqStr = (k: string, max = 200) => {
    const v = r[k];
    if (typeof v !== "string" || !v.trim() || v.length > max) errors.push(`${k} must be a non-empty string (max ${max})`);
    return typeof v === "string" ? v.trim() : "";
  };
  const slug = reqStr("slug", 80);
  if (slug && !SLUG_RE.test(slug)) errors.push("slug must match ^[a-z0-9-]+$");
  const surface = r.surface;
  if (surface !== "mcp" && surface !== "agentic_web") errors.push("surface must be 'mcp' or 'agentic_web'");
  const name = reqStr("name", 160);
  const author = reqStr("author", 160);
  const category = reqStr("category", 80);
  const kind = r.kind;
  if (kind !== "remote" && kind !== "stdio") errors.push("kind must be 'remote' or 'stdio'");
  if (surface === "agentic_web" && kind !== "remote") errors.push("agentic_web targets must have kind 'remote'");
  if (!isSafePublicHttpsUrl(r.sourceUrl)) errors.push("sourceUrl must be a clean public https URL");
  if (r.repoUrl !== undefined && r.repoUrl !== null && !isSafePublicHttpsUrl(r.repoUrl)) errors.push("repoUrl must be a clean public https URL");

  if (surface === "mcp" && kind === "remote" && !isSafePublicHttpsUrl(r.endpointUrl)) {
    errors.push("remote mcp target requires a clean public https endpointUrl");
  }
  if (surface === "agentic_web" && !isSafePublicHttpsUrl(r.manifestUrl)) {
    errors.push("agentic_web target requires a clean public https manifestUrl");
  }
  if (kind === "stdio") {
    if (typeof r.packageSpec !== "string" || !PKG_RE.test(r.packageSpec)) {
      errors.push("stdio target requires packageSpec like 'npm:@scope/name', 'pypi:pkg', or 'oci:image:tag'");
    }
    if (r.launch !== undefined) {
      const l = r.launch as { bin?: unknown; args?: unknown };
      if (!l || typeof l !== "object" || (l.bin !== undefined && typeof l.bin !== "string") || (l.args !== undefined && (!Array.isArray(l.args) || !l.args.every((a) => typeof a === "string")))) {
        errors.push("launch must be { bin?: string, args?: string[] }");
      }
    }
  }
  if (r.safeCallAllowlist !== undefined && (!Array.isArray(r.safeCallAllowlist) || !r.safeCallAllowlist.every((x) => typeof x === "string"))) {
    errors.push("safeCallAllowlist must be string[]");
  }
  if ("verdict" in r || "rank" in r || "score" in r || "featured" in r) {
    errors.push("registry entries must not include verdict, rank, score or featured fields");
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    target: {
      slug,
      surface: surface as Surface,
      name,
      author,
      category,
      kind: kind as "remote" | "stdio",
      ...(typeof r.tier === "string" && r.tier ? { tier: r.tier } : {}),
      ...(typeof r.registryName === "string" && r.registryName ? { registryName: r.registryName } : {}),
      ...(typeof r.endpointUrl === "string" && r.endpointUrl ? { endpointUrl: r.endpointUrl } : {}),
      ...(typeof r.manifestUrl === "string" && r.manifestUrl ? { manifestUrl: r.manifestUrl } : {}),
      ...(typeof r.packageSpec === "string" && r.packageSpec ? { packageSpec: r.packageSpec } : {}),
      ...(r.launch ? { launch: r.launch as { bin?: string; args?: string[] } } : {}),
      sourceUrl: r.sourceUrl as string,
      ...(typeof r.repoUrl === "string" && r.repoUrl ? { repoUrl: r.repoUrl } : {}),
      ...(Array.isArray(r.safeCallAllowlist) ? { safeCallAllowlist: r.safeCallAllowlist as string[] } : {}),
      ...(r.enrichment && typeof r.enrichment === "object" ? { enrichment: r.enrichment as RegistryTarget["enrichment"] } : {}),
    },
  };
}

/** Reads every target file in <dir>/mcp/*.json and <dir>/agents/*.json and enforces unique slugs. */
export function loadRegistryDir(dir: string): RegistryTarget[] {
  const targets: RegistryTarget[] = [];
  const seen = new Set<string>();
  for (const [sub, expectedSurface] of [["mcp", "mcp"], ["agents", "agentic_web"]] as const) {
    const folder = path.join(dir, sub);
    if (!existsSync(folder)) continue;
    for (const file of readdirSync(folder).filter((f) => f.endsWith(".json")).sort()) {
      const full = path.join(folder, file);
      const parsed = JSON.parse(readFileSync(full, "utf8")) as unknown;
      const res = validateRegistryTarget(parsed);
      if (!res.ok) throw new Error(`${sub}/${file}: ${res.errors.join("; ")}`);
      if (res.target.surface !== expectedSurface) throw new Error(`${sub}/${file}: expected surface ${expectedSurface}, got ${res.target.surface}`);
      if (`${res.target.slug}.json` !== file) throw new Error(`${sub}/${file}: filename does not match slug ${res.target.slug}`);
      if (seen.has(res.target.slug)) throw new Error(`duplicate slug ${res.target.slug}`);
      seen.add(res.target.slug);
      targets.push(res.target);
    }
  }
  return targets.sort((a, b) => a.slug.localeCompare(b.slug));
}

function splitPackageSpec(spec: string): { base: string; hasVersion: boolean } {
  if (spec.startsWith("oci:")) return { base: spec, hasVersion: true };
  const body = spec.slice(spec.indexOf(":") + 1);
  const slash = body.lastIndexOf("/");
  const at = body.lastIndexOf("@");
  const hasVersion = at > slash;
  return { base: hasVersion ? spec.slice(0, spec.indexOf(":") + 1 + at) : spec, hasVersion };
}

export interface ExtendedSeed extends ServerSeed {
  surface: Surface;
  manifestUrl?: string;
  enrichment: Record<string, unknown>;
}

/** Converts a validated registry target into a database seed row, pinning unpinned npm/pypi stdio versions. */
export async function registryTargetToSeed(
  t: RegistryTarget,
  resolveVersion: VersionResolver = registryVersionResolver,
): Promise<ExtendedSeed> {
  let packageSpec = t.packageSpec;
  if (t.kind === "stdio" && packageSpec) {
    const { base, hasVersion } = splitPackageSpec(packageSpec);
    if (!hasVersion) {
      const version = await resolveVersion(base);
      if (!version) throw new Error(`${t.slug}: cannot pin ${base}`);
      packageSpec = `${base}@${version}`;
    }
  }
  return {
    slug: t.slug,
    surface: t.surface,
    name: t.name,
    author: t.author,
    registryName: t.registryName,
    tier: t.tier ?? (t.surface === "agentic_web" ? "agentic-web" : "anchor"),
    category: t.category,
    kind: t.kind,
    endpointUrl: t.endpointUrl,
    manifestUrl: t.manifestUrl,
    packageSpec,
    launch: t.launch,
    sourceUrl: t.sourceUrl,
    repoUrl: t.repoUrl,
    enrichment: t.enrichment ? { ...t.enrichment } : {},
  };
}

export interface FetchRegistryOptions {
  url?: string;
  localDir?: string;
  net?: SafeRequestOptions;
}

/** Pulls the public registry index over HTTPS and falls back cleanly to local open-source files if offline. */
export async function fetchOpenRegistry(opts: FetchRegistryOptions = {}): Promise<{ source: "remote" | "local"; targets: RegistryTarget[] }> {
  const url = opts.url ?? process.env.VERIFIED_REGISTRY_URL ?? DEFAULT_OPEN_REGISTRY_URL;
  if (url) {
    try {
      const res = await safeRequest(url, { ...opts.net, method: "GET", timeoutMs: 8000 });
      if (res.status === 200) {
        const text = (await readBody(res, 4_000_000)).toString("utf8");
        const body = JSON.parse(text) as { version?: unknown; targets?: unknown[] };
        if (body && body.version === 1 && Array.isArray(body.targets)) {
          const valid: RegistryTarget[] = [];
          const seen = new Set<string>();
          for (const item of body.targets) {
            const v = validateRegistryTarget(item);
            if (v.ok && !seen.has(v.target.slug)) {
              seen.add(v.target.slug);
              valid.push(v.target);
            }
          }
          if (valid.length > 0) return { source: "remote", targets: valid.sort((a, b) => a.slug.localeCompare(b.slug)) };
        }
      } else {
        res.abort();
      }
    } catch { /* fall back to local directory */ }
  }
  if (opts.localDir && existsSync(opts.localDir)) {
    return { source: "local", targets: loadRegistryDir(opts.localDir) };
  }
  throw new Error(`Could not load open registry from ${url}${opts.localDir ? ` or ${opts.localDir}` : ""}`);
}
