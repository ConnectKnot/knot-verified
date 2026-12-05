import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { candidateToServer, pickRemoteUrl, slugify, type Candidate } from "../src/seed";

function candidatesFile(): string {
  const pkgDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const mono = path.resolve(pkgDir, "..", "..", "docs", "verified", "candidates.json");
  const standalone = path.resolve(pkgDir, "..", "..", "docs", "candidates.json");
  return existsSync(mono) ? mono : standalone;
}

test("slugs are lowercase and url safe", () => {
  assert.equal(slugify("Next.js DevTools"), "next-js-devtools");
  assert.equal(slugify("Brave Search"), "brave-search");
  assert.equal(slugify("  GitHub  "), "github");
});

test("remote choice prefers the plain streamable endpoint", () => {
  assert.equal(pickRemoteUrl(["https://huggingface.co/mcp?login", "https://huggingface.co/mcp"]), "https://huggingface.co/mcp");
  assert.equal(pickRemoteUrl(["https://x.example/sse", "https://x.example/mcp"]), "https://x.example/mcp");
  assert.equal(pickRemoteUrl(["https://docs.mcp.cloudflare.com/mcp", "https://observability.mcp.cloudflare.com/mcp"]), "https://docs.mcp.cloudflare.com/mcp");
  assert.equal(pickRemoteUrl(["https://{region}.x.example/mcp"]), undefined);
});

const base: Candidate = { name: "io.github.x/y", title: "Y", author: "x (GitHub)", kind: "remote", remote: [], pkgs: [], src: "https://src", repo: "https://github.com/x/y", tier: "anchor", version: "1.0.0" };

test("a remote candidate becomes a remote server with no package", async () => {
  const s = await candidateToServer({ ...base, remote: ["https://y.example/mcp"], pkgs: ["npm:y"] }, async () => "9.9.9");
  assert.equal(s.kind, "remote");
  assert.equal(s.endpointUrl, "https://y.example/mcp");
  assert.equal(s.packageSpec, undefined);
});

test("a stdio candidate is pinned to the version the resolver returns", async () => {
  const s = await candidateToServer({ ...base, kind: "stdio", pkgs: ["npm:@scope/y"] }, async (pkg) => (pkg === "npm:@scope/y" ? "2.3.4" : undefined));
  assert.equal(s.kind, "stdio");
  assert.equal(s.packageSpec, "npm:@scope/y@2.3.4");
});

test("a stdio candidate whose version cannot be resolved is refused", async () => {
  await assert.rejects(() => candidateToServer({ ...base, kind: "stdio", pkgs: ["npm:@scope/y"] }, async () => undefined), /cannot pin/);
  await assert.rejects(() => candidateToServer({ ...base, kind: "stdio", pkgs: ["cargo:y"] }, async () => "1"), /no npm, pypi or oci package/);
  const oci = await candidateToServer({ ...base, kind: "stdio", pkgs: ["oci:docker.io/x/y:1.2.3"] }, async () => undefined);
  assert.equal(oci.packageSpec, "oci:docker.io/x/y:1.2.3");
});

test("servers that need a subcommand or argument carry launch settings", async () => {
  const list = JSON.parse(readFileSync(candidatesFile(), "utf8")) as Candidate[];
  const by = Object.fromEntries((await Promise.all(list.map((c) => candidateToServer(c, async () => "1.0.0")))).map((s) => [s.slug, s]));
  assert.deepEqual(by.serena.launch, { bin: "serena", args: ["start-mcp-server"] });
  assert.deepEqual(by.snyk.launch, { args: ["mcp", "-t", "stdio"] });
  assert.deepEqual(by["filesystem-reference"].launch, { args: ["/tmp"] });
});

test("the approved list yields 50 unique servers with a usable target each", async () => {
  const file = candidatesFile();
  const list = JSON.parse(readFileSync(file, "utf8")) as Candidate[];
  assert.equal(list.length, 50);
  const servers = await Promise.all(list.map((c) => candidateToServer(c, async () => "1.0.0")));
  assert.equal(new Set(servers.map((s) => s.slug)).size, 50);
  for (const s of servers) assert.ok(s.endpointUrl || s.packageSpec, s.slug);
  assert.equal(servers.filter((s) => s.tier === "anchor").length, 30);
  assert.deepEqual(servers.filter((s) => s.category === "Other").map((s) => s.slug), [], "every approved server has a category");
});
