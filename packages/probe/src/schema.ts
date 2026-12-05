import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020.js";

const draft07 = new Ajv({ strict: false, validateFormats: false, logger: false });
const draft2020 = new Ajv2020({ strict: false, validateFormats: false, logger: false });
type Schema = Record<string, unknown>;

/** Draft-07 schemas use the draft-07 validator. Everything else is read as 2020-12 with an unknown $schema ignored. */
function pick(schema: Schema): { ajv: Ajv; schema: Schema } {
  const declared = typeof schema.$schema === "string" ? schema.$schema : "";
  if (/draft-0[67]/.test(declared)) return { ajv: draft07, schema };
  if (/2020-12/.test(declared) || !declared) return { ajv: draft2020, schema };
  const { $schema: _ignored, ...rest } = schema;
  return { ajv: draft2020, schema: rest };
}

export function checkSchema(schema: Schema): { ok: boolean; error?: string } {
  try {
    const { ajv, schema: s } = pick(schema);
    return ajv.validateSchema(s) ? { ok: true } : { ok: false, error: ajv.errorsText(ajv.errors, { separator: "; " }).slice(0, 160) };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 160) };
  }
}

export function validateWith(schema: Schema, data: unknown): { ok: boolean; error?: string } {
  try {
    const { ajv, schema: s } = pick(schema);
    return ajv.validate(s, data) ? { ok: true } : { ok: false, error: ajv.errorsText(ajv.errors).slice(0, 200) };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 160) };
  }
}
