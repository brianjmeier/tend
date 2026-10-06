# Rebuild plan retirement

Brian retired `docs/rebuild-plan.md` on 2026-10-02: Tend is maintained software,
and the historical rebuild is no longer a contributor prerequisite. This note
preserves outstanding acceptance details; it is not a replacement contract.

## Outstanding work retained in existing tickets

| Requirement | Owner | Acceptance details retained |
| --- | --- | --- |
| Runtime cleanup and resource verification | [EFF-04](../effect-runtime/issues/04-session-and-stream-lifetimes.md), [EFF-05](../effect-runtime/issues/05-complete-runtime-decision.md) | Source-matched behavior/resource evidence, the Mac matched comparison, native/device acceptance and real SSH devbox gates remain required. Scoped Linux receipts and individual owner passes do not close the full result. |
| Full test pipeline timing | [REL-02](../releases/issues/02-fast-alpha-gate.md) | Measure the combined ordinary shards and full gate on the same head, without a competing full suite: under five minutes, with a seven-minute ceiling. Keep unclaimed/missing/empty suites fail-closed and preserve plain `bun test`. |
| Real agent protocol and SDK proof | [AG-01](../cli-first-citizen/issues/01-first-non-pi-agent.md) | Record real Codex app-server output; protocol-derived fixtures are not a recording. Prove permitted tool invocation, out-of-scope refusal and authenticated authorship per advertised program. |
| Remote station source publication | [CB-02](../context-builder/issues/02-worker-created-contexts.md) | Prove actual Linux SSH packaging, worker move/spawn continuation and phone/iPad/desktop authoring flows. The isolated two-process replacement/restart proof does not establish those outcomes. |
| Complete tracing and inspection | [TEL-01](../telemetry/issues/01-contract-and-traced-interaction.md), [TEL-02](../telemetry/issues/02-resource-and-lifecycle-signals.md), [TEL-03](../telemetry/issues/03-configurable-capture-and-inspection.md) | Trace a complete rename, provide local inspection, prove unavailable-sink behavior and the device matrix, and measure independent timing/instrumentation overhead. |

No duplicate tickets were opened, and none of these requirements is marked done
by this retirement. Arrival veto semantics were an undecided future possibility,
not an approved requirement to implement.

## Current references

The [contributor contract](../../AGENTS.md), [architecture](../../docs/architecture.md),
[public SDK](../../packages/tend/README.md), [runtime ownership](../../docs/daemon-runtime-ownership.md),
[design system](../../docs/design-system.md) and relevant [ADRs](../../docs/adr/)
already cover the enduring rules: one scoped SDK, framework-called station
closures, a durable state writer, owned lifetimes, opaque draws, plain authored
async/await and copy-owned components/adapters. Read the relevant source and
documentation for the task.

The old plan's claim that the diagnostic carrier was unimplemented was stale.
The [diagnostic-context ADR](../../docs/adr/2026-09-07-explicit-diagnostic-context.md#implementation-ownership-and-required-proof)
and `packages/protocol/src/diagnostic-context.ts` record the implemented carrier;
the broader tracing work remains above.

Completed rebuild steps, obsolete cutover/install instructions, and narrative
amendments were discarded. Current documentation and future ticket acceptance
must not require reading or amending the retired plan.

## Historical reference

The retirement was integrated against main on 2026-10-06. Active agent
instructions and current work references were redirected alongside the original
retirement changes; dated evidence remains historical.

The [pre-retirement file](https://github.com/brianjmeier/tend/blob/b82a8fa3daaee698903a51696096b0df7333ead5/docs/rebuild-plan.md)
includes the amendments added after the original retirement branch and remains
in Git for dated evidence and citations. Locally:

```sh
git show b82a8fa3daaee698903a51696096b0df7333ead5:docs/rebuild-plan.md
```
