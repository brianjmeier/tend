# AL-05 — Serve Tend's one tool catalogue as modern MCP

ID: AL-05
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: AG-01 real-harness proof and a launch-local MCP version probe for each advertised program
Spec: [Alpha launch](../spec.md)

## Problem

Pi has a built-in Tend tool; Claude Code, Codex and OpenCode use a credentialed
`tend` CLI plus injected prose. Tend registers no MCP server. That makes tool
discovery and typed use less smooth across harnesses even though the daemon
already has one descriptor catalogue.

## Outcome and acceptance

- [ ] Expose the existing catalogue through a per-session local MCP stdio
  server. Support stable protocol revision `2026-07-28` (`server/discover`,
  per-request `_meta`, `tools/list`, `tools/call`) and negotiate an older
  revision where a shipped harness requires it. No separate list of Tend
  verbs or workflow-specific MCP implementation. Modern results carry the
  required `resultType`; cacheable `tools/list` results declare truthful
  `ttlMs` and `cacheScope` for their authorization scope.
- [ ] A tool list is scoped to the actual session credential on every
  request; a move/reload changes visibility correctly. Missing, invalid,
  expired or rotated credentials refuse startup/list/call, including after
  revive. The MCP bridge must never take the CLI's missing-token fallback to
  user authority. Calls use the same
  daemon action/verb implementation, input schema, author stamp, limits and
  refusal text as the UI and CLI. A guessed session ID or copied tool name
  grants nothing. Credentials stay local and never enter tool results/logs.
- [ ] Publish a modern `subscriptions/listen` tool-list change when the
  authorization scope changes, and prove clients refetch rather than serve a
  stale cached list. Test context move, reload, credential rotation and both
  negotiated protocol eras. Lists are authorization-scoped per request, not
  kept as connection-global mutable state.
- [ ] Run real-binary discovery, a permitted call, an out-of-scope refusal,
  and a catalogue change with Pi, Claude Code, Codex and OpenCode. Before
  picking the server entry point, record each harness's launch-local MCP
  registration and negotiated-version probe. Preserve
  each provider's own permissions and configuration; do not edit provider
  homes. A harness that lacks modern MCP gets a clear negotiated fallback.
- [ ] Keep the `tend` CLI as a supported direct path and verify exact parity.
  Do not add a package without Brian's separate dependency approval.

The [official 2026-07-28 changelog](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx)
defines the stateless request model; the [TypeScript SDK version guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/protocol-versions.md)
documents modern/legacy negotiation. MCP resources, prompts and a remotely
exposed HTTP server can follow alpha.

## Comments

2026-09-27 — A [launch-local MCP probe](../evidence/2026-09-27-al05-mcp-probe.md)
records the installed Pi, Claude Code, Codex and OpenCode registration
surfaces without reading credentials. Claude Code, Codex and OpenCode expose
local stdio registration; Pi's installed package says MCP is extension based.
No real client revision negotiation or Tend server call was run. The memo
maps the daemon's dynamic authorized catalogue to a fail-closed stdio bridge
and keeps A-06's remote endpoint scope unapproved. This ticket stays open.

2026-10-02 — Built on `feat/al05-tend-mcp-server` (Brian approved the build
and the SDK dependency today). `tend mcp` serves the session's catalogue on
stdio from the same core as the `tend` CLI (`apps/cli/src/tend-api.ts`: who
speaks, the catalogue, one call, a refusal's words), with
`@modelcontextprotocol/server@2.2.0` — the SDK's v2 package; the v1
`@modelcontextprotocol/sdk` stops at revision 2025-11-25. It refuses to start
without a session credential, lists afresh under the credential on every
request (`ttlMs: 0`, `cacheScope: "private"`), and announces a list change
when a move, reload or rotation changes the scope. Each program registers it
launch-locally: Claude Code `--mcp-config`, Codex `-c mcp_servers.tend.*`,
OpenCode ACP `mcpServers`, Pi 1.0 `registerMcpServer` (codemode exposure,
beside the kept `tend` tool). [Real-binary proof](../evidence/2026-10-02-al05-mcp-proof.md):
Claude Code negotiated 2026-07-28 and proved discovery, a call, a refusal and
a refetch after a move; Codex (2025-06-18) proved discovery, call and refusal
but does not refetch on a list change (stale calls are refused); Pi 1.0
proved discovery, call, refusal and the refetch without a model; OpenCode
connected and listed but has no usable model on this Mac. A Tend-launched
Codex conversation does not start on Codex 0.157.1 (`thread/read
includeTurns` → "list_turns is not supported yet"), independent of this
ticket. Stays open until the PRs land and OpenCode and a Pi model run are
proven.

### 2026-10-07 — First Night packaged MCP evidence

The [Night MCP investigation](../../night-reliability/evidence/2026-10-07/mcp-failures.md)
records provider-side Tend Connection closed diagnostics on alpha.76 Linux,
despite some successful CLI fallbacks. Current matched Claude processes have
the required session environment and resolve the packaged wrapper. A correctly
sequenced read-only initialize/list probe against an existing Night credential
returned 60 tools and exit 0; the missing-environment hypothesis is unsupported
as a general cause. Original child stderr, exit code and phase were not retained.

[NIGHT-01](../../night-reliability/issues/01-retain-mcp-startup-diagnostics.md)
owns the bounded diagnostic follow-up. Keep this ticket as owner of general
MCP delivery and per-provider packaged launch gates; do not close it on the
current existing-session probe alone. Provider ECONNREFUSED events are separate
evidence under NIGHT-02 until an endpoint-level connection is demonstrated.
