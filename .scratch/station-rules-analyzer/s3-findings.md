# S3 findings: PR station

2026-10-10. S3 only; station and library sources are unchanged.

## Run and comparison

- Command: `env -u CLAUDECODE /opt/homebrew/bin/bun run station-rules reads examples/stations/brian/stations/prs`.
- CLI: **75 rule instances, 998.5 ms**, including source loading and analysis; exit **1** because five instances have problems.
- Every rule in all seven lanes (`fix`, `review`, `self-review`, `nudge`, `rerequest`, `held-reply`, `cleanup`) covers its Proxy reads. No lane rule has an unresolved site.
- Fidelity sampling: mine stride 37 (21,110 states), theirs stride 7 (8,332 states). Fix and self-review use mine; review uses theirs; the remaining lanes use both.
- Coverage uses exact paths or static ancestor paths; extra static paths are allowed. Array reads stop at the array.
- The static inventory includes rule constructors in `view.ts`. For the extra-path inventory below, exported rules outside lanes and `isNotHandled("fix")` were also traced on the sampled PRs. `SITUATIONS` checks were traced on the same samples, constructing their facts with the author/reviewer mode and `standingOf` evaluations as `rowOf` does. These supplemental view traces are findings, not an extension of the lane soundness assertion.
- Each unresolved `rule.name` view instance was compared to its runtime check: `isNotWaitingOnSubWorker` at view line 249, and `isMine` at view lines 283 and 284.
- Static `input` reads are included; the existing Proxy instruments only the subject, so it cannot trace the separate input argument.

## Rules with problems

### `rule.name`

Definition: `examples/stations/brian/stations/prs/view.ts:245`. Entry call: `examples/stations/brian/stations/prs/view.ts:249`.

- examples/stations/brian/stations/prs/view.ts:248: rule name must be a string literal.
- examples/stations/brian/stations/prs/view.ts:245: cannot see what holds reads.
- `ruled(rule)` forwards properties from a rule object; the analyzer cannot bind its computed name or function-valued `rule.holds` through that object.

### `gaveUpOnMineRefused`

Definition: `examples/stations/brian/stations/prs/view.ts:245`. Entry call: `examples/stations/brian/stations/prs/view.ts:273`.

- examples/stations/brian/lib/rules-engine/rules.ts:12: cannot see what holds reads.
- `refusalsOf` evaluates a runtime lane-rule array; the analyzer cannot resolve the destructured `holds` callback in `evaluateSnapshot`.

### `gaveUpOnTheirsRefused`

Definition: `examples/stations/brian/stations/prs/view.ts:245`. Entry call: `examples/stations/brian/stations/prs/view.ts:275`.

- examples/stations/brian/lib/rules-engine/rules.ts:12: cannot see what holds reads.
- `refusalsOf` evaluates a runtime lane-rule array; the analyzer cannot resolve the destructured `holds` callback in `evaluateSnapshot`.

### `rule.name`

Definition: `examples/stations/brian/stations/prs/view.ts:245`. Entry call: `examples/stations/brian/stations/prs/view.ts:283`.

- examples/stations/brian/stations/prs/view.ts:248: rule name must be a string literal.
- examples/stations/brian/stations/prs/view.ts:245: cannot see what holds reads.
- `ruled(rule)` forwards properties from a rule object; the analyzer cannot bind its computed name or function-valued `rule.holds` through that object.

### `rule.name`

Definition: `examples/stations/brian/stations/prs/view.ts:245`. Entry call: `examples/stations/brian/stations/prs/view.ts:284`.

- examples/stations/brian/stations/prs/view.ts:248: rule name must be a string literal.
- examples/stations/brian/stations/prs/view.ts:245: cannot see what holds reads.
- `ruled(rule)` forwards properties from a rule object; the analyzer cannot bind its computed name or function-valued `rule.holds` through that object.

The soundness test pins exactly these five instances by name, definition and entry call position. A new problem, a removed problem, or a moved instance changes that expected set.

## Impure calls

None reported in any of the 75 rule instances.

## Mutable module state

- `isProviderUp` at `examples/stations/brian/stations/prs/rules.ts:76`, via `examples/stations/brian/stations/prs/rules.ts:76`: examples/stations/brian/stations/prs/rules.ts:73: reads module-level let providerWallUntil.
- `gaveUpOnTheirsRefused` at `examples/stations/brian/stations/prs/view.ts:245`, via `examples/stations/brian/stations/prs/view.ts:275`: examples/stations/brian/stations/prs/rules.ts:73: reads module-level let providerWallUntil.

