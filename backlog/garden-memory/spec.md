# Garden memory, and the Reviewers garden as a watcher

Written 4 December 2026, on the branch `claude/garden-memory`, cut from
`bb0772755` (tend 0.1.52).

## What he asked

Voice-typed, 4 Dec:

> I want [Tend] to include memory but the memory should be centralized and
> shared hierarchically, as the rest of the application is due to gardens.
> What I mean here is that agents don't see all the memory at once. They see
> first what is closest to them in their same garden, and then one level up.
> Those that are at the same level of the tree can see the shared information
> between them and then home can see it all, and so on and so forth. There's
> no restriction really. It's not a permission requirement. It's more of a
> focus requirement. There's a hierarchy depending on who's asking and the
> memory points that are "closer" to the agent should be easier to access,
> more in context, that sort of thing. This was the whole motivation for this.
>
> I want you to build around that a rethinking, reimagining of the reviewers'
> garden. Instead of being a centralized place where you review others' PRs,
> it's actually just a checker, like a watcher on GitHub. When a PR opens and
> meets the conditions for it to be reviewed, then it looks at the memory.
> There should be a part of the memory that's kind of like a snapshot, like
> who's working on what, and there should also be historical memory here. By
> knowing who's working on what, it should figure out who's the best guardian
> to review that PR, if any. If the answer is [none], then it should just take
> it itself.

## How it was decided

He asked earlier that choices be settled by a debate, not by asking him. A
draft went to an advocate and a skeptic, each reading the tree and
`docs/agents/rules.md`, and the lead judged:
[advocate](debate-advocate.md), [skeptic](debate-skeptic.md),
[verdict](debate-verdict.md).

## What memory is

`toolkits/memory`, a toolkit every role holds (`base: true`).

- **Kept where it was learned.** `memory.keep { about, words, paths }` keeps
  a memory in the keeper's own garden, on its machine. The keeper does not
  choose who reads it ("an agent never picks … who receives its output").
- **Read by focus, not by permission.** `memory.recall { about, touching }`
  reads every garden's memories, ordered by how far each garden is from the
  reader's in the tree (`toolkits/memory/focus.ts`): its own garden 0, the
  garden it stands in and its own Tendies' 1, those beside it 2, and so on;
  Home reaches every garden. The nearest 12 come whole, the next 40 as their
  about line, the rest are counted. Other machines are read through
  `memory.readHere`, within 25 s, and listed as unread with why if they do
  not answer (the `values` pattern, now one SDK helper, `askedOn`).
- **The snapshot is read, never written.** `memory.snapshot` answers who
  works on what now: each Tendy nearest first, its role, garden and state,
  and, from its worktree at the time of the read, its branch, remote and
  the paths it changed since the default branch. No agent keeps it, so it is
  never stale ("If code can decide it, code decides it"; a `memory.now` would
  duplicate the standing).
- **History outlives its garden.** When a Tendy ends, its garden's memories
  stay where they were kept, under its id, and a mark on the same machine
  says which garden it stood in. A read follows the marks to the nearest
  garden still on the roster and reads them as that garden's. Nothing moves
  and nothing is written across the link, so gardens that end together lose
  nothing. A garden keeps its newest 100. `memory.recall` also answers
  `byGarden`: every memory that matches, counted by the garden it is read as.
- **Machines are remembered.** A machine keeps its Tendies' memories after
  the last of them ends. Each machine remembers every machine it has seen on
  the roster during a read, and asks it until it answers that it keeps
  nothing and is off the roster. A machine whose Tendies all came and went
  between two reads is not remembered: MEM-07.
- **Shown.** The source `memory.near` lists a board's garden's nearest
  memories, grouped "Here", "One step away", "n steps away"; the component
  `memory.near` shows it.

## What the Reviewers garden becomes

`tests/own/toolkits/reviewers`, his set-up, rewritten in place (two Lookouts
on one repository would review twice, and its holds, authors and Auto Review
stay). The Tendy that heads the garden is its Lookout, after his ruling on
MEM-02 ([tandem verdict](tandem-verdict.md)): it watches; it does not have
to review. The toolkit keeps the name Reviewers, its setting ids and its
store keys.

