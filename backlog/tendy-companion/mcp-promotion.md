# Promote MCP or tool to Tend

Created: 2026-10-06
Priority: P3 — deferred, not urgent
State: Proposal for Tendy; implementation is not scheduled

Tend could also be an MCP client: it would host a tool once and serve it to
Claude Code, Codex, OpenCode and Pi through each session's existing Tend MCP
connection. Tendy would guide the user through **Promote MCP or tool to Tend**,
using deterministic helpers for repeatable work and conversation for the
choices those helpers cannot make.

The user decides with Tendy which tools to promote and who may use them.
First scope: Tend-launched sessions, MCP servers and portable custom tools.
Programs launched outside Tend and exporting a program's built-in shell or
editor are outside this first scope.

## What sharing means

A promoted source has one configuration and one daemon-owned runtime owner on
its hosting machine. A stdio server has one upstream process shared by the
authorized sessions; a portable tool has one hosted implementation. An HTTP
source has one configured upstream client owner and authentication identity.
This does not promise one physical backend process in a remote service.
Copies of a config file, or an upstream client per agent, do not satisfy the
feature.

The source's machine, working directory, environment, account and filesystem
reach are explicit. Sharing must not silently give it whichever session's
working directory was used last. Equal names across programs do not prove
equivalent configurations: Tendy presents differences before the user chooses
a canonical source. Cross-machine use needs an explicit routing and ownership
decision and must not create a hidden second instance.

## Tendy's interactive flow

1. **Understand the source.** Ask which program, project and MCP server or
   custom tool the user means. Inspect the selected configuration scope;
   listing candidates must not execute their commands.
2. **Check portability.** Helpers report the effective configuration, origin
   and precedence, environment bindings, authentication needs, supported
   transport and tool schemas. A tool tied to an agent's UI or session context
   needs an explicit portable adapter; Tendy explains that limit.
3. **Choose the setup.** The user selects a whole server or named tools, the
   canonical configuration, hosting machine and workspace reach. Tendy helps
   resolve conflicts and preferences that affect behavior. Skills may explain
   use; execution remains a Tend MCP tool call.
4. **Choose access.** The user decides whether to share broadly or restrict
   access to chosen stations or sessions, including future sessions. Every
   promotion records an explicit access choice. Tendy translates it into ordinary
   daemon-enforced capability declarations or grants; conversation and skills
   carry no authority.
5. **Preview and promote.** Produce a redacted plan naming the source, tool
   set, configuration and access changes, authentication work and undo path.
   Apply the selected plan under fresh source and destination revisions.
   Preserve original program configuration for independent use and recovery.
   New sign-in is explicit; copying a client's OAuth store is not an auth
   strategy.
6. **Verify and recover.** Helpers prove discovery, an allowed call, a denied
   call and the shared instance from the selected Tend-launched programs.
   Tendy explains failures and asks for the missing choice or action. It can
   resume a retained attempt or undo it without guessing what committed.

## Deterministic helpers

These are proposed contracts, not SDK names or a fixed CLI wizard. Tendy calls
structured tools or prebuilt scripts and receives structured results. Scripts
perform Tend operations through the same SDK boundary; they do not give an
agent a CLI or direct-wire fallback. Developer diagnostics can use the same
helpers without making a static CLI the product flow.

| Helper | Responsibility |
| --- | --- |
| Inspect source | Parse real program formats and precedence; retain source identity and digest; redact secret values. |
| Check compatibility | Validate transport and schemas; identify nonportable dependencies, missing bindings and sign-in work. |
| Prepare promotion | Produce a bounded, versioned plan and deterministic diff from the user's choices; infer no access expansion. |
| Apply promotion | Check revisions, retain attempt identity and publish through one owner; return a receipt or recoverable pending outcome. |
| Verify promotion | Prove catalogue/call parity, authorization and shared runtime identity; report each program's actual result. |
| Undo promotion | Restore only the attempt's changes; refuse conflicting later edits and retain recovery information. |

Each helper returns specific unsupported cases. The LLM should not recreate
parsers, invent config keys or shell commands for ordinary steps, or guess
successful publication. When a helper is insufficient, Tendy diagnoses the
situation with the user; adapter or script changes remain reviewable code.

## Generic runtime and authority