`isProviderUp` reads the wall directly. The view check reaches it through the imported review-lane rule array and its closures; that static reach is conservative because the runtime callback dispatch is also an unresolved site. Mutable reads are recorded separately from problems in S3; S5 owns enforcement.

## Static paths absent from the Proxy trace

One row per extra path; an em dash explicitly records a rule instance with no extras. Definition and entry positions use these prefixes:

- `rules.ts` and `view.ts`: `examples/stations/brian/stations/prs/`.
- `lane.ts`: `examples/stations/brian/lib/lanes/`.

| Rule | Definition | Entry call | Extra path | Reason |
| --- | --- | --- | --- | --- |
| `isCaughtUp` | `lane.ts:52` | `rules.ts:32` | — | No extra static paths. |
| `isNotMuted` | `lane.ts:53` | `rules.ts:32` | — | No extra static paths. |
| `isNotStopping` | `lane.ts:54` | `rules.ts:32` | — | No extra static paths. |
| `isNotWaitingOnSubWorker` | `lane.ts:55` | `rules.ts:32` | — | No extra static paths. |
| `isNotBusy` | `lane.ts:56` | `rules.ts:32` | — | No extra static paths. |
| `hasSession` | `lane.ts:57` | `rules.ts:32` | — | No extra static paths. |
| `hasNoOpenQuestion` | `lane.ts:58` | `rules.ts:32` | — | No extra static paths. |
| `hasNoDraft` | `lane.ts:59` | `rules.ts:32` | — | No extra static paths. |
| `isNotHandled` | `lane.ts:61` | `rules.ts:32` | `memory.handled` | The lane index is computed statically, so the whole handled map is retained; the Proxy probes the bound fix key. |
| `isNotGivenUp` | `lane.ts:62` | `rules.ts:32` | — | No extra static paths. |
| `isAllowed` | `lane.ts:63` | `rules.ts:32` | — | No extra static paths. |
| `isMine` | `rules.ts:43` | `rules.ts:43` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isNotMine` | `rules.ts:44` | `rules.ts:44` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isOpen` | `rules.ts:45` | `rules.ts:45` | — | No extra static paths. |
| `isFixable` | `rules.ts:46` | `rules.ts:46` | — | No extra static paths. |
| `isDraft` | `rules.ts:47` | `rules.ts:47` | — | No extra static paths. |
| `isNotMerged` | `rules.ts:48` | `rules.ts:48` | — | No extra static paths. |
| `hasNoHeldFix` | `rules.ts:49` | `rules.ts:49` | — | No extra static paths. |
| `isNotPromoting` | `rules.ts:50` | `rules.ts:50` | — | No extra static paths. |
| `isMerged` | `rules.ts:51` | `rules.ts:51` | — | No extra static paths. |
| `doesOweFix` | `rules.ts:52` | `rules.ts:52` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isNotAdr` | `rules.ts:53` | `rules.ts:53` | — | No extra static paths. |
| `isCiGreenToReview` | `rules.ts:54` | `rules.ts:54` | — | No extra static paths. |
| `isReviewWanted` | `rules.ts:55` | `rules.ts:55` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isNotReviewedAtHead` | `rules.ts:56` | `rules.ts:56` | — | No extra static paths. |
| `isHandedOverOrPressed` | `rules.ts:57` | `rules.ts:57` | — | No extra static paths. |
| `hasNoDraftAtHead` | `rules.ts:59` | `rules.ts:59` | — | No extra static paths. |
| `hasDraftAtHead` | `rules.ts:60` | `rules.ts:60` | — | No extra static paths. |
| `isNotClaimedByAnother` | `rules.ts:61` | `rules.ts:61` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isOurHead` | `rules.ts:62` | `rules.ts:62` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isReviewBotBehind` | `rules.ts:63` | `rules.ts:63` | — | No extra static paths. |
| `hasHeadSettled` | `rules.ts:64` | `rules.ts:64` | — | No extra static paths. |
| `isRereviewOwed` | `rules.ts:65` | `rules.ts:65` | — | No extra static paths. |
| `isNotNudgedThisHead` | `rules.ts:66` | `rules.ts:66` | — | No extra static paths. |
| `isRereviewAskedSinceHeld` | `rules.ts:67` | `rules.ts:67` | — | No extra static paths. |
| `isParentNotOwingFix` | `rules.ts:68` | `rules.ts:68` | `input` | The separate input argument is outside the subject-only Proxy trace. |
| `isProviderUp` | `rules.ts:76` | `rules.ts:76` | — | No extra static paths. |
| `owesFix` | `view.ts:246` | `view.ts:246` | — | No extra static paths. |
| `owesReview` | `view.ts:247` | `view.ts:247` | — | No extra static paths. |
| `rule.name` | `view.ts:245` | `view.ts:249` | `pr` | Unresolved object-forwarded holds retains the whole PR; the runtime check traces its concrete leaves. |
| `isWorking` | `view.ts:245` | `view.ts:250` | — | No extra static paths. |
| `isMuted` | `view.ts:245` | `view.ts:258` | — | No extra static paths. |
| `isPending` | `view.ts:245` | `view.ts:259` | — | No extra static paths. |
| `wasRefused` | `view.ts:245` | `view.ts:260` | — | No extra static paths. |
| `asksYou` | `view.ts:245` | `view.ts:261` | — | No extra static paths. |
| `isStopping` | `view.ts:245` | `view.ts:262` | — | No extra static paths. |
| `isFixReleased` | `view.ts:245` | `view.ts:263` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `isFixReleased` | `view.ts:245` | `view.ts:263` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `isSelfReviewing` | `view.ts:245` | `view.ts:264` | — | No extra static paths. |
| `isFixing` | `view.ts:245` | `view.ts:265` | — | No extra static paths. |
| `isFixHeld` | `view.ts:245` | `view.ts:268` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `isFixHeld` | `view.ts:245` | `view.ts:268` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `isReviewRedone` | `view.ts:245` | `view.ts:269` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `isReviewRedone` | `view.ts:245` | `view.ts:269` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `isReviewSent` | `view.ts:245` | `view.ts:270` | `pr.gh.head` | The unreached released-draft branch short-circuits before the head comparison. |
| `isReviewSent` | `view.ts:245` | `view.ts:270` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `isReviewSent` | `view.ts:245` | `view.ts:270` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `hasDraftToPost` | `view.ts:245` | `view.ts:271` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `hasDraftToPost` | `view.ts:245` | `view.ts:271` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `hasDraft` | `view.ts:245` | `view.ts:272` | `pr.memory.released.by` | The released-record branch is never reached on these model samples. |
| `hasDraft` | `view.ts:245` | `view.ts:272` | `pr.memory.released.stamp` | The released-record branch is never reached on these model samples. |
| `gaveUpOnMineRefused` | `view.ts:245` | `view.ts:273` | `pr.memory.handled` | The press helper retains or transforms a whole map; returning an object alone does not add its path to the Proxy trace. |
| `gaveUpOnMineRefused` | `view.ts:245` | `view.ts:273` | `pr.memory.handledSources` | The press helper retains or transforms a whole map; returning an object alone does not add its path to the Proxy trace. |
| `gaveUpOnMine` | `view.ts:245` | `view.ts:274` | — | No extra static paths. |
| `gaveUpOnTheirsRefused` | `view.ts:245` | `view.ts:275` | `pr.memory.handled` | The press helper retains or transforms a whole map; returning an object alone does not add its path to the Proxy trace. |
| `gaveUpOnTheirsRefused` | `view.ts:245` | `view.ts:275` | `pr.memory.handledSources` | The press helper retains or transforms a whole map; returning an object alone does not add its path to the Proxy trace. |
| `gaveUpOnTheirs` | `view.ts:245` | `view.ts:276` | — | No extra static paths. |
| `isMutedByMe` | `view.ts:245` | `view.ts:277` | — | No extra static paths. |
| `isMyDraft` | `view.ts:245` | `view.ts:278` | — | No extra static paths. |
| `isLeftToYou` | `view.ts:245` | `view.ts:279` | — | No extra static paths. |
| `hasFixLanded` | `view.ts:245` | `view.ts:280` | — | No extra static paths. |
| `canLand` | `view.ts:245` | `view.ts:281` | `pr.gh.dequeued` | Sampled author PRs short-circuit before this part of the ready-to-land/landing conjunction. |
| `canLand` | `view.ts:245` | `view.ts:281` | `pr.gh.hasConflicts` | Sampled author PRs short-circuit before this part of the ready-to-land/landing conjunction. |
| `canLand` | `view.ts:245` | `view.ts:281` | `pr.gh.isAutoMergeOn` | Sampled author PRs short-circuit before this part of the ready-to-land/landing conjunction. |
| `canLand` | `view.ts:245` | `view.ts:281` | `pr.gh.isCiGreen` | Sampled author PRs short-circuit before this part of the ready-to-land/landing conjunction. |
| `canLand` | `view.ts:245` | `view.ts:281` | `pr.gh.isQueued` | Sampled author PRs short-circuit before this part of the ready-to-land/landing conjunction. |
| `hasSelfReviewLanded` | `view.ts:245` | `view.ts:282` | `pr.memory.landing.stamp` | No sampled self-review landing passes the preceding lane/land checks to compare its stamp. |
| `isOnItsWay` | `view.ts:245` | `view.ts:283` | `pr.gh.dequeued` | Sampled PRs short-circuit before the auto-merge readiness branch. |
| `isOnItsWay` | `view.ts:245` | `view.ts:283` | `pr.gh.hasConflicts` | Sampled PRs short-circuit before the auto-merge readiness branch. |
| `isOnItsWay` | `view.ts:245` | `view.ts:283` | `pr.gh.isApproved` | Sampled PRs short-circuit before the auto-merge readiness branch. |
| `isOnItsWay` | `view.ts:245` | `view.ts:283` | `pr.gh.isCiGreen` | Sampled PRs short-circuit before the auto-merge readiness branch. |
| `isOnItsWay` | `view.ts:245` | `view.ts:283` | `pr.gh.isDraft` | Sampled PRs short-circuit before the auto-merge readiness branch. |
| `rule.name` | `view.ts:245` | `view.ts:283` | `pr` | Unresolved object-forwarded holds retains the whole PR; the runtime check traces its concrete leaves. |
| `rule.name` | `view.ts:245` | `view.ts:284` | `pr` | Unresolved object-forwarded holds retains the whole PR; the runtime check traces its concrete leaves. |
| `hasReviewLanded` | `view.ts:245` | `view.ts:285` | `pr.memory.landing.by` | No sampled reviewer PR has a landing record reaching this check. |
| `hasReviewLanded` | `view.ts:245` | `view.ts:285` | `pr.memory.landing.land` | No sampled reviewer PR has a landing record reaching this check. |
| `hasReviewLanded` | `view.ts:245` | `view.ts:285` | `pr.memory.landing.stamp` | No sampled reviewer PR has a landing record reaching this check. |
| `isMutedForMe` | `view.ts:245` | `view.ts:286` | — | No extra static paths. |
| `isAskedOfMe` | `view.ts:245` | `view.ts:287` | — | No extra static paths. |
| `isRereviewDue` | `view.ts:245` | `view.ts:288` | `pr.gh.myLastVerdict` | Static retains the nullable verdict comparison; reaching samples have a non-null verdict, so the Proxy records its state leaf. |
| `isApprovedWithoutMe` | `view.ts:245` | `view.ts:289` | — | No extra static paths. |
| `isAnotherAgentsToVolunteerFor` | `view.ts:245` | `view.ts:290` | — | No extra static paths. |
| `isAutomaticReviewDue` | `view.ts:245` | `view.ts:291` | — | No extra static paths. |
| `canVolunteer` | `view.ts:245` | `view.ts:292` | — | No extra static paths. |