- Before it starts a review, code picks a guardian: a Tendy whose worktree
  on the same repository changes the pull request's files, ranked by shared
  files, then shared folders, then its garden's memories about those paths,
  then nearness; files most candidates change count for nobody.
- `reviewers.guardians`: off, show (the pick is shown on the row; the
  review still starts here), or hand.
- With hand, the guardian's own listener `take` (Reviewers carried on its
  role) starts the Reviewer inside the guardian's garden, holding the same
  part, so posting stays gated and the holds apply. No agent is woken.
- With no guardian, or one that does not take it, the Lookout takes it
  itself: a Reviewer inside its own garden, as before.
- The Reviewer drafts; code and a reader check each finding; only kept
  findings post. `review.post` refuses a finding that cites no `path:line`
  of a changed hunk, in that call. An approval with no findings posts at
  once. Any other review is kept as a draft, and whoever handed the
  Reviewer its part, the Lookout or a guardian, starts the stock `reader`
  role beside it, once per head and round, holding the part
  `reviewers.checker`: it fills `pr.unread` with one finding and the lines it
  cites, cut from the diff by code, and `pr.judge` with `pr`'s verdicts
  (`needs-change` and `needs-answer` keep, `nothing` drops). After the last
  judgment the kept findings post under the Reviewer's verdict, through the
  same holds and Auto Review. An ask for changes with every finding dropped
  posts nothing, and the Reviewer gets one letter with the reasons.
- A reader that ends, is refused, or is silent for fifteen minutes leaves
  the draft held for the person, with why on the board; it is never posted
  unchecked and never becomes an approval.
- A posted review is kept as the Reviewer's memory, only what was posted,
  and rises into the guardian's or the Lookout's garden when the Reviewer
  ends: the history the next pick reads.

## Tickets

| Ticket | Type | Status |
| --- | --- | --- |
| [MEM-01 — The nearest memories are in a Tendy's first words](issues/01-nearest-memories-in-the-first-words.md) | question | wontfix |
| [MEM-02 — Does the guardian's own conversation review](issues/02-does-the-guardian-itself-review.md) | question | done |
| [MEM-03 — The snapshot carries each Tendy's standing](issues/03-the-snapshot-carries-the-standing.md) | improvement | needs-triage |
| [MEM-04 — A guardian on another machine](issues/04-a-guardian-on-another-machine.md) | feature | needs-triage |
| [MEM-05 — Home's memory under everything that rises](issues/05-homes-memory-under-what-rises.md) | improvement | needs-triage |
| [MEM-06 — The person forgets a memory from the board](issues/06-forget-from-the-board.md) | feature | needs-triage |
| [MEM-07 — A machine seen by no read](issues/07-a-machine-seen-by-no-read.md) | bug | needs-triage |
| [MEM-08 — The Lookout, and a reader that checks each finding before it posts](issues/08-the-reader-checks-the-reviewers-findings.md) | feature | in-review |
| [MEM-09 — The Lookout starts a guardian's Reviewer itself](issues/09-a-toolkit-starts-in-a-garden-that-holds-it.md) | improvement | needs-triage |
| [MEM-10 — Each part of a toolkit keeps its tools' input types](issues/10-each-part-keeps-its-input-types.md) | bug | needs-triage |
| [MEM-11 — A toolkit reads its own store on another machine without a public tool](issues/11-a-toolkits-own-far-read.md) | improvement | needs-triage |
| [MEM-12 — Toolkits read far archived Tendies and the linked machines](issues/12-toolkits-read-far-archives-and-machines.md) | improvement | needs-triage |
| [MEM-13 — Core reads what any hosted Tendy's worktree changed](issues/13-core-reads-a-tendys-changed-paths.md) | improvement | needs-triage |
| [MEM-14 — review.post takes its findings as fields](issues/14-review-post-takes-findings.md) | improvement | needs-triage |
| [MEM-15 — One reader loop for findings, whoever left them](issues/15-one-reader-loop.md) | improvement | needs-triage |
| [MEM-16 — Memory's reads for code and boards are cheap](issues/16-memory-reads-once-per-tick.md) | improvement | needs-triage |
