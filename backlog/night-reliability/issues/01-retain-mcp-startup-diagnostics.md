# NIGHT-01 — Retain the phase and cause of a provider-launched MCP disconnect

ID: NIGHT-01
Status: ready-for-agent
Project: [NIGHT-DIAG — Startup and provider diagnostics](../projects/startup-provider-diagnostics/spec.md)
Type: bug
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Related: [AL-05](../../alpha-launch/issues/05-tend-mcp-server.md)

## Problem

Original Night workers reported Tend MCP Connection closed at discovery while several could use the Tend CLI. The provider diagnostic retained no Tend child stderr, exit status or initialize/list phase. A later exact, correctly sequenced probe against an existing Night credential succeeded: protocol 2025-11-25, 60 tools, exit 0. Matched Claude processes had the session environment and resolved the packaged wrapper. This disproves a general missing-environment or missing-command explanation; the original transient cause remains unknown.

## Outcome and ownership

Retain bounded, redacted startup/transport diagnostics that distinguish provider launch, credential presence, command resolution, initial daemon catalogue read, initialize, list and disconnect. Own generic program/MCP adapter and daemon diagnostics, not Night logic. AL-05 continues to own the general MCP delivery gate.

## Acceptance criteria

- [ ] Real packaged Mac/Linux provider-child proofs exercise the registered command, initialize, initialized notification, list and one harmless scoped read.
- [ ] Early child exit, wrong socket, missing/expired credential, malformed protocol and post-readiness disconnect produce distinguishable phase/exit diagnostics linked to the exact session and package generation.
- [ ] Retain only bounded diagnostic metadata/stderr with redaction; no credential bytes, raw environment or protocol payloads appear in user logs.
- [ ] A client-side failure is not labelled a remote machine outage without separate machine evidence.
- [ ] The known-working inherited Claude environment is preserved; changing env forwarding requires a demonstrated provider contract, not the initial discarded hypothesis.

## Evidence and limits

[Current exact-command probe and historical symptom](../evidence/2026-10-07/mcp-failures.md), [sanitized probe](../evidence/2026-10-07/mcp-night-probe.json). Historical child stderr/exit is unavailable. This ticket improves diagnosis and proves packaged launch; it does not assert a recovered historical root cause.

## Comments

2026-10-07 — Filed from the first Night review; no live repair or new provider session was performed.
