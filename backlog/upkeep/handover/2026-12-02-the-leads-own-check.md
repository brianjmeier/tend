# The lead's own check, 2 Dec 2026, 21:34

What this session holds that is written nowhere a keeper would look,
and the state of everything it left open. Counted from git and the
backlog tonight, not from memory. Two independent audits of the
owner's messages run beside this (`HANDOVER-AUDIT-EARLY.md`,
`HANDOVER-AUDIT-LATE.md`).

## 1. Where the disorder is, in numbers

| What | Count | Why it is a problem |
|---|---|---|
| Ticket files in `backlog/` | about 1,290 in 45 folders | Two header formats, some 25 spellings of Status; nothing reads them but a person or an agent told where to look |
| Open tickets (not done) | about 590: 205 ready-for-agent, 122 needs-triage, 89 todo, 88 in-review, 21 ready-for-human, 19 needs-info, 14 doing or in-progress, the rest odd spellings | No one order across folders; "in-review" has no rule that ever moves it to done |
| Tickets marked `Project: upkeep` | 787 | The mark was added so Upkeep would hold them; Upkeep was never set up |
| Decision rows | FD-R1 to FD-R483 in one file | The only record of many of his rulings; no agent is told to read it |
| The lead's own notes | 203 files outside the repository | Most of his standing rules live only here (see 5) |
| Local branches | 1,195: 798 merged into main, 397 not | Most of the 397 are copies whose commits landed under other ids; nobody has sorted which hold work that never landed |
| Worktrees | 40, of which about 25 are this session's | Several belong to other sessions or tools and were never looked at |
| Brief, report and review files beside the worktrees | 1,013 files, 98 folders | Each lane's real state is in these, not in its ticket |

## 2. Work in flight tonight, paused on his word

| Lane | Ticket | Branch, head | State | What is left |
|---|---|---|---|---|
| Ready when green, plus the fix for a listener test that failed now and then | AFTER-240 | `brian/join-g` 20ef68d22a (14 commits on main) | Reviewed four times, landing suite green (the seal step on its second run). **Not pushed: held by the pause.** | One push; then build |
| A Tendy's worktree and branch record | AFTER-238 | `brian/worktree-truth` a8873528a2 | Rounds 1 to 4 built and reviewed twice. Round 5 (a Tendy pushes a branch it named: his bug of tonight) written as a brief, not started | Round 5, a third review, move onto main, land |
| Typed answers, slice 1 | AFTER-242 | `brian/typed-answers-s1b` | Reviewed once; fix round (one blocking, ten smaller) in progress when paused | The round, a re-read, **and his word**: landing it stops his own toolkits loading until they declare answers |
| A Tendy working when Tend restarts wakes after | AFTER-244 | `brian/revive-cut` | Diagnosis and first fixes in progress when paused | Finish, independent review, land |
| The Fixer lane's earlier copy | AFTER-241 area | `brian/builder-turns-fixer` (9 ahead) | Not looked at tonight | Find out whether it landed under other ids |

Each paused builder was told to stop at a clean point and write a
"Paused 2 Dec" section in its report. Reports:
`worktree-truth-REPORT.md`, `typed-answers-REPORT.md`,
`revive-cut-REPORT.md`, `ready-wish-REPORT.md`, all in
`~/dev/tend-worktrees/`.

Decision rows FD-R484 to FD-R496 and tickets AFTER-244, AFTER-245 are
on main as of tonight's backlog commit.

## 3. Waiting on him, some for days

1. Typed answers slice 1 may land only after he says go, because his
   own toolkits must then be edited and each machine pulls.
2. His own computer's checkout of the set-up repository is not pulled:
   it holds his uncommitted work, his to clear.
3. The devbox pull of the set-up repository (tonight's Reviewers fix
   is on its main) is on his word each time.
4. Three choices on live boards where the lean was taken and never
   confirmed (AFTER-234).
5. Whether his Tendies are told that Tend's push now reaches GitHub.
6. A Safety rule that denies a program's own subagents.
7. Files on the devbox left by earlier work (`.bak` files, a babysit
   folder): deleting there needs his word.
8. Whether there is a fixed garden for one-off fixes.
9. Whether a Reviewers garden's list of authors outlives its heading
   Tendy (AFTER-210), and what a Tendy on Claude Code reads of his own
   set-up (AFTER-97).
10. The acceptance test on his real pull requests (AFTER-02) and the
    first run hosted by Tendy (AFTER-30): both need-info.

## 4. Said "not checked" and never gone back to

- Nothing landed on 2 Dec was tried on a live daemon or in his window
  by this session: the listener lane, the conflict lane, the Fixer
  lane, settings slice 4, the settings card for a critical change.
- Ready when green against a real pull request on GitHub.
- The Reviewers garden: never set up through Home, never run on a real
  pull request; its review as a board of pictures (part 3) not built.
  The set-up folder's README still describes a comment-only post,
  which may be stale.
- The devbox daemon's log showed its main thread blocked 1 to 2.4 s
  and busy about half the time: seen, not looked into, no ticket.
- The seal's layout bed timed out in 9 landing suites since 30 Nov
  (AFTER-179 holds the note; nobody has timed it alone).
- The architecture-label wording and several role texts: not tried on
  a weak model.
- Whether his Tendies use `messages.fyi` at all (AFTER-245).

## 5. Rules of his that live only in the lead's notes

An Upkeep keeper starting cold reads `AGENTS.md` (144 lines) and
`docs/agents/` (two files). It would not know, among others: push to
main only after an isolated review and never while an install runs;
build after every landing and keep only the previous build; install
is his press; which lanes need an independent review (anything that
posts or merges on his work, handles a credential, gates critical
settings, changes what may be pushed or what wakes a Tendy); a lane
that changes what a person sees gets a design look at its pictures; a
timeout is a slow test, never load; two rounds with the same kind of
finding means stop patching; his UI rulings (a press carries a glyph,
no raw id, nothing said twice, no legend); his code rulings (closed
sets are unions, required fields, IO injected, no comments that
explain); agents are never told to ask him for a way round Tend; the
devbox is read-only for debugging and every deletion there is his;
real work data never enters Tend's code, tests, tickets or briefs;
ticket and decision formats. `AGENTS.md` still says "Do not push".

These must move into the repository's own docs before a keeper lands
anything. The memory index is
`~/.claude/projects/-Users-brianmeier-dev-tend/memory/MEMORY.md`.

## 6. What went wrong in how this session worked

- Upkeep was ruled first-after-install on 27 Nov, its questions
  answered on 28 Nov, asked again by mistake on 29 Nov, and tonight
  the lead's first answer again proposed leans he had already
  overruled twice (that the report tool is Tend's; that the log
  watcher waits). The notes the lead kept said "ask him before
  building", written before his answers and never corrected.
- New asks were taken as new lanes the same hour; nothing ranked them
  against what was already owed. Five lanes were open tonight.
- A ticket was filed for nearly everything, and filing felt like
  handling. 87 "todo" and 38 "in-review" sit in one folder alone.
- State lived in summaries of a long conversation. Each summary lost
  rulings; the decisions file kept them but nothing reads it back.

## 7. For Upkeep's first day

1. Read the two audits and this file; make one list of what is owed.
2. Normalise the backlog's states to one closed set and one order.
3. Close "in-review" tickets whose work is on main and tried; reopen
   the ones that are not.
4. Sort the 397 unmerged branches: landed under other ids (delete),
   or holding work (a ticket).
5. Move the rules of section 5 into the repository.
6. Then take the paused lanes of section 2 as its first tickets.
