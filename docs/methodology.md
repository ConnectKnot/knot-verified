# Knot Verified methodology v1.1.0

Knot Verified publishes what a deterministic probe measured about an MCP server or an Open Agentic Website. Anyone can re-run the probe and get the same facts.

## Surfaces covered

- **MCP servers (`surface: "mcp"`):** Remote streamable HTTP or stdio servers measured across `L0`, `L1` and `L2`, plus `B0` browser CORS readiness facts.
- **Open Agentic Websites (`surface: "agentic_web"`):** Public browser-executed agent networks conforming to the Open Agentic Web MVP profile, measured across `W0`, `W1` and `W2`.

## What a listing shows

- A verdict: alive, degraded, dead or unverifiable.
- The checked-at time and the server or network version that was checked.
- Every check result, with the raw response, for the last 30 days.
- Latency, uptime, browser CORS posture and security facts. These are numbers and facts, not part of the verdict.
- A machine-readable NANDA `AgentFacts` receipt with a SHA-256 digest of the latest check evidence.

## What Verified does not measure

- Popularity, stars or downloads. They appear beside a listing and never change it.
- Reviews or ratings.
- Source code quality.
- Usefulness.
- Anything judged by an LLM.
- Anything bought. Money, sponsorship and Knot's commercial programs never change a verdict, rank or badge.

## Verdicts

A verdict follows mechanically from the check results below. No human edits it.

| Verdict | Rule |
|---|---|
| Alive | Root liveness (`L0` or `W0`) passes. Every contract check (`L1` or `W1`) passes. Every behavior check (`L2` or `W2`) that ran passes. |
| Degraded | Root liveness (`L0` or `W0`) passes and at least one contract or behavior check that ran fails. |
| Dead | Root liveness (`L0` or `W0`) fails on three attempts in one run, 60 seconds apart, while the probe's own control check passes. |
| Unverifiable | The probe cannot check past liveness, or cannot check at all, for a reason that is not the target's fault. See below. |

Unverifiable is a different status from a failure. An unverifiable target never gets a low or negative mark.

A target is unverifiable when any of these is true:

- It answers but requires credentials or OAuth. The listing shows that it is alive and which auth it asks for.
- It is a stdio server that cannot start without credentials or services the sandbox does not have.
- The probe's control check failed in the same run, so the probe cannot trust its own network.

## MCP server check layers

Each check is a yes or no. Each has a stable ID that appears in the raw results.

### L0 Liveness

It tells you the server exists and speaks MCP, and nothing more.

| ID | Passes when |
|---|---|
| `L0.reachable` | DNS resolves and the connection opens (remote), or the process starts (stdio). |
| `L0.tls` | The TLS handshake succeeds with a valid certificate (remote only). |
| `L0.initialize` | `initialize` returns a result within 10 seconds. |
| `L0.protocol_version` | The result names a protocol version published in the MCP spec. |
| `L0.capabilities` | The result includes a `capabilities` object. |

### L1 Contract

It catches servers that handshake and then return garbage.

| ID | Passes when |
|---|---|
| `L1.server_info` | `serverInfo` has a non-empty name and version. |
| `L1.envelope` | Every response is valid JSON-RPC 2.0 with a matching id. |
| `L1.tools_list` | `tools/list` returns, if the server declares tools. |
| `L1.tool_schemas` | Every tool has a name and an `inputSchema` that is valid JSON Schema. |
| `L1.resources_list` | `resources/list` returns valid entries, if the server declares resources. |
| `L1.prompts_list` | `prompts/list` returns valid entries, if the server declares prompts. |
| `L1.unknown_method` | An unknown method returns a JSON-RPC error with code -32601. |

### L2 Behavior

It checks that the server does the right thing, using only safe calls.

