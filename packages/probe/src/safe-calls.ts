import { validateWith } from "./schema";

/**
 * The public mutation list. A tool whose name or description opens with one of these is never
 * called, whatever its annotations say. Versioned with the methodology.
 */
export const MUTATION_WORDS = [
  "create", "add", "insert", "update", "edit", "modify", "set", "put", "patch", "write", "append", "delete", "remove", "drop",
  "destroy", "clear", "reset", "purge", "truncate", "send", "post", "publish", "push", "upload", "move", "rename", "copy",
  "execute", "exec", "run", "eval", "invoke", "deploy", "restart", "stop", "start", "kill", "cancel", "approve", "merge", "commit",
  "revoke", "grant", "invite", "sign", "pay", "transfer", "charge", "refund", "order", "buy", "subscribe", "unsubscribe", "enable",
  "disable", "install", "uninstall", "import", "sync", "trigger", "submit", "apply", "schedule", "assign", "archive", "close",
  "click", "type", "navigate", "fill", "press", "drag", "upsert", "save", "store", "replace", "reply", "forward", "share", "lock", "unlock",
];
const WORDS = new Set(MUTATION_WORDS);

const tokens = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean).map((t) => t.toLowerCase());

/** Base verb or an inflected form of it (sends, sent is not covered, deleted, creating). */
function inflectedMutation(tok: string): boolean {
  if (WORDS.has(tok)) return true;
  for (const suf of ["es", "s", "ed", "d", "ing"]) {
    if (tok.endsWith(suf)) {
      const stem = tok.slice(0, -suf.length);
      if (WORDS.has(stem) || (suf === "ing" && WORDS.has(stem + "e")) || (suf === "ing" && stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2] && WORDS.has(stem.slice(0, -1)))) return true;
    }
  }
  return false;
}

export interface ToolLike {
  name: string;
  description?: string;
  annotations?: Record<string, unknown>;
  inputSchema?: Record<string, unknown>;
}

export interface Classification { safe: boolean; reason: string }

/**
 * Safe means all of: not on the mutation list by name or by the opening word of its description,
 * and annotated read-only (not destructive) or on the reviewed allowlist.
 * Exact base verbs block anywhere in the name. Inflected forms ("posts") block only in first position,
 * so "get_posts" still reads.
 */
export function classifyTool(tool: ToolLike, allow?: ReadonlySet<string>): Classification {
  const nameTokens = tokens(tool.name);
  if (nameTokens.some((t, i) => (i === 0 ? inflectedMutation(t) : WORDS.has(t)))) return { safe: false, reason: "mutation_name" };
  const first = tokens(tool.description ?? "")[0];
  if (first && inflectedMutation(first)) return { safe: false, reason: "mutation_description" };
  const a = tool.annotations ?? {};
  if (allow?.has(tool.name)) return { safe: true, reason: "allowlisted" };
  if (a.readOnlyHint === true && a.destructiveHint !== true) return { safe: true, reason: "annotated_read_only" };
  return { safe: false, reason: "not_annotated_read_only" };
}

type Schema = Record<string, unknown>;
const FORMATS: Record<string, string> = {
  uri: "https://example.com/", url: "https://example.com/", email: "probe@example.com", date: "2020-01-01",
  "date-time": "2020-01-01T00:00:00Z", uuid: "00000000-0000-4000-8000-000000000000", hostname: "example.com", ipv4: "192.0.2.1",
};

class Unbuildable extends Error {}

/** Set while building when a value had to be made up rather than taken from the schema. */
let madeUp = false;

function build(s: Schema, depth = 0): unknown {
  if (depth > 6) throw new Unbuildable("too_deep");
  if ("const" in s) return s.const;
  if ("default" in s) return s.default;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  for (const key of ["anyOf", "oneOf"] as const) {
    const branches = s[key];
    if (Array.isArray(branches) && branches.length) return build(branches[0] as Schema, depth + 1);
  }
  let type = s.type;
  if (Array.isArray(type)) type = type.find((t) => t !== "null") ?? type[0];
  if (!type && s.properties) type = "object";
  switch (type) {
    case "string": {
      if (s.pattern) throw new Unbuildable("pattern_unbuildable");
      madeUp = true;
      let v = typeof s.format === "string" && FORMATS[s.format] ? FORMATS[s.format] : "knot-verified-probe";
      if (typeof s.minLength === "number") while (v.length < s.minLength) v += "x";
      if (typeof s.maxLength === "number") v = v.slice(0, Math.max(0, s.maxLength));
      return v;
    }
    case "integer":
    case "number": {
      const min = typeof s.minimum === "number" ? s.minimum : typeof s.exclusiveMinimum === "number" ? s.exclusiveMinimum + 1 : undefined;
      const max = typeof s.maximum === "number" ? s.maximum : undefined;
      madeUp = true;
      let v = min ?? 1;
      if (max !== undefined && v > max) v = max;
      return v;
    }
    case "boolean": madeUp = true; return false;
    case "null": return null;
    case "array": {
      const n = typeof s.minItems === "number" ? s.minItems : 0;
      const item = (s.items && typeof s.items === "object" ? s.items : {}) as Schema;
      return Array.from({ length: n }, () => build(item, depth + 1));
    }
    case "object": {
      const out: Record<string, unknown> = {};
      const props = (s.properties ?? {}) as Record<string, Schema>;
      for (const key of (Array.isArray(s.required) ? s.required : []) as string[]) out[key] = build(props[key] ?? {}, depth + 1);
      return out;
    }
    default: madeUp = true; return "knot-verified-probe";
  }
}

/** Arguments for a safe call, built only from the tool's own schema. */
export function buildSafeArgs(schema: Schema | undefined): { ok: true; args: Record<string, unknown>; synthetic: boolean } | { ok: false; reason: string } {
  madeUp = false;
  const root = schema && typeof schema === "object" ? schema : { type: "object" };
  try {
    const args = build({ ...root, type: "object" }) as Record<string, unknown>;
    const v = validateWith(root, args);
    if (!v.ok) return { ok: false, reason: `args_invalid: ${v.error}` };
    return { ok: true, args, synthetic: madeUp };
  } catch (e) {
    return { ok: false, reason: e instanceof Unbuildable ? e.message : "args_unbuildable" };
  }
}

/** Arguments that break the tool's own schema, or undefined when none can be crafted. */
export function buildBadArgs(schema: Schema | undefined): Record<string, unknown> | undefined {
  if (!schema) return undefined;
  if (Array.isArray(schema.required) && schema.required.length) return {};
  const props = (schema.properties ?? {}) as Record<string, Schema>;
  for (const [key, p] of Object.entries(props)) {
    const t = Array.isArray(p.type) ? p.type[0] : p.type;
    if (t === "string") return { [key]: 12345 };
    if (t === "integer" || t === "number") return { [key]: "not-a-number" };
    if (t === "boolean") return { [key]: "not-a-boolean" };
    if (t === "array") return { [key]: "not-an-array" };
  }
  return undefined;
}
