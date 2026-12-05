import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { StdioMcpClient, dockerRunArgs, stdioSpecFor, detectsMissingCredentials } from "../src/client/stdio";
import { runL0 } from "../src/layers/l0";
import { runL1 } from "../src/layers/l1";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-stdio.mjs");
const local = (mode: string) => new StdioMcpClient({ command: process.execPath, args: [script], env: { MODE: mode } }, { timeoutMs: 1500 });

test("a healthy stdio server passes L0 and L1", async () => {
  const c = local("healthy");
  const l0 = await runL0(c);
  assert.equal(l0.ok, true);
  assert.equal(l0.checks.find((x) => x.id === "L0.tls")?.status, "skipped");
  const l1 = await runL1(c, l0);
  assert.equal(l1.checks.some((x) => x.status === "fail"), false);
  await c.close();
});

test("a server that exits asking for a key is flagged as needing credentials", async () => {
  const c = local("needs_key");
  const l0 = await runL0(c);
  assert.equal(l0.ok, false);
  assert.equal(detectsMissingCredentials(c.stderrTail()), true);
  await c.close();
});

test("a silent exit and garbage output fail L0.initialize without hanging", async () => {
  for (const mode of ["exit_silently", "garbage"]) {
    const c = local(mode);
    const l0 = await runL0(c);
    assert.equal(l0.checks.find((x) => x.id === "L0.initialize")?.status, "fail", mode);
    await c.close();
  }
});

test("a command that cannot start fails L0.reachable", async () => {
  const c = new StdioMcpClient({ command: "/nonexistent/binary", args: [] }, { timeoutMs: 1000 });
  const l0 = await runL0(c);
  assert.equal(l0.checks.find((x) => x.id === "L0.reachable")?.status, "fail");
});

test("launch settings add a subcommand and arguments to the package", () => {
  assert.deepEqual(stdioSpecFor("npm:snyk@1.2.3", { args: ["mcp", "-t", "stdio"] }).args, ["-y", "snyk@1.2.3", "mcp", "-t", "stdio"]);
  assert.deepEqual(stdioSpecFor("pypi:serena-agent@2.1.0", { bin: "serena", args: ["start-mcp-server"] }).args, ["--from", "serena-agent==2.1.0", "serena", "start-mcp-server"]);
  assert.deepEqual(stdioSpecFor("npm:@modelcontextprotocol/server-filesystem@2.1.0", { args: ["/tmp"] }).args.slice(-1), ["/tmp"]);
});

test("missing or null launch settings mean none", () => {
  assert.deepEqual(stdioSpecFor("npm:x@1.0.0", null).args, ["-y", "x@1.0.0"]);
  assert.deepEqual(stdioSpecFor("npm:x@1.0.0", undefined).args, ["-y", "x@1.0.0"]);
});

test("the python image carries git and the sandbox has room to install", () => {
  assert.match(stdioSpecFor("pypi:mcp-server-git@1.0.0").image ?? "", /bookworm$/);
  const joined = dockerRunArgs(stdioSpecFor("npm:x@1.0.0"), "p").join(" ");
  assert.match(joined, /--memory=1g/);
  assert.match(joined, /size=768m/);
});

test("a server that cannot start without a cluster or config is recognised", () => {
  assert.equal(detectsMissingCredentials("unable to create kubernetes target provider: no current-context is set and no contexts are defined in kubeconfig."), true);
  assert.equal(detectsMissingCredentials("Error: SNOWFLAKE_ACCOUNT is not configured"), true);
  assert.equal(detectsMissingCredentials("ENOSPC: no space left on device"), false);
});

test("credential detection is specific", () => {
  assert.equal(detectsMissingCredentials("Error: GITHUB_TOKEN is required"), true);
  assert.equal(detectsMissingCredentials("Please set API_KEY"), true);
  assert.equal(detectsMissingCredentials("401 Unauthorized"), true);
  assert.equal(detectsMissingCredentials("Cannot find module 'foo'"), false);
});

test("the container is sandboxed: no mounts, no host network, no secrets, dropped capabilities", () => {
  const spec = stdioSpecFor("npm:@scope/server@1.2.3");
  const args = dockerRunArgs(spec, "probe-1");
  const joined = args.join(" ");
  for (const banned of ["-v ", "--volume", "--mount", "--env-file", "--privileged", "--network=host", "--net=host", "--pid=host", "docker.sock"]) assert.equal(joined.includes(banned), false, banned);
  for (const required of ["--rm", "-i", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit", "--memory", "--user"]) assert.ok(joined.includes(required), required);
  const envs = args.filter((a, i) => args[i - 1] === "-e");
  assert.ok(envs.every((e) => /^(HOME|npm_config_cache|UV_CACHE_DIR|XDG_CACHE_HOME|PYTHONDONTWRITEBYTECODE|CI)=/.test(e)), envs.join(","));
  assert.ok(args.includes("@scope/server@1.2.3"));
});

test("container images run as given and must carry a tag", () => {
  const spec = stdioSpecFor("oci:docker.io/hashicorp/terraform-mcp-server:1.4.1");
  const args = dockerRunArgs(spec, "p");
  assert.equal(args[args.length - 1], "docker.io/hashicorp/terraform-mcp-server:1.4.1");
  assert.throws(() => stdioSpecFor("oci:docker.io/x/y:latest"), /pinned/);
  assert.throws(() => stdioSpecFor("oci:docker.io/x/y"), /pinned/);
});

test("package specs are parsed and must be pinned", () => {
  assert.deepEqual(stdioSpecFor("pypi:mcp-server-time@2025.1.1").args.slice(-1), ["mcp-server-time==2025.1.1"]);
  assert.throws(() => stdioSpecFor("npm:@scope/server"), /pinned/);
});
