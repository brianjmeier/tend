# Internal replacement journal proof

Public `contexts.load` replacement remains refused. This work adds internal journal operations only; source exchange, capture, and the durable state writer keep their existing owners.

## Phase 1: durable intent and conservative classification

Replacement staging records the captured new source through the existing admission and stage phases. The journal then reserves the destination and records `replacement-intent`, including the exact original and staged tree evidence, expected old digest from admission, and the prepared generation's build/fingerprints. That record reaches its directory barrier before hosting is called.

The synchronous hosting callback performs the existing native exchange. Its intent transfers both possible tree locations to durable journal custody; neither close nor a rejected host call removes them. The journal verifies the resulting pair and records `replacement-exchanged` separately from `replacement-completed`. Completion follows a successful hosting return and durable receipt acknowledgment, then releases the hosting reservation. Historical completed receipts replay without repeating activation.

The original source bytes are not duplicated in a journal record. Recovery must find the exact recorded old tree at its original or displaced location and verify its captured digest. Missing or competing trees cannot be reconstructed or adopted from a same-name occupant. The retained old tree remains in the private stage; deletion/retention policy is outside this slice.

A same-process rejected host call remains fenced through journal reconciliation. A successful host return retained in memory can finish an interrupted acknowledgment without repeating activation, provided the recorded accepted canonical tree still occupies the canonical location. Reversing even the exact original/new pair externally cannot turn that in-memory cached receipt into completion. Merely observing exchanged trees does not establish runtime or pin acceptance.

Phase 1 verification used explicit Bun 1.3.5: the replacement intent tests first failed because the journal had no replacement operation; after implementation, all 40 journal tests passed (178 assertions). Core types passed. This phase deliberately leaves exchanged-tree restart recovery pending until the internal hosting recovery seam is verified below.

## Phase 2: verified recovery through the existing host

The journal passes a reconciled unchanged/exchanged layout to the internal prepared replacement seam. Hosting rechecks both exact trees, ordinary fingerprints, the owner reservation, and old/new identity claims. Recovery without a retained acceptance witness also requires the prior activated pin to declare the expected old local identity. A retained witness must match the original binding, fingerprint, and valid revision; it does not bypass filesystem checks or stand in for runtime handoff.

For an exchanged pair, hosting activates from the recorded new canonical tree without exchanging again. Cold recovery restores the runtime and pin before reporting success. Recovery of an accepted document without handoff publishes the prepared activation through the existing state writer and retains the original receipt revision. A pin persistence failure stays pending until recovery repairs the pin. An accepted no-op can recover without exchanging its identical source trees.

Replacement reservations retain both old and new context IDs. During cold reconciliation they preserve opaque draw/default state even for zero-session contexts, exposing unavailable status until handoff. While the reserved publication itself commits, normal ID-change behavior applies: empty old regions disappear immediately, while historical sessions stay under the old unavailable identity with their machine and terminal facts intact. No sessions migrate to the new declaration.

## Evidence and remaining limits

Behavior tests cover durable intent before hosting, failures before/after journal acknowledgment, uncertainty after source exchange but before acceptance, restart before and after acceptance, missing runtime handoff, pin repair, exact displaced inode refusal despite identical bytes, wrong old identity, no-op replay, cold draw/default preservation, and ID-changing historical sessions. Added checks first reproduced missing replacement support, unavailable recovery, cold state loss, unnecessary no-op exchange, and delayed empty-region removal before their fixes.

The acceptance-without-handoff case injects a state-writer boundary failure. These tests demonstrate protocol recovery under those injected boundaries; they do not claim a physical power-loss test. The native exchange foundation was verified separately. The exact displaced old tree remains required and retained; cleanup policy, missing-tree repair, cross-build migration, and public replacement admission are outside this slice. Same-process rejected hosting remains conservative until restart, including pre-exchange failures.

