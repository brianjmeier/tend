# RE-01 findings: a PRs rules engine whose properties we can prove

Branch `brian/re-01-prs-rules-engine`, 2026-10-02. Research only: nothing here
is migrated or installed. Ticket: [RE-01](issues/01-provable-rules-engine.md).

## The answer in short

- **The rules were already close to data.** Each rule has a name, a reason, a
  predicate and `doesWait`, and a lane is an ordered list of rules. What was
  missing was a decision function, a finite model, and a way to keep the model
  faithful to the code the store runs. All three now live in station userland
  (`lib/lanes/check.ts`, `stations/prs/model.ts`, `stations/prs/properties.ts`).
- **Exhaustive enumeration in plain `bun test` is enough.** It checks 781,056
  states of my PRs and 58,320 of theirs in about 2 s, with no dependency. It
  catches #3662 on the real pre-fix tree.
- **Fidelity comes from the mapping, not a copy.** Each abstract state goes
  through the station's own `factsOf`, `settle`, `remember`, `presses` and
  `asSeenBy`, and the rules checked are the `lanes` array itself. A Proxy
  trace lists every field a rule reads that the model never varies, and a
  test fails when that list changes.
- **Today's rules have four stall classes and one restart loop.** A blind-spot
  pass says which can be fixed by changing a rule and which need Tend to
  remember another stamp.

## 1. The engine

| Piece | Where | What it does |
|---|---|---|
| `Rule<S>` | `lib/lanes/rules.ts`, unchanged | Name, reason, `holds`, `doesWait`. |
| `decide(rules, subject, me)` | `lib/lanes/rules.ts`, new | Returns start, or the first rule that refuses. Total by construction. |
| `Model<A, S>` | `check.ts` | The space of abstract states, `isPossible`, and `concrete(state) → subject`, the one owned mapping. |
| `check(model, properties)` | `check.ts` | Enumerates every possible state and returns each violation with its state. |
| `blindSpotsOf(model, require, fingerprint)` | `check.ts` | Finds state pairs a property needs decided differently that reach the rules as identical subjects. |
| `readsOf`, `movedPathsOf`, `pinnedReadsOf` | `check.ts` | Which concrete fields each rule reads, which fields the model varies, and the difference. |

The authoring surface stays plain closures. The read trace was chosen over
making rules declare the facts they read, because a declaration is one more
parallel statement that can drift.

## 2. The abstract model

There are two snapshot models, one PR at one tick.

**My PRs** (fix, self-review, nudge and cleanup lanes):

| Dimension | Values |
|---|---|
| shape | open, draft, promoting, merged |
| fixing switch | off, on |
| press | none, fix, self-review |
| hold | none, behind-read, muted, question, draft, running, stopping, given-up |
| parent | none, clear, owes-fix |
| fixer's last word | never, older-head, pushed, held, nothing |
| base since that word | same, moved |
| conflict, change request, threads, queue drop | none, before, since |
| ci | green, pending, red-before, red-since |

**Their PRs** (review and held-reply lanes): shape, reviewing switch, press,
hold (adds draft-older), ci, why a review is wanted (requested,
approvals-short, my-change-request, rereview-ask), the review lane's last word
(never, older-head, posted, nothing), claim (none, another, ours), and adr.

**Hidden history.** "Before" and "since" say whether the owed work was there
when the lane last had its say at this head, or arrived later. The model
carries this history even where the station does not record it. The mapping
writes only what the station would actually see. For example, "base moved"
becomes `baseRef.target.oid ≠ baseRefOid`, and "pushed" becomes the memory a
real `pushed` report leaves. When the history leaves no trace in the subject,
the blind-spot pass reports it.

**Impossible states are filtered out:**

- Without a word at this head, nothing can be "before" it.
- A pushed head carries no change request, red CI or queue drop from before
  the push.
- A conflict appears at an unchanged head only when main moves.

**What the model loses.** The fidelity test pins these fields, so the list
cannot drift silently:

- `readAt` is fixed; only `actedAt` moves against it.
- `gh.author` is one value per model, so the mine/theirs partition comes from
  the model's split, not a check.
- There is one head. Stamps move relative to it, and sequences of pushes are
  not modelled.
- `memory.failedRetryable`: give-up happens only by count.
- The nudge and held-reply lanes' own facts are not varied.

