# NIGHT-02 — Diagnose the provider connection refused by three Claude children

ID: NIGHT-02
Status: ready-for-agent
Project: [NIGHT-DIAG — Startup and provider diagnostics](../projects/startup-provider-diagnostics/spec.md)
Type: research
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)

## Problem

Three background Claude children have provider API events with ECONNREFUSED, isNetworkDown true, no HTTP status, and retry 1/10 after roughly 0.6 seconds. Their retained records contain no destination host/port or effective proxy environment. These are provider-client network failures, separate from Tend MCP's closed stdio connection. There is no evidence of an unsupported model, HTTP auth rejection, or Tend-managed provider relay.

## Outcome and ownership

A bounded investigation identifies the failed connection path or names the missing evidence and adds a safe way to retain it. Own generic conversation/program diagnostics and provider launch configuration; leave authored workflow decisions in Workers.

## Acceptance criteria

- [ ] Correlate the exact three session/provider event timelines with effective launch configuration and network/proxy ownership without disclosing credentials.
- [ ] Retain approved non-secret endpoint identity, connection error class, attempt, delay, effective proxy variable names and terminal retry outcome; never persist auth headers, raw URLs with secrets or raw environment.
- [ ] A fixture for refused connection, retry followed by success, and exhausted retry distinguishes startup, provider retry and terminal failure.
- [ ] Prove any proposed root-cause fix against its actual connection path; do not change model, auth or network policy just because ECONNREFUSED occurred.
- [ ] Record unresolved archive timing: last activity follows the first retry deadline, but exact parent archive timestamps were not retained.

## Evidence

[Per-child facts and retry timeline](../evidence/2026-10-07/worker-launches.md). Affected sessions: sess-73b6e67e-3a63, sess-f5481746-0c15 and sess-4c05fe84-d215. The destination remains unknown.

## Comments

2026-10-07 — Research is ready; an implementation change awaits a demonstrated cause.
