ID: RE-01
Status: done
Type: research
Created: 2026-10-02

# Turn the PRs rules into a rules engine whose properties we can prove

On 2026-10-02 get-theo-ai/monorepo#3662 sat CONFLICTING with the fix switch
on, and PRs never woke the fixer. The row said "handled at this head". Two
faults lined up:

- The rule that reopens a fix after main moves (`hasConflictAtNewBase`) read
  GitHub's `baseRefOid`, which only moves when the PR is pushed. Fixed in
  tend `d52e9e091` and ai-sharing `6c8d5b8a`.
- Its test passed anyway, because the fake GitHub moved `baseRefOid` along
  with main.

That is a whole class of bug, not a single one: a PR owes work (a conflict,
red CI, a change request), every lane refuses it, and nothing tells Brian.
Example tests find these one case at a time. The rules in
`examples/stations/brian/stations/prs/rules.ts` and `lanes.ts` are already
named predicates composed into per-lane lists over `lib/lanes`. They are
close to data, but they are arbitrary TypeScript closures over `GitHubFacts`
and `Memory`, so nothing can enumerate or reason about them.

## Research outcome

Explore, in a worktree, turning these rules into an engine whose properties
are checked mechanically rather than by example. Deliver a written answer
plus a working prototype. This ticket does not ask for a migration.

1. **Model.** Define the abstract state: the GitHub facts and memory fields
   the rules read, each reduced to a finite domain (for example, base tip
   ∈ {handled-at, moved}, head ∈ {handled-at, new}, conflict ∈ {yes, no},
   switch ∈ {off, on}, pressed, busy, given up, ...). Write down what is
   lost by the abstraction.
2. **Engine.** Rules as data: each rule is a named, reasoned predicate over
   the abstract state, and each lane is an ordered list of rules, as today.
   The engine evaluates a lane to start, or to its leading refusal with a
   reason. Keep the authoring surface plain TypeScript (rebuild-plan law); the
   engine lives in station userland (`lib/lanes`), never in Tend core.
3. **Properties.** State them precisely, then check them. Candidates, to
   refine:
   - **No silent stall:** if a PR owes work (`doesOweFix`) and the switch is
     on, either a lane starts, or the leading refusal is a person-visible
     wait (busy, question, muted, given up, waiting for parent), never
     "handled" while the obligation is newer than the handling. #3662 must
     fail this check on the pre-`d52e9e091` rules.
   - **Partition:** fix and review never both start on one PR.
   - **Once per stamp:** a lane does not restart on unchanged (head, base)
     after reporting, unless pressed.
   - **Totality:** every state yields exactly one decision per lane.
   - **Press reaches:** a press overrides every refusal except the ones that
     must hold (busy, stopping).
4. **Proof technique.** Compare at least: exhaustive enumeration of the
   finite domain in `bun test` (zero dependencies), an SMT solver (z3), and a
   model checker or proof assistant (TLA+/Apalache, Alloy, Lean). For each,
   record what it proves, its cost, and whether it fits Tend's rules: plain
   `bun test`, no Python in committed code, no new dependency without
   Brian's ruling. Prefer the cheapest technique that would have caught
   #3662.
5. **Fidelity.** Show how the engine stays faithful to the running code:
   generate the abstract model from the same rule definitions the station
   runs, rather than a parallel copy that drifts. The setup copy already
   drifts: ai-sharing has `hasNewChangeRequest`, tend does not.

## Bounds

- Work only in an isolated worktree on branch `brian/re-01-prs-rules-engine`.
  Commit locally. Do not push, merge, or open a PR.
- Never touch `~/.config/tend/`, `~/dev/ai-sharing`, the devbox, or the
  installed app. Do not install dependencies into the repo. If a solver is
  worth trying, run it from a scratch directory and record how.
- Keep the existing PRs suites green (`bun run test:examples`,
  `bun run check-types:examples`).

## Deliverables

- `backlog/prs-rules-engine/findings.md`: the model, property statements,
  the technique comparison, a recommendation, and the open questions for
  Brian.
- A prototype engine plus property checks under
  `examples/stations/brian/lib/lanes/` (or a sibling), including a check
  that fails on the pre-fix #3662 rules and passes on the current ones.
