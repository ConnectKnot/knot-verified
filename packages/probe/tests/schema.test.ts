import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSchema, validateWith } from "../src/schema";

test("draft-07, 2020-12 and undeclared schemas are all understood", () => {
  assert.equal(checkSchema({ $schema: "http://json-schema.org/draft-07/schema#", type: "object", properties: { a: { type: "string" } } }).ok, true);
  assert.equal(checkSchema({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object" }).ok, true);
  assert.equal(checkSchema({ type: "object" }).ok, true);
});

test("an unknown $schema does not throw and is judged on its content", () => {
  assert.equal(checkSchema({ $schema: "http://example.com/custom", type: "object" }).ok, true);
  assert.equal(checkSchema({ $schema: "http://json-schema.org/draft-04/schema#", type: "object" }).ok, true);
});

test("a schema that is wrong is reported, never thrown", () => {
  const r = checkSchema({ $schema: "http://json-schema.org/draft-07/schema#", type: "banana" });
  assert.equal(r.ok, false);
  assert.match(r.error ?? "", /type/);
});

test("validation uses the declared draft", () => {
  const s = { $schema: "http://json-schema.org/draft-07/schema#", type: "object", required: ["a"], properties: { a: { type: "string" } } };
  assert.equal(validateWith(s, { a: "x" }).ok, true);
  assert.equal(validateWith(s, {}).ok, false);
});
