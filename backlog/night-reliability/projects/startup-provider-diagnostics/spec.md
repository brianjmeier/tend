# NIGHT-DIAG — Startup and provider diagnostics

ID: NIGHT-DIAG
Status: ready-for-agent
Primary tickets: NIGHT-01, NIGHT-02, NIGHT-03
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

The original MCP disconnect has no retained child stderr or exit cause. The
later [exact-command probe](../../evidence/2026-10-07/mcp-night-probe.json)
initialized and listed sixty tools successfully; the
[MCP investigation](../../evidence/2026-10-07/mcp-failures.md) rules out a
blanket missing-environment explanation. Three Claude children separately
reported ECONNREFUSED with an unknown destination. The
[launch evidence](../../evidence/2026-10-07/worker-launches.md) also shows a Pi
child doing work and reporting after an early rest notice.

## Outcome

Retain bounded, redacted evidence that tells provider launch, MCP readiness,
provider retries, admitted initial input, active work and a real terminal/rest
outcome apart. Existing Workers supervision issues one notice per actual rest
cycle from generic lifecycle facts.

## In scope

- [NIGHT-01](../../issues/01-retain-mcp-startup-diagnostics.md): launch,
  credential presence, command resolution, catalogue read, initialize, list,
  disconnect, exit and package/session identity.
- [NIGHT-02](../../issues/02-diagnose-provider-connection-refusals.md):
  connection class, approved non-secret endpoint identity, attempt/delay,
  proxy-variable names and retry outcome; demonstrated-cause fixes only.
- [NIGHT-03](../../issues/03-distinguish-startup-from-terminal-rest.md):
  first-input admission and actual rest-cycle/report timestamps, joined
  lifecycle observations, restart and supervisor notification.

## Out of scope

Night scheduling or interpretation in core; a missing-env hypothesis applied
without evidence; changing model, auth or network policy to conceal an
unidentified refusal; raw credential/environment retention. AL-05 owns general
MCP delivery, AL-06 remote connectivity, WC-12 completed-report mailbox identity
and CS-14 remote spawn admission.

## Responsible modules

- [Program MCP registration](../../../../packages/tend/src/mcp-registration.ts)
  and [Claude program](../../../../packages/tend/src/programs/claude-code.ts).
- [Child custody](../../../../apps/daemon/src/conversations/child.ts),
  [transport client](../../../../apps/daemon/src/conversations/transport-client.ts)
  and [conversation host](../../../../apps/daemon/src/conversations/conversation-host.ts).
- Authored [worker projection](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/worker-projection.ts)
  and [supervisor mail](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/supervisor-mail.ts).
  NIGHT-03 is a generic lifecycle/supervision gap, not a core Night feature.

## Dependencies

There is no NIGHT ticket prerequisite. Coordinate the NIGHT-01 packaged-child
proof with [AL-05](../../../alpha-launch/issues/05-tend-mcp-server.md); this
charter does not reopen that entire project. NIGHT-03 consumes the generic
initial-input/terminal evidence defined in its own M2.

## Ordered milestones

1. **M1 — Bounded diagnostic contract (NIGHT-01/02).** Define exact phases,
   correlation IDs, retained size/age bounds and redaction. Preserve unknown
   historical cause, endpoint and archive timing explicitly.
2. **M2 — Generic first-turn and rest-cycle facts (NIGHT-03).** Script
   startup/configuration revisions, delayed first turn and provider wait.
   Prove those are not a completed work cycle.
3. **M3 — Fault and recovery proofs (NIGHT-01/02/03).** Cover early exit, wrong
   socket, expired credential, malformed protocol, post-readiness disconnect,
   retry-then-success and exhausted retry; correlate the observed outcome.
4. **M4 — Source-matched packaged receipt (NIGHT-01).** Retain Mac/Linux
   provider-child initialize/initialized/list/harmless-read results, with
   exact generation and cleanup evidence.

## Concrete done gate

All three canonical acceptance lists pass. Redacted diagnostics distinguish
each scripted phase, preserve secrets by construction and identify the exact
session/generation. A startup-idle Pi-shaped case later returns its report
exactly once without a premature terminal notice. Packaged Mac/Linux evidence
uses the real registered command and a harmless scoped read; missing platform
proof remains an open gate.

## Small first slice

Implement one redacted early-exit/initialize/list diagnostic receipt at the
existing program transport boundary, with a fault fixture and bounded cleanup.
It requires no live Night worker or model change.

## Open decisions

Select diagnostic retention limits and the safe endpoint-identity format.
Recover the provider destination if evidence permits; otherwise retain the
unknown rather than manufacture a cause. Exact historical parent archive
timestamps remain unavailable.

## Design and evidence references

[Worker/PR walkthrough](../../ui-walkthrough.md),
[launch audit](../../evidence/2026-10-07/worker-launches.md),
[Night design scenarios](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
The canvas is an optional representation of facts, not a prerequisite or
evidence that diagnostics have been implemented.