## Decisions and checkpoint

- Inject directory aliases; the analyzer still has no filesystem IO. The loader owns `lstat`/`readlink`, source reads, and TS-lib loading.
- Recognize constructor wrappers by resolved declaration and forwarded parameter indexes. Preserve factory definition positions and distinguish entry instances with required `via`.
- Bind function-valued factory arguments before following calls; real `memoryRules(headOf, "GitHub")` rules have no problems.
- Keep uncalled factory definitions diagnosable, preserving the S2 unresolved-parameter behavior.
- Record mutable-module reads without starting S5 lint enforcement. Record impure sites without changing station code.
- Include optional-chain base reads: the Proxy observes a nullable base when the chain stops there.
- Reviewer checkpoint: decide how the computed-name view adapters and runtime lane-rule dispatch should be handled before fixing the remaining problems. Removing `providerWallUntil` is still station work for S4. No later step was started.

## Verification

- `check-types:examples`: passed.
- `check-station-rules`: passed (`No station code decides outside the rules engine.`).
- `check-deps`: passed (1189 source modules; daemon runtime ownership passed).
- `check-types:core`: passed.
- Analyzer fixtures, loader, all-lane soundness and check-station-rules tests: 44 pass, 0 fail across four files.
- Brian station suite: 2252 pass, 4 skip, 3 fail. The three failures reproduce the S2 sandbox condition: Git emits `confstr() failed ... DARWIN_USER_TEMP_DIR`, contaminating the expected missing-origin/invalid-git/missing-HEAD error classification. No test or guard was changed to work around it.

Failing tests in `examples/stations/brian/lib/workspace-spares.test.ts`, under `managed workspace spare custody`:

- `a safely owned missing-origin spare is cleaned and the same prepare returns a fresh checkout`.
- `a safely owned invalid-git spare is cleaned and the same prepare returns a fresh checkout`.
- `a safely owned missing-head spare is cleaned and the same prepare returns a fresh checkout`.
