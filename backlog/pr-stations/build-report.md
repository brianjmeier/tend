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

## Simplify pass

One pass over the split, quality only. Commits: `85e965720` (daemon walk
resolver), `21a3836d7` (engine maps, entries, readers, kept files), `68b0eff86`
(style scan), `ad37fd414` (wording, registry, retiring, Safety, Backlog),
`6e7f813d4` (test:ui caught the PR view graph reaching `tend` values and
`node:path` through the store; fixed), and this report.

| # | Fix | Outcome |
|---|---|---|
| 1 | One lane-to-side map | Done. `sideOfLane` comes from the sides' own lanes and is used by the migration (routes, sessions, run comments) and the retiring station. A brief names the station it runs on (`io.station`), and so does the rebrief. `held-reply` now goes to Reviewers everywhere; the copies used to disagree (decisions log). A test pins it. Skipped: `memory.ts` `SIDE_OF_LANE`, which is another map (author or reviewer worker on one PR; self-review is a reviewer's lane on Fixers). |
| 2 | One entry and view | Done. `prStationOf(side, setup, environment)` in `lib/pr-station/entry.ts`; both `tend.station.ts` are one call and both `tend.view.tsx` one re-export. The session desk lives in `region.tsx`. `firstLine` passes once (`PrStationSettings` takes only `leadLadder` from the choices). `views-build`, `source-collection` and `test:ui` pass. |
| 3 | Reader adapters | Done. One adapter per `side.read` owns read, readAt, pace, quicken, the tick hook, the seed and its path. Reviewers re-reads the published file only when its stat (mtime, size) changes, through a new `Io.fileStamp`. Fixers compares the read itself instead of re-stringifying it. `Settings.fixersStatePath` is gone. The adapter derives the path with `siblingStatePath`, a plain string function in `lib/prs-state-path.ts`, not in `prs-settings.ts`: that module and `node:path` would pull `tend` values and a builtin into the view graph. Skipped: a required `Source.readAt`, because a source that reads for itself gets its readAt from the lane store's own monotonic stamp, which no source can supply. |
| 4 | One state-path function | Done. `prsStatePath` is exported and used by the retiring entry and the split's `from`. `readOldState` reads through `mailboxFiles.read`, so only a missing file means "no old state". `station.ts:181` (the mailbox) still derives from `settings.statePath`, which is already `prsStatePath`'s value. |
| 5 | Seats in the daemon | Partly. `walkOf` in `agent-policy.ts` serves `fallbackOf`, `ladderOf` and `resolveStationLaunch`. `seatOfRun` reads the run's kind instead of peeking for the key. A `walkOf` test was added, but no drift was found to fail on the old code: `fallbackOf` and `ladderOf` already agreed, the SDK's `landing()` input has no seat, and the spawn landing already passes its seat. Skipped: `seat: string \| null` on the run record, because it is a stored optional field that every run constructor and the encoder would carry. Also skipped: a hosting `seatOf`/`seatsOf` swap, because callers still need the station's own fence and it simplified nothing. |
| 6 | Second-pass reuse | Done. `routeOf`/`receiptsOn` live in `routes.ts`, shared by policy and the second pass. Importing them from `policy.ts` would be a cycle: policy builds `OWED` from `secondPassObligations` when the module loads. `SecondPassHandoff` is `Committed \| Escalated` and is stored directly. `COMMIT_SHA` is one constant, used in 5 places. Skipped: a typed ledger flag. It needs a new field on the shared `Landing`/handled outcome (21 production and 19 test constructors, plus persisted memory). The `records` hook stays, keyed on the exported `SECOND_PASS_WHY`. |
| 7 | One serializing helper | Done. `serially` replaces all 11 tail sites, and `keptMapFile` holds second passes and bot rounds. |
| 8 | UI capability on the draw | Done. `offersReviewerRule` is resolved once from the side's actions. |
| 9 | Wording from the side | Done, with one limit. Lease targets use the lease station's id (`askLeaseCall`, the wake, stop and kept words, `leasePushRefusal`, `leases.ts`, the lead skill), and the stale `to: "prs"` is fixed. The desk's target takes the station view's id and title, and the `[prs]` prefixes in `leases.ts` and `readLastRead` now name the station. The limit: a station holder carries only its id, so the words read "the fixers station" rather than a title, and "fixers" no longer reads as "Pull Requests". Two module-level errors in `pr-leases.ts` keep the general name because no station is at hand there. |
| 10 | One PR-sides registry | Done. `PR_SIDES` feeds Safety (`PR_STATIONS`, `LEAD_REF_OF_STATION`), `published-prs` and `profile-workers`, with no new cycle and `check-deps` clean. Workers reads its three rosters with `Promise.all`; its named rosters stay because `isComing` also reads the Fixers roster. |
| 11 | Retiring station | Done, except one part. It reuses `isLockKeeper` and matches the old lead with `isSameRef(leadRefOf("prs-lead"))`. It returns early with no sessions and parses the old file once per pass. The two mailboxes are built at module scope. Skipped: moving `retargetedFromPrs` into `retirePass`. The retiring station sees only its own sessions, and the refs it rewrites belong to Workers' sessions. |
| 12 | Split migration | Done. `splitFromPrs` returns `void` and the tests assert on files. One `isOldStationHold` predicate. |
| 13 | Test-only code | Partly. `NO_BOT_ROUNDS` moved to `testing/world.ts`. Skipped: `explain` on the side's lanes, because `explainPr` keys every lane by name and throws on one it lacks, so the explanation's shape would change. Also skipped: `view.ts` `laneNamed`, because the pending headline comes from a static situation table that gets only `(pr, me)`. So `ALL_LANES` and the old `lanes` array stay in production. |
| 14 | No `continue` | Done in `bot-rounds.ts` and `tellLeadOfPausedFixers`. The author check is gone because the source already filters by `side.owns`, and another author's PR has no fix rounds to pause. |
| 15 | Cheaper refreshes | Done. `withParents` builds only owned PRs plus their parent chain, while parents still link over all facts. `refreshBotRounds` does one `amendAll` that keeps unchanged subjects by identity, and skips a side with no fix lane. |
| 16 | Style scan | Done. The scan takes an `admits` predicate before `readFile`. The lib directory's realpath is resolved once and matched by prefix. The station's directory and the shared UI root are still scanned whole. |
| 17 | Lead page board read | Skipped. Reading an absent board by id is refused with words only (no code), so keeping "absent = missing" would mean matching prose. |
| 18 | Safety's hot path | Partly. Quoted words are matched newest page first and the read stops at the first match. It falls back to the `maxPages` read only when nothing matched. `lib/text` `oneLine`/`clip` replace the local helper, so truncations now end in "…". The ancestor walk runs only for pushes, and only when someone is remembered. Skipped: `worker-ancestry` `ancestorsOf`, because it walks roster supervisor links with a depth cap, not Safety's cycle-checked parent map. Also skipped: dropping ids of gone sessions, because a remembered fixer that left would let its live sub-Worker push. |
| 19 | Backlog read | Done. `readBothPrs` runs once per pass. |

### Gates after the pass

| Gate | Result | Build report |
|---|---|---|
| `test:examples` | 5052 pass, 5 skip, 0 fail | 5051 (+1, the held-reply test) |
| g-seat | 2035 pass, 0 fail | 2034 (+1, the `walkOf` test) |
| g-visual (+ `fixers-reviewers.test.ts`) | 38 pass, 0 fail | 38 |
| `test:ui` | 3810: 3809 pass, 1 flaky that passed on its rerun (`board-proof.test.ts` sampler timing) | 3810 |
| g-agents | 73 pass, 0 fail | 72 (+1, the `walkOf` test) |
| g-tooling | 128 pass, 0 fail | 128 |
| `check-types:core` / `:ui` / `:examples`, `check-deps`, `check-station-rules` | clean | clean |

One g-seat run failed two `agent-accounts.test.ts` sign-in cases at the 5 s timeout. They ran straight after `test:examples`, and passed alone (74/74) and in a full g-seat rerun.
