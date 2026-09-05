# Prepared replacement hosting proof

Scope: internal local hosting only. Public `contexts.load` replacement remains refused. This slice changes `context-hosting.ts` and `context-source-generation.test.ts`; it does not add journal phases, change the filesystem exchange implementation, or introduce a public API.

## Admission and acceptance

`installPreparedReplacement` requires an existing active context, its exact recorded canonical source, the prepared source record and directory, a retained generation, and an owned publication reservation. It checks the configured parent identity, canonical tree identity and bytes, prepared tree identity and bytes, ordinary fingerprints, build, local transport, view outcome, expected active ID, and competing claims. It refreshes other declarations through existing hosting admission. It rechecks both canonical and prepared evidence immediately before exchange.

The existing `DirectoryState`, `ReloadTarget`, and `publishWorld` carry the new pair. Activation preparation finishes before the state writer is entered. Inside the writer's synchronous revise callback, the adapter registry prepares against the exact next document, including session writes that arrived during preparation. Only then does a synchronous source callback exchange trees. The prepared registry and activation pointers switch together in the existing synchronous accepted handoff. The callback cannot await a journal write or enqueue another host operation.

The original controller remains live until acceptance. A view-only replacement retains its existing evaluated controller and lifetime. An ID change keeps sessions and their recorded machine/terminal facts on the old unavailable context, while the new ID receives its own region. Identical source and an already-active identical whole fingerprint produce a retained no-op receipt without exchange.

The retained receipt uses the existing state-document invocation answer and retention list under a private request key, with binding evidence. Replaying that same binding returns the original receipt; rebinding refuses. This witness records acceptance, not successful pin persistence or crash recovery completion.

## Failure boundaries

Before exchange, validation or registry preparation failure leaves the old code/view pair and both source trees intact. After exchange, a rejected writer operation never triggers source rollback. Hosting restores its privately staged readiness only when the old activation still stands, keeps the publication reservation, and leaves source reconciliation to its owner. A failed pin write after the accepted handoff leaves the new runtime and retained witness in place.

The uncertainty test intentionally uses a writer double that saves the document but omits the handoff and rejects. It proves hosting does not infer disk nonacceptance from a missing callback. It does not simulate a native directory-fsync failure or implement recovery. A future journal must inspect its durable evidence, reconcile the retained witness and active pin, and explicitly release its reservation. A returned retained witness alone does not repair an interrupted runtime handoff or pin.

The source exchange is synchronous so the registry can prepare against the exact serialized document before exchange. A future journal must persist exchange intent before entering this operation and acknowledge afterward. As with the existing filesystem adapter, inspections are not inode compare-and-swap against arbitrary concurrent same-UID filesystem changes.

## Configured path correction

The adjacent create correction resolves a configured contexts-root alias for the destination path. Each synchronous parent probe re-resolves the configured pathname and compares its identity with the captured parent; another check runs inside writer revise. Thus an alias retarget cannot mix parent evidence from one tree with byte-identical source reached through another. Replacement performs the same configured-parent identity validation. Ordinary hosting's existing state directory remains its reload target.

## Verification

New behavior tests cover real exchange and callable old code/view before acceptance; exact receipt replay and binding refusal; identical no-op; invalid view, cadence, ID, canonical bytes, parent and staged bytes; duplicate declarations; concurrent session state during adapter refusal; self-replacement; view-only closure retention; ID change with historical sessions; post-exchange pre-persist and acceptance-without-handoff failures; final canonical/staged inode rechecks; accepted pin-write failure; and queued-writer configured-parent replacement.

Verification results are recorded after the final runs below.

- Generation plus hosting suites: 156 passing tests, 828 assertions, zero failures (before the final boundary-test additions).
- All 19 replacement/create boundary scenarios then passed together: 88 assertions, zero failures.
- After making witness binding independent of record property order and adding queued poll/reload/reservation-release coverage, the three relevant receipt/no-op/queue tests passed: 19 assertions.
- Final `bun run check-types:core` and targeted `git diff --check` passed.

Frozen for cleanup and independent review before any journal extension. No product/glossary change: the internal method implements the already-agreed local replacement acceptance seam; public replacement remains refused. Recovery ownership, crash reconciliation, and external enablement remain the next bounded work.

## Post-cleanup coordinator verification

The single Claude cleanup hoisted byte-comparison helpers and consolidated repeated
prepared-source checks without changing acceptance ordering. Independent Astra
Medium review found no actionable findings in the two implementation/test files
and this report. The coordinator then ran both complete hosting/generation
suites: 161 passed, zero failures, 833 assertions, 203.10 seconds. Log:
`/private/tmp/tend-replacement-host-post-cleanup-tests.log`. Diff checks pass.
The concurrent packaging helper was incomplete when core types ran (missing new
module); rerun after its freeze is required before the next journal slice.

The final coordinator core type rerun passed after the packaging helper froze:
`/private/tmp/tend-replacement-host-final-types.log`. Replacement hosting is now
verified for the next internal journal integration; public replacement remains
refused until recovery is implemented and verified.