| ID | Passes when |
|---|---|
| `L2.call_ok` | A safe call returns a well-formed tool result. A result flagged as an error, or a -32602 refusal, still passes, because a harmless sandbox value can be rightly refused. A crash, a malformed reply or any other protocol error fails, unless the call used a made-up value such as a file path or an id. A server refusing a made-up value says nothing about it, so that call counts as untested. |
| `L2.output_schema` | If the tool declares an `outputSchema`, the structured result validates against it. |
| `L2.bad_input` | Arguments that break the tool's own schema return a clean error, not a crash or a success. |
| `L2.timeout` | A call that does not finish within 30 seconds ends with a clean error or a closed request, not a hung connection. |

A tool with no safe call is marked **behavior untested**. It is never guessed at, and it does not fail the server.

### B0 Browser CORS readiness (facts only for MCP)

For remote MCP servers, the probe sends an HTTP `OPTIONS` preflight with an external `Origin` header to record whether a browser-based agent can reach the server directly (`preflightAllowed`, `allowOrigin`, `exposesSessionId`). Servers built solely for CLI or server-to-server use are not penalized for omitting browser CORS headers.

## Open Agentic Website check layers

Open Agentic Websites run portable JSON networks directly inside a visitor's browser across origins, so public artifact CORS and framing headers are mandatory conformance checks.

### W0 Liveness and cross-origin public artifacts

| ID | Passes when |
|---|---|
| `W0.reachable` | DNS resolves and the manifest origin answers within 10 seconds. |
| `W0.tls` | The TLS handshake succeeds with a valid certificate over HTTPS. |
| `W0.manifest_json` | `agent-manifest.json` returns HTTP 200 and parses with a non-empty `networks` array. |
| `W0.cors_public_artifacts` | `agent-manifest.json`, the declared `.network.json` file and `links.json` send `Access-Control-Allow-Origin` permitting foreign browser callers without credentials. |

### W1 Contract

| ID | Passes when |
|---|---|
| `W1.manifest_schema` | The first network declares non-empty `name`, `front_man` and `hocon`, alongside `peer_policy.mode` and an `allowed_peers` array. |
| `W1.network_resolved` | The `.network.json` definition loads with valid JSON, defines the `front_man` inside `tools`, contains no `demo_mode`, and resolves every local tool or partner origin against `allowed_peers`. |
| `W1.links_json` | `links.json` returns HTTP 200 JSON with a `networks` object. |
| `W1.action_schemas` | If `actions` is declared in the manifest, `actions.module` is non-empty and `actions.agentTools` is an array of strings (skipped when no site actions are declared). |

### W2 Behavior

| ID | Passes when |
|---|---|
| `W2.bridge_reachable` | If `actions.bridge` is declared, the bridge document returns HTTP 200 without `X-Frame-Options` or `frame-ancestors` headers blocking cross-origin framing (skipped when no bridge is declared). |
| `W2.agent_mcp_probe` | If `agent_mcp.available` is true with a public `url`, the MCP endpoint passes `L0` and `L1.tools_list` (skipped when `available` is false or behind OAuth). |

### L3 Reliability over time

L3 is published as numbers and is not part of the verdict in v1.

- Uptime: the share of checks where root liveness (`L0` or `W0`) passed, over 24 hours, 7 days and 30 days.
- Latency: p50 and p95 of `initialize` (or `agent-manifest.json` fetch) and of safe calls, in milliseconds.
- Flakiness: how often consecutive checks disagree.
- Version drift: the target's tools or network graph changed without a version change.

Verdict thresholds for L3 will be set from the distribution measured in the first sweep. They will be published with a methodology version bump before they affect any verdict.

### L4 Security posture

L4 states facts and is never part of the verdict. A server that needs write access is not worse than one that does not.

- Transport: stdio, streamable HTTP, SSE or browser agentic web.
- TLS version and certificate expiry (remote only).
- Auth model: none, bearer header, or OAuth with published discovery metadata.
- What the server declares: capabilities and the count of tools marked read-only, destructive or unmarked, or agentic peer policy and allowed peer count.
- Browser CORS preflight support (`B0`) and whether credentials are requested in the URL query.

### Wire and runtime policy posture (`policyHash`) and drift