**Lost and invisible to the trace:**

- The provider wall is a module global, held at "no wall".
- Holds come one at a time; the order between two holds is unchecked.
- One parent level, no capacity limit, no second PR.
- One human thread only: no bot threads, severity badges, threads opened in an
  approval, or resolved threads.
- Claim expiry, cross-repository PRs, ADR on my side, and a null CI rollup.
- The store's tick/settle/reap sequencing: the model checks single snapshots,
  and the history dimensions approximate "eventually wakes".
- What the row says: visibility is judged by the refusal's rule name.

## 3. Properties

`decide_L(a)` is `decide(L.rules, asSeenBy(concrete(a), L, switch), me)`,
exactly what `tickLane` computes.

- **No silent stall (fix).** Suppose the PR is open or promoting, Fixing is
  on, it owes work, and that work is newer than the fixer's last word. "Owes
  work" means a conflict, red CI, a change request, a thread, a queue drop, or
  promoting; it is stated independently of `doesOweFix`. "Newer" means there
  is no word at this head, or a conflict stands with a moved base, or
  something arrived since. Then the fix lane must start, or its first refusal
  must be a visible one: isCaughtUp, isNotMuted, isNotStopping, isNotBusy,
  hasNoOpenQuestion, hasNoDraft, isParentNotOwingFix, isNotGivenUp; or
  "handled at this head" when the word is a held fix (the row then asks for
  Push).
- **No silent stall (review).** If the PR is open, Reviewing is on, a review
  is wanted, and there is no review word at this head (or the author asked
  again since), the review lane starts or refuses visibly. The visible set
  adds isProviderUp, hasNoDraftAtHead, isNotAdr, isCiGreenToReview and
  isNotClaimedByAnother.
- **Once per stamp.** If the lane has a word at this head, nothing owed is
  newer, and the press is not the lane's own, the lane does not start.
- **Partition.** At most one of fix, review and self-review starts in any
  state.
- **Totality.** Every lane decides in every state without throwing, and every
  refusal has a reason.
- **Press reaches.** A press starts the lane, or its first refusal is in a
  measured set:
  - fix: isCaughtUp, isFixable, isNotMuted, isNotStopping, isNotBusy,
    hasNoDraft, doesOweFix, isParentNotOwingFix;
  - review: isCaughtUp, isOpen, isNotMuted, isNotStopping, isNotBusy,
    hasNoDraftAtHead, isCiGreenToReview, isReviewWanted.
- **Blind spot** (a diagnostic, not a property). Two states that need
  different decisions but give identical subjects, so no rule over today's
  facts and memory can get both right.

## 4. Results on today's rules (main at 27a7963b8)

| Property | States | Violations |
|---|---|---|
| No silent stall (fix) | 781,056 | 2,880 |
| Once per stamp (fix) | 781,056 | 864 |
| Partition, totality, press reaches (fix) | 781,056 | 0 |
| No silent stall (review) | 58,320 | 28 |
| Once per stamp, partition, totality, press reaches (review) | 58,320 | 0 |

**#3662.** The state: open, Fixing on, no press or hold, no parent, the fixer
pushed this head, base moved, conflict arrived since, CI green, nothing else
owed.

- Today the fixer starts.
- With the verbatim `d52e9e09^` head rule, it is refused "handled at this
  head".
- With today's rule over the old `baseRefOid` read, it stalls too. The blind
  spot is the pair "conflict before, base moved" vs "conflict before, base
  same": identical subjects, so the read could not see main move.
- On the real pre-fix tree there are 5,760 stall violations against today's
  2,880. The extra ones are exactly the conflict-with-moved-base states.

**Stalls today.** All are open PRs of mine with Fixing on and nothing else
holding them; the refusal is always "handled at this head".

| | Fixer's last word at this head | What arrived since | Fixable by a rule alone? |
|---|---|---|---|
| S1 | pushed | a change request | Yes: `hasChangesRequested && hasLandedAt(memory, head, "fix")`, like `isRedAtPushedHead` for CI |
| S2 | nothing | a change request | No, it needs the change request's time or id recorded (ai-sharing's `hasNewChangeRequest` targets this) |
| S3 | pushed or nothing | an unresolved thread awaiting the author | No, threads outlive pushes |
| S4 | nothing | CI turned red | No, it needs a stamp recorded |