- Any further stall the checks find in the current rules, listed with a
  concrete state as the counterexample.

## Comments

- 2026-10-02 (agent): prototype on `brian/re-01-prs-rules-engine` (commit
  5e4d2861d). Exhaustive enumeration in plain `bun test` checks 781,056 states
  of my PRs and 58,320 of theirs in about 2 s, through the station's own
  `factsOf`/`settle`/`remember`/`presses`/`asSeenBy` and the `lanes` array
  itself; a Proxy trace names every field a rule reads that the model never
  moves. #3662 fails on the `d52e9e09^` head rule, on today's rule over
  `baseRefOid` (as a blind spot: no rule could have seen main move), and on
  the real pre-fix tree extracted with `git archive`; it passes today. Today's
  rules still stall silently on a change request, a thread or a red CI newer
  than the fixer's word at this head, restart the fixer every tick on a
  merge-queue drop it already handled, and drop an author's re-review ask at a
  reviewed head. Only the change request at a pushed head is fixable by a rule
  alone; the rest need a stamp remembered. No solver or model checker is
  installed here; recommendation is to keep enumeration. Findings and open
  questions are in the agent's report (findings.md was not written by the
  agent).

- 2026-10-03 (Brian): authorize implementation after PR 514 merges, with no
  plan-mode approval checkpoint while away. Consolidate C with B's identities,
  separate a generic Rules Engine from work orchestration, adopt PRs/Backlog,
  then Day/Workers and other suitable station policies, and add the offline
  read-only Prolog explainer. Preserve the screenshot decisions recorded in
  [decisions.md](../decisions.md). Build a separate runnable local setup and
  prove the work by running it; do not change the daily driver, ai-sharing or
  the devbox. Have Astra review the [file-based plan](../plan.md), independently
  review/verify the implementation, open a PR when done (superseding this
  ticket's original local-only research limit), then apply the requested
  cursor/plugins pstack no-comments skill, commit and reverify. No merge or
  main push is authorized under that instruction.

- 2026-10-03 (Brian, later): “continue until you are done with all, set goals,
  you are allowed to merge and test”. Complete the checklist in
  [goals.md](../goals.md), including final verification, PR creation and the
  post-PR no-comments commit, then merge this verified PR. This supersedes the
  earlier no-merge limit for this work only. The daily driver, installed app,
  `~/.config/tend/`, ai-sharing and devbox remain out of bounds; no direct main
  push or force push is authorized.

- 2026-10-04 (agent): implementation and final-source validation completed:
  one pure engine, six station policy consumers, captured/correlated accounting,
  source-proven recovery, actual bounded offline Prolog, and the separate real
  six-station/two-node daemon/UI setup. Full run 08: 11,926 pass, zero fail;
  executable gates: 176 pass, zero fail; full types/boundaries/runtime and both
  renderer builds passed. [Validation](../validation.md) records commands,
  actual desktop/390px recovery and exact final-root teardown. PR creation,
  requested post-PR no-comments pass and verified merge remain delivery steps.

- 2026-10-04 (Brian): selected “Retain; finish PR” for three older failed
  private owners whose full custody cannot be safely certified. Preserve them
  and their evidence under [Safely retire retained failed private lab owners
  (RE-02)](02-retained-private-lab-owners.md), then complete this verified PR's
  cleanup/check/merge sequence. This authorizes no historical force signal or
  claim of cleanup.

- 2026-10-04 (agent): completed delivery code in
  [PR 516](https://github.com/brianjmeier/tend/pull/516). The requested
  no-comments skill ran only after PR creation: 25 comment nodes removed,
  three finite-model clarity flags encoded, ordered-state coverage and all
  mutation/fidelity controls preserved. Final clean run 13: 11,926 pass,
  zero fail; executable gates: 176 pass, zero fail; full types/ownership and
  both builds pass. [Pass report](../reviews/no-comments-pass-20261004.md)
  retains the intermediate failures and actual dispositions. Hosted CI jobs
  never started due to account billing; no billing or repository-rule change
  was made. This ticket's implementation is done; the PR's actual merge state
  is the delivery authority, not a predicted result.