The hosting extension does not add a state-writer API or a second source of truth. No public SDK, service, source-filesystem, state-writer, or installed application configuration changes are included. Public `contexts.load` replacement remains refused (the targeted refusal test passes: one test, three assertions).

Verification used `/opt/homebrew/Cellar/bun/1.3.5/bin/bun`. The final adjacent run passed all 214 tests across `context-source-journal.test.ts`, `context-source-generation.test.ts`, and `context-hosting.test.ts` (1,087 assertions). That run began before the final cached-receipt canonical-identity guard and its two reversal cases were added. Final targeted cache/acknowledgment/no-op verification passed five tests (22 assertions) on that delta, and core type checking passed afterward. The earlier focused recovery run passed 13 tests (69 assertions). Public replacement refusal passed one test (three assertions).

The first adjacent run exposed one assertion expecting the witness guard where the new reservation binding correctly refuses first. That assertion now expects the reservation refusal. The final pair-reversal regression first failed by returning a completed cached receipt, then passed after requiring the accepted canonical identity and acknowledged layout before completion. No whole-suite run, build, public replacement enablement, or physical crash test was performed.

## Review correction: preserve concurrent failure evidence

Independent review and the single read-only cleanup identified lost primary errors when replacement also failed to release source custody, inspect the pair, or acknowledge exchange. The journal now retains the primary rejection as the aggregate's cause and first error, including a literal `undefined` rejection, alongside the secondary failures. It also collects destination-parent close failures instead of letting them erase earlier release errors. No failure clears the uncertain-host fence or deletes either source tree.

Six new double-failure cases first failed, then passed with 52 assertions. They cross Error/undefined primary rejection with custody-release, post-host inspection, and exchange-acknowledgment failure, and verify both causes plus fenced retry and surviving trees after shutdown. Only the one-line reuse of the already-computed `recovering` predicate was taken from the cleanup's optional simplifications; no structural refactoring was needed.

The cleanup also prompted a precise recovery qualification. After restart, an intent that never acknowledged exchange can hold a retained acceptance witness while the exact original/new pair has been externally reversed. Recovery may re-exchange that fully verified pair, restore runtime and pin, and retain the original receipt revision. This is recovery through the original durable intent, not completion from the in-memory cache. An already-acknowledged exchange whose pair is reversed remains a conflict. The cross-restart behavior is covered separately from the in-process refusal tests.

Post-correction verification with explicit Bun 1.3.5: 26 affected replacement/acknowledgment tests passed (155 assertions); after the one-line cleanup and cross-restart case, nine final double-failure/reversal tests passed (68 assertions), followed by passing core type checking. Logs: `/private/tmp/tend-replacement-journal-p2-affected.log`, `/private/tmp/tend-replacement-journal-p2-final-focused.log`, and `/private/tmp/tend-replacement-journal-p2-types.log`. The red proof is retained in `/private/tmp/tend-replacement-journal-p2-red.log`.

## Assembled candidate verification

The 15-path candidate combines the exchange, hosting and journal foundations. Independent Astra Medium review verified every source hash and found no remaining correctness issue. Full-suite integration exposed two test-harness defects: the Pi signal fixture now publishes its complete PID atomically; four copied-context DOM bootstraps preserve an existing renderer window instead of replacing it after renderer setup was cached. Both preserve the original behavioral assertions. The PID fixture passed ten repetitions, and the combined DOM regression scope passed 152 tests (582 assertions).

Final plain Bun 1.3.5 suite: **3,285 pass, 66 opt-in skips, zero failures**, 16,024 assertions across 261 files (566.96 seconds). Log: `/private/tmp/tend-replacement-recovery-verified-full-tests.log`. All three TypeScript projects, 310 dependency boundaries, and desktop/mobile/sidecar builds passed; the sidecar was rebuilt after the journal correction. This slice does not claim the skipped opt-in scenarios, public replacement enablement, or physical power-loss acceptance.
