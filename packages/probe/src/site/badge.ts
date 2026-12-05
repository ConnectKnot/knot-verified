import { freshness } from "./freshness";
import type { ServerView } from "./types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const COLORS: Record<string, string> = { alive: "#1a7f37", degraded: "#9a6700", dead: "#cf222e", unverifiable: "#57606a", neutral: "#57606a" };
const width = (s: string) => Math.ceil(s.length * 6.4) + 14;

/** The verdict is written as a word, so the color is never the only signal. */
export function badgeSvg(server: ServerView, now = Date.now()): string {
  const c = server.current;
  const fresh = c ? freshness(c.checkedAt, now) : undefined;
  const date = c ? c.checkedAt.slice(0, 10) : "";
  let verdict: string;
  let color: string;
  let title: string;
  if (!c) { verdict = "not yet checked"; color = COLORS.neutral; title = `Knot Verified: ${server.name} is not yet checked`; }
  else if (fresh === "expired") { verdict = "expired"; color = COLORS.neutral; title = `Knot Verified: ${server.name} last checked ${date}, result expired`; }
  else {
    verdict = fresh === "stale" ? `${c.verdict}, stale` : c.verdict;
    color = COLORS[c.verdict] ?? COLORS.neutral;
    title = `Knot Verified: ${server.name} is ${c.verdict}, checked ${date}`;
  }
  const parts = [{ text: "Knot Verified", fill: "#24292f" }, { text: verdict, fill: color }, ...(date ? [{ text: date, fill: "#3b4350" }] : [])];
  let x = 0;
  const segs = parts.map((p) => { const w = width(p.text); const seg = { ...p, x, w }; x += w; return seg; });
  const total = x;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="22" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>`
    + `<clipPath id="r"><rect width="${total}" height="22" rx="4"/></clipPath><g clip-path="url(#r)">`
    + segs.map((s) => `<rect x="${s.x}" width="${s.w}" height="22" fill="${s.fill}"/>`).join("")
    + `</g><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">`
    + segs.map((s) => `<text x="${s.x + s.w / 2}" y="15">${esc(s.text)}</text>`).join("")
    + `</g></svg>`;
}