Each judgeable full run also computes a canonical 16-character SHA-256 `policyHash` over deterministic wire and boundary signals: browser CORS preflight status, `Mcp-Session-Id` header exposure, HTTP status code (`200` vs `402` quota/payment walls or `401/403`), auth model, `peer_policy.mode` (`closed` vs `open`), sorted `allowed_peers`, action bridge framing headers (`X-Frame-Options` and `CSP frame-ancestors`), `sly_data` declaration, `L2.bad_input` rejection behavior and `toolsHash`. Consecutive full runs are diffed over the 30-day window into timestamped `PolicyChangeEvent` entries so callers can detect silent policy regressions or widened egress without altering deterministic verdicts.

### In-browser vantage checks

Target detail pages and `/verified/submit` include a client-side probe that executes `W0` to `W2` or Streamable HTTP `L0` to `L1` directly inside the visitor's browser tab and compares Browser Tab telemetry side by side against the Datacenter Probe.

## Which calls are safe

The probe calls an MCP tool only when all of these are true:

1. The tool is annotated `readOnlyHint: true` and not `destructiveHint: true`, or it is on the public reviewed allowlist.
2. Its name does not contain a word from the public mutation list (create, delete, update, write, send, post, execute, run, deploy and similar), and its description does not open with one.
3. Every required argument can be built from the tool's own schema: a default, an enum value, a constant or a minimal example. Free-text arguments get a fixed harmless value.

At most five tools are called per run, in alphabetical order. Tools that fail any rule, or fall past the limit, are never called. The allowlist, the mutation list and the argument rules are public and versioned with the methodology.

## Freshness

- Every verdict carries a checked-at time. It is shown next to the verdict and inside the badge.
- Full checks run every 24 hours. Liveness runs every 6 hours.
- A verdict older than 48 hours is labeled stale. Older than 7 days, the verdict is hidden and the last known result is shown as history.
- A verdict belongs to one version. A new version is checked again and the old version keeps its result as history.

## Open Registry and Self-Serve Pull Requests

- Target definitions live in the public Apache-2.0 repository (`ConnectKnot/knot-verified`) as one JSON file per target under `registry/mcp/<slug>.json` or `registry/agents/<slug>.json`.
- Any author or automated agent may submit a target by opening a pull request or using the zero-key live tester on `/verified/submit`.
- Automated CI validates the target schema, public HTTPS SSRF rules and absence of popularity or commercial ranking fields, then runs the deterministic probe and posts the raw check report on the PR.
- Merging adds the target to the continuous sweep. Listing order stays alphabetical by name.

## Records and disputes

- Every check is stored with its timestamp, methodology version, probe version and raw results.
- A new check supersedes the old one. Old checks stay visible as history.
- Nothing is edited by hand. A dispute is settled by re-running the probe.
- To dispute a result, open the target's page and use Request a re-run, or open a `dispute` issue in the public repository.
- A request never edits a result. The probe runs again and publishes whatever it measures, including the same result.
- Raw results of the latest check and of the last 30 days are public, so anyone can compare them to their own run.

## Reproducing a check

- The probe is a standalone program. Its source, its version and the list of probed targets are public.
- It identifies itself in its User-Agent and probes each host at a limited rate.
- It runs from a datacenter address in one region, alongside a live in-browser vantage check on `/verified/submit`. Results can differ from other regions.
- Stdio servers run in a container with no network secrets and no access to the host. Their package versions are pinned in the raw results.

## Same rules for everyone

The same methodology checks every listing, including Knot's own MCP server and Knot Verified's own Open Agentic Website.

## Changes to this methodology

- Versions follow major.minor.patch. The version is stored on every check.
- Changes never rewrite past checks.
- **1.1.0:** Added `B0` browser CORS facts for remote MCP servers, `W0` to `W2` checks for Open Agentic Websites, `AgentFacts` JSON receipts and self-serve pull requests via the open `registry/` repository.
- **1.0.0:** Initial MCP server methodology (`L0` to `L4`).

## Known limits

- Servers behind OAuth are checked only as far as L0.
- The scheduled probe sees one region and one account-less client.
- A target that blocks datacenter addresses can look dead. The control check reduces this and cannot remove it.
