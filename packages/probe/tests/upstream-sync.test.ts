import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { validateRegistryTarget } from "../src/registry";
import {
  classifyAgenticCategory,
  discoverMissingTargets,
  normalizeSiteKey,
  parseUpstreamMarkdown,
} from "../../../scripts/sync-upstream-agentic-web.mjs";

const SAMPLE_MARKDOWN = `
|Website|Name|Description|Author|Network|
|---|---|---|---|---|
|https://connectknot.com/verified/|Knot Verified|Neutral runtime observatory for MCP servers and Open Agentic Websites.|JustinRWong|[Link](https://connectknot.com/verified/knot_verified.network.json)|
|https://soi-light-table.pages.dev/|Soi|Hold a work-abroad contract up to the light before signing (first corridor: Vietnam to Japan). Compares fees, deposits, passports, hours and overtime with rules quoted from public sources. Open source: https://github.com/duongnq2798/soi-light-table|duongnq2798|[Link](https://soi-light-table.pages.dev/soi.network.json)|
|https://xgbtxy.github.io/open-agentic-guard/|Open Agentic Guard|Deterministic client-side CaMeL Indirect Prompt Injection (IPI), BiDi Trojan Source, and Unicode Tag verification node enforcing sly_data isolation and SHA-256 policy receipts. Open source (MIT): https://github.com/xgbtxy/open-agentic-guard|xgbtxy|[Link](https://xgbtxy.github.io/open-agentic-guard/open_agentic_guard)|
|https://collision.example.org/?utm_source=test|Postman|Developer API workflow companion with OpenAPI checks — clean summary|-|[Link](https://collision.example.org/postman.network.json)|
`;

test("normalizeSiteKey lowercases origin and strips trailing slash", () => {
  assert.equal(normalizeSiteKey("https://ConnectKnot.com/verified/"), "https://connectknot.com/verified");
  assert.equal(normalizeSiteKey("https://connectknot.com/verified"), "https://connectknot.com/verified");
  assert.equal(normalizeSiteKey("https://soi-light-table.pages.dev/?utm_source=abc"), "https://soi-light-table.pages.dev");
});

test("classifyAgenticCategory maps Civic and safety and Trust and security accurately", () => {
  assert.equal(
    classifyAgenticCategory(
      "Soi",
      "Hold a work-abroad contract up to the light before signing. Compares fees, passports, hours and overtime with public sources.",
    ),
    "Civic and safety",
  );
  assert.equal(
    classifyAgenticCategory(
      "Open Agentic Guard",
      "Deterministic CaMeL Indirect Prompt Injection (IPI), BiDi Trojan Source verification node enforcing sly_data isolation.",
    ),
    "Trust and security",
  );
});

test("parseUpstreamMarkdown cleans em-dashes, strips tracking query params and extracts repoUrl", () => {
  const rows = parseUpstreamMarkdown(SAMPLE_MARKDOWN);
  assert.equal(rows.length, 4);
  const soi = rows.find((r) => r.name === "Soi");
  assert.ok(soi);
  assert.equal(soi.repoUrl, "https://github.com/duongnq2798/soi-light-table");
  assert.equal(soi.category, "Civic and safety");

  const collision = rows.find((r) => r.name === "Postman");
  assert.ok(collision);
  assert.equal(collision.sourceUrl, "https://collision.example.org/");
  assert.equal(collision.author, "collision.example.org");
  assert.ok(!collision.description.includes("—"));
});

test("discoverMissingTargets skips existing entries, handles slug collisions and validates against target schema", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "kv-upstream-test-"));
  try {
    mkdirSync(path.join(tmpDir, "mcp"), { recursive: true });
    mkdirSync(path.join(tmpDir, "agents"), { recursive: true });

    writeFileSync(
      path.join(tmpDir, "mcp", "postman.json"),
      JSON.stringify({
        slug: "postman",
        surface: "mcp",
        name: "Postman",
        author: "Postman",
        category: "Developer tools",
        kind: "remote",
        endpointUrl: "https://mcp.postman.com/mcp",
        sourceUrl: "https://mcp.postman.com",
      }),
    );

    writeFileSync(
      path.join(tmpDir, "agents", "knot-verified.json"),
      JSON.stringify({
        slug: "knot-verified",
        surface: "agentic_web",
        name: "Knot Verified",
        author: "Knot",
        category: "Trust and security",
        kind: "remote",
        manifestUrl: "https://connectknot.com/verified/agent-manifest.json",
        sourceUrl: "https://connectknot.com/verified",
      }),
    );

    const discovered = discoverMissingTargets({
      markdown: SAMPLE_MARKDOWN,
      registryDir: tmpDir,
    });

    assert.equal(discovered.length, 3);
    assert.ok(!discovered.some((t) => t.slug === "knot-verified"));

    const soi = discovered.find((t) => t.slug === "soi");
    assert.ok(soi);
    assert.equal(soi.category, "Civic and safety");
    assert.equal(soi.manifestUrl, "https://soi-light-table.pages.dev/agent-manifest.json");
    assert.equal(validateRegistryTarget(soi).ok, true);

    const guard = discovered.find((t) => t.slug === "open-agentic-guard");
    assert.ok(guard);
    assert.equal(guard.category, "Trust and security");
    assert.equal(guard.manifestUrl, "https://xgbtxy.github.io/open-agentic-guard/agent-manifest.json");
    assert.equal(validateRegistryTarget(guard).ok, true);

    const postmanAgent = discovered.find((t) => t.slug === "postman-agent");
    assert.ok(postmanAgent, "Expected collision with mcp/postman to produce postman-agent");
    assert.equal(validateRegistryTarget(postmanAgent).ok, true);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
