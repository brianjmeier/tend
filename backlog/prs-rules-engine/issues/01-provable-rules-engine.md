ID: RE-01
Status: in-progress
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
