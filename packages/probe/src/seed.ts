/** Turns an approved candidate (docs/verified/candidates.json) into a server row. No database access. */
export interface Candidate {
  name: string;
  title: string;
  author: string;
  kind: string;
  remote: string[];
  pkgs: string[];
  src: string;
  repo?: string | null;
  tier: string;
  version?: string;
}

export interface ServerSeed {
  slug: string;
  name: string;
  author: string;
  registryName?: string;
  tier: string;
  category: string;
  kind: "remote" | "stdio";
  endpointUrl?: string;
  packageSpec?: string;
  launch?: { bin?: string; args?: string[] };
  sourceUrl: string;
  repoUrl?: string;
}

/** Public URLs are forever, so awkward registry titles get a fixed short slug. */
const SLUG_OVERRIDES: Record<string, string> = {
  "com.atlassian/atlassian-mcp-server": "atlassian",
  "com.figma.mcp/mcp": "figma",
};

export const CATEGORIES: Record<string, string> = {
  github: "Developer tools", postman: "Developer tools", snyk: "Developer tools", serena: "Developer tools", "desktop-commander": "Developer tools", "next-js-devtools": "Developer tools",
  sentry: "Observability and infra", posthog: "Observability and infra", grafana: "Observability and infra", cloudflare: "Observability and infra", vercel: "Observability and infra", terraform: "Observability and infra", kubernetes: "Observability and infra",
  stripe: "Payments", paypal: "Payments",
  notion: "Productivity", linear: "Productivity", atlassian: "Productivity", zapier: "Productivity", airtable: "Productivity",
  supabase: "Data and databases", neon: "Data and databases", prisma: "Data and databases", mongodb: "Data and databases", clickhouse: "Data and databases",
  figma: "Design and media", canva: "Design and media", webflow: "Design and media",
  firecrawl: "Search and web", apify: "Search and web", tavily: "Search and web", "brave-search": "Search and web", perplexity: "Search and web", exa: "Search and web",
  context7: "Docs and knowledge", mintlify: "Docs and knowledge", "mapbox-docs": "Docs and knowledge", "microsoft-learn": "Docs and knowledge", deepwiki: "Docs and knowledge", "hugging-face": "Docs and knowledge",
  browserbase: "Browser automation", playwright: "Browser automation", "chrome-devtools": "Browser automation",
};

/** Subcommands and arguments a stdio server needs to start in stdio mode. Reviewed by a person. */
export const LAUNCH: Record<string, { bin?: string; args?: string[] }> = {
  serena: { bin: "serena", args: ["start-mcp-server"] },
  snyk: { args: ["mcp", "-t", "stdio"] },
  "filesystem-reference": { args: ["/tmp"] },
};

export const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** The plain streamable endpoint: no template variables, no login variant, /mcp over /sse. */
export function pickRemoteUrl(urls: string[]): string | undefined {
  const ok = urls.filter((u) => !/[{}]/.test(u) && !/[?&]login\b/.test(u));
  return ok.find((u) => /\/mcp\/?$/.test(u)) ?? ok.find((u) => !/\/sse\/?$/.test(u)) ?? ok[0];
}

/** Resolves "npm:@scope/name" or "pypi:name" to a version string, or undefined. */
export type VersionResolver = (pkg: string) => Promise<string | undefined>;

export async function candidateToServer(c: Candidate, resolveVersion: VersionResolver): Promise<ServerSeed> {
  const slug = SLUG_OVERRIDES[c.name] ?? slugify(c.title && c.title !== c.name ? c.title : c.name);
  const base = {
    slug, category: c.name.startsWith("modelcontextprotocol/") ? "Reference servers" : CATEGORIES[slug] ?? "Other", name: c.title || c.name, author: c.author,
    registryName: c.name.includes("/") && !c.name.startsWith("modelcontextprotocol/") && c.name !== "devin/deepwiki" ? c.name : undefined,
    tier: c.tier, sourceUrl: c.src, repoUrl: c.repo ?? undefined,
  };
  const remote = pickRemoteUrl(c.remote);
  if (remote) return { ...base, kind: "remote", endpointUrl: remote };
  const oci = c.pkgs.find((p) => p.startsWith("oci:"));
  const pkg = c.pkgs.find((p) => p.startsWith("npm:") || p.startsWith("pypi:"));
  if (!pkg && oci) return { ...base, kind: "stdio", packageSpec: oci, ...(LAUNCH[slug] ? { launch: LAUNCH[slug] } : {}) };
  if (!pkg) throw new Error(`${c.name}: no npm, pypi or oci package and no usable remote`);
  const version = await resolveVersion(pkg);
  if (!version) throw new Error(`${c.name}: cannot pin ${pkg}`);
  return { ...base, kind: "stdio", packageSpec: `${pkg}@${version}`, ...(LAUNCH[slug] ? { launch: LAUNCH[slug] } : {}) };
}

/** Looks up the current version of an "npm:" or "pypi:" package. Needs network. */
export const registryVersionResolver: VersionResolver = async (pkg) => {
  const [kind, name] = [pkg.slice(0, pkg.indexOf(":")), pkg.slice(pkg.indexOf(":") + 1)];
  const url = kind === "npm" ? `https://registry.npmjs.org/${name.replace("/", "%2F")}/latest` : `https://pypi.org/pypi/${name}/json`;
  const res = await fetch(url);
  if (!res.ok) return undefined;
  const body = (await res.json()) as { version?: string; info?: { version?: string } };
  return kind === "npm" ? body.version : body.info?.version;
};
