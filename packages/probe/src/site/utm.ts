export const UTM_SOURCE = "knot-verified";

export interface UtmParts { medium: string; campaign: string; content?: string }

/** Tags a URL so a visit or connection can be traced to the listing that sent it. Safe to apply twice. */
export function withUtm(url: string, p: UtmParts): string {
  const u = new URL(url);
  u.searchParams.set("utm_source", UTM_SOURCE);
  u.searchParams.set("utm_medium", p.medium);
  u.searchParams.set("utm_campaign", p.campaign);
  if (p.content) u.searchParams.set("utm_content", p.content);
  return u.toString();
}