- **L1, restart loop.** A nothing or held word on a merge-queue drop:
  `wasDequeued` gets past "handled at this head" every tick, so the fixer
  restarts until the PR is requeued or pushed. Needs the drop's time stamped
  with the word.
- **R1, review.** The author asks for a re-review at a head I already reviewed
  (posted or nothing). Refused "reviewed at this head" and dropped to Later,
  unless a held draft makes the held-reply lane answer.

**Blind-spot pairs today, grouped:**

| Count | Fixer's word | Dimension that differs |
|---|---|---|
| 9 | nothing | change request |
| 3 | nothing | ci |
| 36 | nothing | queue drop |
| 18 | nothing | threads |
| 6 | pushed | threads |

None differ in base or conflict: since `d52e9e09`, a conflict is fully
observable.

## 5. Technique comparison

No solver or model checker is installed on this machine; only openjdk@17 is.
Nothing was downloaded.

| Technique | Proves | Cost | Fit |
|---|---|---|---|
| Enumeration in `bun test` (built) | Every property over the whole finite model, using the real closures and the real `factsOf`, `settle` and `remember`; concrete counterexamples; blind spots and pinned reads | About 300 lines; about 2 s for the models, 10 s for the suite; grows multiplicatively (three more yes/no dimensions ≈ 6M states, ≈ 15 s) | Excellent: no dependency, no Python |
| SMT (z3, cvc5) | The same properties symbolically, unbounded integers | A wasm dependency or a binary, plus a second encoding of the rules that drifts unless rules become an expression language, which the rebuild plan argues against | Poor today |
| TLA+ (TLC, Apalache) | Temporal properties over tick/settle/reap/press sequences: sequencing bugs the snapshot model cannot see | A JVM and a parallel spec of the store; days of work | Once, on the store's protocol, if a sequencing bug recurs |
| Alloy | Bounded relational models; stacks and claims across many PRs | Same drift problem; no gain over enumeration for these tables | Not now |
| Lean | Unbounded proofs | Porting the rules and maintaining proofs for userland that changes weekly | Not justified |

The cheapest technique that would have caught #3662 is enumeration. It caught
it on the real pre-fix tree with no change to the station.

## 6. Recommendation

1. Keep enumeration as the gate. The fidelity test forces the model to grow
   with the rules.
2. Use the blind-spot pass when adding any new kind of owed work. It says
   whether a stall on it is a rule fix or needs a remembered stamp.
3. Consider generalising `handledSources.fix` into a map of stamps per kind of
   owed work: base tip, CI run, latest change request, latest thread comment,
   queue drop. `isNotFixedAtHead` would become "some stamp differs from the
   one the word recorded". Once-per-stamp and no-silent-stall would then hold
   by construction, and the checks would prove it.
4. Do not adopt a solver for the rule tables. Consider TLA+ only for the
   store's protocol.

## 7. Open questions for Brian

1. S1–S4 and L1: (a) fix S1 now as a rule; (b) record a stamp per kind of
   owed work, which covers all five; (c) port `hasNewChangeRequest` as it is;
   (d) make "handled at this head" say what arrived since.
2. What counts as visible: (a) the refusal's rule name, as now; (b) the row's
   plate in the view; (c) both.
3. What a press gets past: ratify today's measured sets, or let a press get
   past mute or "nothing owed".
4. How fidelity is kept: the read trace, or rules declaring the facts they
   read.
5. R1: intended, answer the author the way held-reply does, or count the ask
   as a new stamp.
6. Run the same model against ai-sharing's tree on each mirror, or only on
   demand?
7. Fetch TLC or z3 into scratch, or is the paper comparison enough?

## Reproduce

Committed checks, from `examples/` with CLAUDECODE unset:

```bash
bun test ./stations/brian/lib/lanes/check.test.ts ./stations/brian/stations/prs/properties.test.ts
```

Pre-fix tree: `git archive --format=tar d52e9e091^ examples/stations/brian`
into a scratch directory, then a scratch script that imports `facts`, `lanes`
and `lib/lanes` from the extracted tree and `model`, `properties` and `check`
from the branch, builds the code record from the old modules, and runs the
checks.
