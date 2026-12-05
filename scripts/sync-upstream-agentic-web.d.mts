export const UPSTREAM_URL: string;
export function cleanText(value: unknown): string;
export function slugify(value: unknown): string;
export function stripTrackingParams(rawUrl: string): string;
export function normalizeSiteKey(rawUrl: string): string;
export function classifyAgenticCategory(name: string, description: string): string;
export interface ParsedUpstreamRow {
  name: string;
  author: string;
  description: string;
  sourceUrl: string;
  manifestUrl: string;
  networkManifestUrl?: string;
  networkUrl?: string;
  repoUrl?: string;
  category: string;
}
export function parseUpstreamMarkdown(markdown: string): ParsedUpstreamRow[];
export interface DiscoveredTarget {
  $schema: string;
  slug: string;
  surface: "agentic_web";
  name: string;
  author: string;
  tier: string;
  category: string;
  kind: "remote";
  manifestUrl: string;
  sourceUrl: string;
  repoUrl?: string;
}
export function discoverMissingTargets(opts: {
  markdown: string;
  registryDir: string;
  existingSlugs?: string[];
}): DiscoveredTarget[];