The client owner belongs in the daemon and takes its lifetime from the one
runtime. It owns processes or connections, bounded cancellation, reconnection
and shutdown. Tend retains connection setup; it must not start an upstream
server or a fresh Node/Bun bridge for each SDK call. Tendy's conversation and
migration choices belong in an authored station or skill; core must not acquire
Tendy-specific routes.

Promoted definitions join the daemon-derived session catalogue through a
generic SDK boundary. Names, schemas, admission and calls remain one contract
across the four programs. The daemon checks current identity and authority at
discovery and invocation, including move, revocation, reload and credential
rotation. A guessed or formerly visible tool name confers no access. New
management or invocation powers require an explicit amendment to
[the catalogued SDK contract](../../packages/tend/README.md), not an uncatalogued
agent route. Public authoring stays plain async/await.

Credentials stay with the host-side owner, outside skills, results and previews.
Upstream processes must not inherit Tend session tokens or unrelated daemon
secrets. A new client identity or issuer may require new sign-in; unsupported
auth leaves the original source usable.

Tend-launched programs must stop opening their own copy of promoted sources.
Use launch-local overrides preserving unpromoted servers and other settings,
and verify each adapter before claiming shared instances. Global provider homes
must not be rewritten incidentally. Existing conversations need a proven
catalogue-refresh path; do not interrupt an active turn to conceal a client's
refresh limitation.

Preserve arguments and MCP results, including structured content, media, errors
and schema constraints. Descriptions, effect annotations and server instructions
do not determine authority. Concurrent calls and server requests for additional
input retain the originating session; roots, sampling or elicitation cannot
select an arbitrary connected agent. An uncertain external write must not be
replayed automatically on reconnect.

## Delivery sequence when resumed

1. Agree the generic SDK/client boundary and portable tool contract. Probe
   supported protocol eras, auth and native launch overrides in each program.
   Resolve dependency choices before adding packages.
2. Build inspection, normalization and promotion-plan helpers with
   credential-free fixtures for all four programs. Preserve disabled entries,
   project trust, overrides and secret references.
3. Build the scoped client owner, capability-filtered catalogue and call path.
   Prove one runtime instance under concurrent callers and failure recovery.
4. Build receipt-based apply, verification and undo. Prove stale plans,
   interrupted publication and later edits preserve a working setup. Test
   native overlays and catalogue refresh with real programs.
5. Add Tendy's editable skill and conversation using those helpers. Cover
   conflicting sources, selected access, nonportable tools, missing auth and
   insufficient helpers with visible, recoverable outcomes.

## Acceptance evidence

- All four Tend-launched programs discover and call the selected tool through
  Tend. A stateful fixture proves the same upstream runtime instance and no
  duplicate native instance.
- Selecting one tool exposes none of the rest. Inputs, results, name collisions
  and malformed catalogues are tested without weakening schema constraints.
- Allowed, denied, revoked, moved and rotated sessions behave correctly under
  stale catalogues and concurrent authority changes.
- Shutdown, upstream failure, reconnect, cancellation and removal join real
  resources without duplicating a server or replaying uncertain external writes.
- Secrets and unrelated session credentials never appear in helper results,
  skills, logs or upstream environments.
- Apply/retry/undo survive restart and preserve unrelated settings and later
  edits. Independent program launches retain their original setup.
- Tendy records the user's source, scope and access choices, relies on helper
  receipts, and recovers when a helper cannot finish the flow.

## Decisions for implementation

Exact SDK API, persistent config location, credential-store integration and the
first transport/auth matrix remain open. The portable tool contract must define
workspace context, cancellation and teardown without a provider session object.
Resource/prompt forwarding and cross-machine routing need separate scope
decisions. These are questions for resuming the deferred feature.

Protocol work must distinguish the modern stateless model from legacy
handshake/session behavior. [MCP 2026-07-28 changes](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx)
and the [SDK protocol-version guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/protocol-versions.md)
are starting references; refresh supported versions when implementing.
The [Tend MCP server ticket](../alpha-launch/issues/05-tend-mcp-server.md)
provides the server-side foundation, not proof of an upstream client.

## Comments

2026-10-06 — Brian selected Tend-launched sessions, MCP servers and portable
custom tools first. He deferred the promotion flow to Tendy because it is not
urgent, requested prebuilt code/scripts to reduce LLM randomness, and kept
access as the user's choice with Tendy. This filing adds no runtime behavior or
changes to the companion POC.
