# Formal verification of delivery, Stop and reviews

These checks answer different questions. The direct checker explores a finite model that imports the production review receipt functions. The Bun tests exercise actual callers over bounded schedules. The fault checks change one guard in a disposable copy and require a particular failure. Counts from the three approaches are separate.

## Repeat the audit

Run from a clean checkout with the pinned Bun. The first command also runs in the ordinary suite. The second uses the macOS sandbox and includes destructive process tests in disposable homes.

```sh
bun test ./tooling/reliability/formal ./apps/app/src/conversation/outbox.test.ts
tooling/reliability/check
```

For direct checking, use a separate developer installation of `tla-ts` 0.0.26. Set `TLA_TS_CLI` to the absolute path of that installation’s `node_modules/tla-ts/dist/cli.js`. Its compiler runs outside the app. No product dependency or normal test install includes it.

```sh
bun tooling/reliability/formal/check.ts "$TLA_TS_CLI"
```

A successful direct run reports `success` with 493 distinct states, 1,848 changing edges and zero queued states. The runner checks each of the twelve actions and the invariant, and rejects partial compilation, warnings and unexpected counts. A counterexample reports `invariant-violation`, `retained` and its trace with exit code 1. A failed precondition or checker error exits 2. Missing checker results leave this part unverified.

## Why the review model exists

Consider a pull that goes from commit A to B and back to A. A’s review is confirmed by a reply or by the person after a lost reply. B’s review then succeeds. The remote view can still omit A’s review. Keeping only the latest local post let the Reviewer issue another request for A at the same round. Four of the 25 paired histories reproduced that duplicate dispatch.

A second failure concerned progress. When a new request from the author appeared before the earlier review, assigning the already settled round used up the request. A later complete view could no longer start the genuine next round. The regression now requires exactly one new assignment and three submissions in order, A at round 0, B at round 0 and A at round 1.

[The model](../../tooling/reliability/formal/rounds.tla.ts) uses [the actual receipt policy](../../toolkits/reviewers/receipts.ts) for an open pull. It compares the policy with independent maxima per commit. A settled round or a lower observation must stay closed, a higher round must remain eligible, and a different commit must retain the recorded result and source. Three commits can appear in any order, each at round 0 or 1 with direct or human confirmation. The checker also queries eligibility for round 2. Verdict, submitter and private handoff vary with these inputs. They are not independent dimensions. Finite reachability includes all orderings within this abstraction. The model supplies the settlement guard and assumes the matching attempt has already been identified.

[The caller tests](../../tooling/reliability/formal/reviews.test.ts) exercise actual Reviewer assignments, app decisions, both boards and fake GitHub responses. They cross five outcomes on each of A and B, then revisit A. Other cases cover delayed replies, closure, stale buttons, a genuine new round and the author’s request arriving early. They inspect outbound requests separately from local decisions. They do not establish what GitHub applied. The [retention contract](reliability.md) explains closure, upgrades and missing Reviewers.

The [assignment tests](../../toolkits/reviewers/due.test.ts) also check manual Start and unfinished work. Returning to a settled A must not promise an unavailable assignment. If B is still open, it can pause while A is current and resume when B returns. The model of settled rounds cannot establish either behavior on its own.

Approval identity is a separate condition at the caller. The [held review cases](../../toolkits/reviewers/hold.test.ts) replace a proposal at the same commit, change rounds, and replay a question saved before approval IDs existed. The [claim tests](../../toolkits/reviewers/attempt.test.ts) replace the held words during preflight. The direct model starts after this matching step. The [held draft tests](../../toolkits/reviewers/tandem.test.ts) check both a later round and a return to an earlier commit when the remote view lags.

The assignment number passed by `review.post` is independent of GitHub’s review count. The [caller schedules](../../toolkits/reviewers/attempt.test.ts) delay the callback into a later assignment at the same commit and introduce a new hold during the diff or checklist read. They also change the author’s confirmation rule at both cuts. They count requests at the simulated destination and inspect the saved reasons. A delayed [progress report](../../toolkits/reviewers/due.test.ts) must leave the newer checklist intact. Completing only its remaining steps must allow one post. The [held approval cases](../../toolkits/reviewers/hold.test.ts) also check that dropping all findings cannot restore an earlier approval, including after an upgrade from records without IDs. These are selected cuts through the production callers. They add no states to the receipt model.

The [owner tests](../../apps/daemon/src/turns/index.test.ts) retry a failed initial read via message lookup and direct delivery, with Stop during the outage. The [daemon tests](../../apps/daemon/src/compose-shares.test.ts) interrupt both the warning append and the held file replacement, then try a fresh send while writes still fail. The new owner must recover without replay, and an older permission must stay revoked. These are same-process failures. The restart search below starts from stored images.

The [Mac launch tests](../../toolkits/computer/allowed.test.ts) simulate permission removal during an asynchronous read. The garden path and the original grant must still apply when Tend invokes the driver. The [nested garden cases](../../toolkits/computer/allow.test.ts) also cover a nearer garden answering Not now after its entry was read. Changing permission for another app must let the launch proceed. This does not cover a change after dispatch or certify the identity of an app opened by the operating system.

## Other checked boundaries

| Boundary                                                                | Evidence and finite domain                                                                                                                                                                                               | What the check leaves open                                                                                                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Turn permissions](../../tooling/reliability/formal/permissions.ts)     | At every cut in 4,138 histories through six modeled events, compare 27,455 captured permits with an independent set of outstanding obligations.                                                                          | This drives the production decision functions with synthetic owner state. It cannot show that a caller consults them.                                                                      |
| [Actual runtime](../../tooling/reliability/formal/permissions.test.ts)  | 304 schedules cross local tool calls, forwarding, command, fetch and configured-command grants with eight owner transitions at the defined cuts. Require refusal, fresh entry or completion after entry, as appropriate. | Uses controlled runtime ports. It checks local admission. Work already admitted, folder preparation, remote execution and internal steps of a started tool can continue.                   |
| [Restart](../../tooling/reliability/formal/handoff.test.ts)             | 186 initial images, 2,320 selected interruption schedules and 1,642 distinct second images. Require one person row and warning per ambiguous ID, a pause, the unsent tail and a successful fresh send.                   | Up to three attempted IDs, zero or two waiting messages and representative torn line prefixes. Initial images are constructed. The real-pipe probes are separate. No power-loss guarantee. |
| [When a person wrote](../../tooling/reliability/formal/writing.test.ts) | After a first message and Stop, enumerate all 2,401 four-event suffixes from seven actions. Check both recipients after each event against a blocked set and inspect the Home transfer filter.                           | Two IDs, monotonically increasing time, clean restarts and a temporary listing gap. The 256-ID bound, real routing and archive/restore have separate tests.                                |
| [Two windows](../../apps/app/src/conversation/outbox.test.ts)           | 50 schedules with one upload. A claims first. Owner Stop blocks 34 automatic sends, 15 eligible schedules send once, and one ambiguous case stays visible for explicit Retry.                                            | The fixture serializes successful storage writes and models exclusive claims. It does not explore failed lock requests, lost writes or separate browser processes.                         |

The default recovery check includes deliberate edits to the production receipt, assignment, writing and upload guards. It also exercises lost approval identity, launch permissions on a simulated Mac, interrupted steers and a share that finishes after Stop during launch. The assertion must identify the expected case. The suites run again after restoring the source. For any change, compare the actual callers, bounds and enabled transitions with the model before accepting new totals. Keep a counterexample that still fails on the old behavior. A passing model of a helper alone cannot certify a new caller.
