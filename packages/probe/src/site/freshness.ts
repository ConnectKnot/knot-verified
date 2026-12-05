const HOUR = 3_600_000;

/** Methodology v1: fresh under 48 hours, stale up to 7 days, then expired and hidden. */
export function freshness(checkedAt: string, now = Date.now()): "fresh" | "stale" | "expired" {
  const age = now - Date.parse(checkedAt);
  return age < 48 * HOUR ? "fresh" : age < 7 * 24 * HOUR ? "stale" : "expired";
}
