# Fixers / Reviewers split: build report

Branch `feat/fixers-reviewers-split`. Built alone, in plan order, with Brian's
rulings over the plan. Nothing pushed, installed, released or merged.

## Commits per slice

| Slice | Commits |
|---|---|
| Plan and clean-up | `4c5608b27` delete the old Babysitters/Reviewers stations · `219c22842` the plan |
| P (bring in what is live) | `b7bdedc18` bot-round stop · `ad31cb797` Safety confirms Brian's lead-chat words · `7c30b905f` a station's page on a lead creates its board |
| A1 | `574321d85` engine moved to `lib/pr-station` · `b29546f13` the station sheet scans only imported lib modules |
| A2 | `854784169` one engine takes a `PrSide` |
| A3 | `c91eaa753` Reviewers reads the read Fixers publishes |
| A4 | `334697fe7` two stations, renamed fully |
| A5 | `7e15395d6` each page shows its own switch and lead |
| B1 | `90aeab704` a station may declare seats |
| B2 | `e9c0f581f` a session in a seat runs under that seat's fence and ladder |
| B3 | `9e853b69b` each side spawns its lead into a `lead` seat |
| C1 | `c6af259a0` `committed` / `escalate`; a commits-only session cannot report a push |
| C2 | `940d6e9ac` the second pass; the station pushes |
| C3 | `e522adee2` Safety refuses commits-only pushes and their sub-Workers' |
| C4 | `00c87d804` held thread replies, posted after the push |
| C5 | `7aa173bbc` the first-line launch on `firstLine` |
| D | `ba6774c5a` a review's per-PR model seam |
| E1 | `ebaca05e5` each station copies its part of the old state once |
| E2 | `0c651ee75` the retiring `prs` station |
| E3 | `09cac753e` ADR, glossary, station-rules recipes, `install.md` |
| E4 | `d10dbf5ce` end-to-end acceptance test |
| Finish | `1c93a43c7` and the next commit: `test:ui` caught the PR view graph reaching `tend` values through `commits-only` (from C3); `wearing` moved to `same-ref.ts` |

## Final gates (on the last code commit)

| Gate | Result |
|---|---|
| `test:examples` (g-wide) | 5051 pass, 5 skip, 0 fail, 319 files |
| g-seat | 2034 pass, 0 fail |
| g-visual (+ `fixers-reviewers.test.ts`) | 38 pass, 0 fail |
| `test:ui` | 3810 pass, 0 fail |
| `check-types:core` / `:ui` / `:examples` | 0 errors each |
| g-deps (`check-deps`) | clean |
| g-rules (`check-station-rules`) | clean |
| g-tooling | 128 pass, 0 fail |
| g-agents | 72 pass, 0 fail |
| Safety station | 3044 pass, 0 fail |

**Still failing: none.** Earlier flakes: `provider-setup.test.ts`'s C3 case
once, and an unnamed g-visual case once after g-wide (both passed alone and
on the final run). `supabase-shim.test.ts`'s real-process timeout was given a
30 s budget in E2.

## The DeepSeek call (C5)

It was the one approved paid call, run in a throwaway Pi directory holding
only a copied `models.json` with `xhigh` mapped to `max`. `~/.pi` was not
touched. The call printed nothing on stdout or stderr for about 10 minutes
and was stopped. The directory was deleted. The likely cause is that Pi
waited on stdin, because the call had no `< /dev/null`. No second call was
made, so it is not known whether DeepSeek accepts `max`. No map was added:
`firstLine` stays `xhigh`, which Pi runs as `high` for that model.

## Not verifiable without a live install

- A booted daemon running both stations together. E4 instead builds and loads
  the three real entries in one child process and runs both sides through the
  station fixture over one state root.
- Manual QA on an isolated daemon, and screenshots of the two pages.
- The split on a copy of real devbox state (`install.md` §2).
- Moving real sessions from the retiring station, and seat spawns under the
  real agent policy.
- ai-sharing: contexts, settings, the policy ladder's `stations`, renames of
  tests and skills, and its gate (`scripts/test.ts`, `prs-typecheck.sh`).
  ai-sharing was read-only, so these steps are listed in `install.md`.

## Decisions log, in short (`decisions-during-build.md` has every line)

- **Rename and shape.** Every `prs` id was renamed except the state file names
  inside each station's own directory. `UNSPLIT` is named `fixers`, so the
  old suites read as one station. Each side owns its lead's skill.
  `leadLadder` stays off `WorkflowSettings`.
- **The fix flow.**
  - `commits-only` is put on in one place (`startWorker`, for the fix and
    second-pass lanes).
  - An adopted Worker wears it. `depart` / to-workers takes it off.
  - Agents cannot rename their own refs. Two layers refuse it, and both
    were proven by mutation.
  - A failed station push on a commits-only fixer fails the Push press. The
    fixer is never told to push.
  - The second pass runs before fix under capacity. It settles through the
    existing fix flow and leases to the head the first line worked on.
  - Thread replies are required on `second-pass` and posted only after the
    push lands.
- **Safety.** It remembers which sessions wear the ref in memory only. Pushes
  it cannot see as pushes (`gh api` ref writes, scripts) are named as a
  shortcut in its README.
- **Settings.** `firstLine` is required on the lib's `Settings`. Workers and
  materialize pass `null`.
- **Migration.**
  - Covered: memories, switch, assignments, receipts, generations, the
    mailbox, run comments, Fixers' whole files and the lease book.
  - Not migrated: the ledger, roster and monitors, which keep `prs` as
    history.
  - A mailbox entry no memory names goes to Fixers.
- **Retiring station.** It archives the old lead and lock keepers, moves
  resting sessions to their side, and forwards in-flight reports. Workers
  retargets `prs` desk refs to Fixers.
- **E4 fixture.** A state file that already exists is kept, and minted
  session ids skip ones already on the board.

## For Brian to decide

1. Rerun the DeepSeek `max` check with `< /dev/null`, or leave `xhigh` (runs as `high`).
2. The split dry run on a copy of devbox state, before installing.
3. Whether the ledger, roster and monitors should be migrated, or keep `prs` as history.
4. Whether Safety should detect `gh api` ref writes and scripted pushes.
5. Whether Safety's commits-only memory should survive a daemon restart. Today, after a restart, a sub-Worker delegated earlier is caught only through its ancestry.
