import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSafeArgs, classifyTool, MUTATION_WORDS } from "../src/safe-calls";

const ro = { readOnlyHint: true };

test("a read-only annotated tool with a benign name is safe", () => {
  assert.equal(classifyTool({ name: "get_weather", annotations: ro, inputSchema: { type: "object" } }).safe, true);
  assert.equal(classifyTool({ name: "searchDocs", annotations: ro, inputSchema: { type: "object" } }).safe, true);
});

test("an unannotated tool is not safe", () => {
  const r = classifyTool({ name: "get_weather", inputSchema: { type: "object" } });
  assert.equal(r.safe, false);
  assert.match(r.reason, /not_annotated_read_only/);
});

test("destructive or non read-only hints are not safe", () => {
  assert.equal(classifyTool({ name: "get_x", annotations: { readOnlyHint: true, destructiveHint: true } }).safe, false);
  assert.equal(classifyTool({ name: "get_x", annotations: { readOnlyHint: false } }).safe, false);
});

test("every mutation word in a tool name blocks it, even when annotated read-only", () => {
  for (const word of MUTATION_WORDS) {
    for (const name of [`${word}_thing`, `thing_${word}`, `${word.toUpperCase()}`, `thing${word[0].toUpperCase()}${word.slice(1)}`]) {
      const r = classifyTool({ name, annotations: ro });
      assert.equal(r.safe, false, name);
    }
  }
});

test("a description that opens with a mutation verb blocks the tool", () => {
  assert.equal(classifyTool({ name: "thing", description: "Deletes the thing.", annotations: ro }).safe, false);
  assert.equal(classifyTool({ name: "thing", description: "Returns the thing. Does not delete.", annotations: ro }).safe, true);
});

test("the reviewed allowlist can replace the annotation but never the name rule", () => {
  const allow = new Set(["get_weather", "create_issue"]);
  assert.equal(classifyTool({ name: "get_weather" }, allow).safe, true);
  assert.equal(classifyTool({ name: "create_issue" }, allow).safe, false);
});

test("builds arguments from const, default, enum, examples and types", () => {
  const schema = {
    type: "object",
    required: ["a", "b", "c", "d", "e", "f", "g"],
    properties: {
      a: { const: "x" }, b: { default: 3 }, c: { enum: ["one", "two"] }, d: { type: "string" }, e: { type: "integer", minimum: 5 },
      f: { type: "boolean" }, g: { type: "array", items: { type: "string" } }, optional: { type: "string" },
    },
  };
  const r = buildSafeArgs(schema);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.args, { a: "x", b: 3, c: "one", d: "knot-verified-probe", e: 5, f: false, g: [] });
  }
});

test("refuses when a required argument cannot be built validly", () => {
  assert.equal(buildSafeArgs({ type: "object", required: ["p"], properties: { p: { type: "string", pattern: "^[A-Z]{3}-\\d{4}$" } } }).ok, false);
  assert.equal(buildSafeArgs({ type: "object", required: ["p"], properties: { p: {} } }).ok, true);
});

test("respects string length and format", () => {
  const r = buildSafeArgs({ type: "object", required: ["u", "m"], properties: { u: { type: "string", format: "uri" }, m: { type: "string", minLength: 30 } } });
  assert.equal(r.ok, true);
  if (r.ok) { assert.match(String(r.args.u), /^https:\/\//); assert.ok(String(r.args.m).length >= 30); }
});

test("arguments are marked synthetic when any value is made up", () => {
  const made = buildSafeArgs({ type: "object", required: ["p"], properties: { p: { type: "string" } } });
  assert.equal(made.ok && made.synthetic, true);
  const fromSchema = buildSafeArgs({ type: "object", required: ["p"], properties: { p: { enum: ["a"] } } });
  assert.equal(fromSchema.ok && fromSchema.synthetic, false);
  const none = buildSafeArgs({ type: "object", properties: {} });
  assert.equal(none.ok && none.synthetic, false);
});
