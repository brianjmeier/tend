# Installing the Fixers / Reviewers split

A runbook for Brian. Do the steps in order, and stop at the first one that
surprises you. Paths are the devbox's; the Mac's state root is the same
`~/.local/state/tend`.

## 1. Before anything moves

- Pick a moment when no fix, second-pass or review session is mid-turn.
  The PRs rail being off helps too. The retiring station moves a session
  only once it rests, so a quiet station moves everything on its first pass.
- Back up the old station's state and the lease files:
  ```
  cp -Rp ~/.local/state/tend/prs ~/tend-prs-backup-$(date +%F)
  cp -p ~/.local/state/tend/leases/book.json ~/.local/state/tend/leases/keepers.json ~/tend-prs-backup-$(date +%F)/
  ```
  The new stations read `~/.local/state/tend/prs/` and never write there.
  Fixers rewrites the lease book's `prs` holds, rules and gates to
  `fixers`. The retiring station takes the lock keepers it archives out of
  `keepers.json`.
- Note which PRs are held for your Push, and the old lead's monitors
  (`prs/monitors.json`). Read both again afterwards (step 5).

## 2. What the dry run showed

Run on 2026-11-05 against a copy of the devbox's `prs/` and `leases/`,
with the real file writer and the real roster reader:

- Memories 456 → Fixers 254 + Reviewers 202. Assignments 4798 → 4197 + 601.
  Receipts 8170 → 7330 + 840. Run comments 172 → 109 + 63. Both states
  read back through the store's decoder.
- Live roster entries 63 → 58 + 5, all read by the roster reader Workers
  uses. The 782 archived entries stay in `prs/roster.json` as history.
- All 5 lead monitors go to Fixers, among them the #3956 gate on #3905.
  The one lead watch (#3957) goes there too. The first Fixers pass opens
  the Fixers lead if none stands, and that lead takes them over, along with
  the 13 merge rules the old lead set (`setBy` then names the new lead).
- The 7 queued reports are all `reviewed`, and Reviewers files them.
- 19 `prs` lease holds become `fixers`. The old directory was
  byte-identical afterwards. A second boot wrote nothing.

Not carried, by design:
- The old lead's talk-back record. Its counts and owed replies belong to
  the old lead's own conversation.
- The landing ledger, `roster.archived.jsonl`, `prs.rows.json` (rebuilt)
  and pending programs.
- The lease the old lead held as a session (one, on the devbox) still
  names that session.

## 3. Install the new daemon first, on both machines

Build from main after this branch lands, then install
([[brian-builds-from-main-paced]]). Do this before any station changes.
An old daemon refuses Fixers and Reviewers (they declare `agents.seats`).
The retiring station does nothing until both new stations run: no moves,
no archives. Its page says what it is waiting for. Confirm the new build
runs on the Mac and on the devbox, and that phones have the same version.

## 4. One ai-sharing change (on a branch there, landed at once)

Land all of this together, so no machine loads half of it:

- `lib/`, including `lib/pr-station/`, from the tend tree. Run
  `sync-setup`; `sync-setup --check` must come back clean.
- `contexts/fixers`, `contexts/reviewers` and `contexts/prs` (now the
  retiring station). Keep `contexts/prs` until step 7.
- The Workers, Safety, Backlog, Upkeep and Retrospective changes that read
  the new station ids.
- `agent-policy.json`: the `prs` ladder has `"stations": ["prs"]`. Change it
  to `["fixers", "reviewers"]`, or give each its own ladder. Each lead runs
  in its station's `lead` seat on the ladder that `leadLadder` names.
- Settings: `firstLine` (model and thinking level) and `leadLadder` go in
  the setup's workflow settings, not in core. The example uses DeepSeek
  v4.1 flash at `xhigh`. Pi runs `xhigh` as `high` for that model until a
  thinking map is added (see "Open" below).
- Tests that name the old station (`ui-actions-agent-callable`,
  `board-authoring-reach`, `source-collection`, `contexts/leads.test.ts`,
  `pantry/lib/worker-capabilities.ts` action ids): point them at fixers and
  reviewers. Count the known lib-copy drift first
  ([[ai-sharing-lib-copies-diverge]]); the count should be the same after.
  Gate: `TEND_REPO=<tend checkout> bun run scripts/test.ts contexts/fixers
  contexts/reviewers` and `scripts/prs-typecheck.sh`.

On first load, each new station copies its part of `prs/`. It writes
`split-from-prs-v1.json` beside its `prs.json`, and the daemon log has a
line like `[fixers] fixers split from prs: wrote …`. A later boot logs
`… split from prs already; wrote nothing.`

## 5. Check

- Your PRs are on Fixers and everyone else's are on Reviewers.
- The held pushes and the old lead's monitors match what you noted.
  `actions.fixers.listMonitors` from the Fixers lead lists them.
- `prs/` is byte-identical to your backup.

If a station shows "already holds other state", that file stood before
the split. Move it aside and restart. Lists another part of the station
wrote first (roster, cleanup queue, monitors, watches) are merged, not
refused.

## 6. Skill renames, last

Rename `actions.prs.*` to `actions.fixers.*` (your PRs) or
`actions.reviewers.*` (others'). The pr-fix-agent skill must tell a
first-line fixer to commit and file `committed` or `escalate`. Its push
steps no longer apply: Safety refuses any push from a `commits-only`
session, and the station pushes.

Until then, a turn that began before the split can still use the old
names. `actions.prs.report` is queued in `prs/prs.reports.json`, and the
side that holds its session files it. Any other old verb is forwarded, as
the caller, to the side that holds the PR. A verb that only the new
station's own sessions or you may call says so, with its new name.

## What looks odd afterwards (expected)

- The Pull Requests tab is "Pull Requests (retiring)". It holds only
  sessions still mid-turn. Two new tabs appear: Fixers and Reviewers.
- The old `prs-lead` and its lock keepers are archived once they rest,
  never mid-turn. The Fixers lead is new, but it holds the old lead's
  monitors, watches and merge rules. The Reviewers lead starts empty.
- First-line fixers moved from the old station now wear `commits-only`. A
  fix they had already committed goes through a second pass before it is
  pushed.
- A Worker whose ref pointed at a PRs desk now points at Fixers.
- The landing ledger still says `prs` for history from before the split.
- Reviewers' assignment ids start at the old station's next id plus
  1,000,000,000, so the two sides never mint the same id.

## Rollback

The retiring station is gone, so a rollback goes to the build from before
the split (before PR #552), not to the retiring build.

1. Install that daemon and the ai-sharing tree from before the split
   (`contexts/prs` as it was then).
2. Leave `~/.local/state/tend/prs` as it is. The new stations never wrote
   there, so it is the old station's state as it stood at the split. The
   only addition is the reports the retiring station queued in
   `prs/prs.reports.json` while it ran. The old station would file those
   again, even ones Fixers or Reviewers already filed. Before you start the
   old build, remove from that file every id listed in
   `fixers/split-folded-reports.json` and `reviewers/split-folded-reports.json`.
3. Restore `leases/book.json` and `leases/keepers.json` from the backup,
   so the holds name `prs` again and the archived keepers are listed.
   Work the new stations did after the split (pushes, merges, posted
   reviews) stands on GitHub, but the old state does not record it.
4. Move `~/.local/state/tend/fixers` and `~/.local/state/tend/reviewers`
   aside (do not delete them). Then put `people.json` back in a new
   `reviewers/`: it predates the split.
5. Sessions now stand in Fixers and Reviewers, which the old build does
   not have. Move each one you still need to Pull Requests by hand, and
   archive the Fixers and Reviewers leads.

To go forward again after a rollback, leave `fixers/` and `reviewers/`
moved aside, so each station copies the old state as it stands then.
Fixers takes the `prs` name off the lease book on every boot, so holds
the old build took while it ran become Fixers' too. With no retiring
station, nothing moves the old station's sessions: move each to Fixers
or Reviewers by hand once both run.

## When to delete the old station

- `stations/prs/` was removed on 2026-11-05 at Brian's word, the same day
  as the split, instead of after a full working day. On the devbox no
  session stood in it and Fixers or Reviewers had filed every report it
  queued; ai-sharing had already dropped `contexts/prs`, and every skill
  calls `actions.fixers.*` or `actions.reviewers.*`. Old `actions.prs.*`
  verbs are no longer forwarded.
- The split migration stays: on a machine that has not split yet, each new
  station still copies its part of `prs/` on first load, and still files
  any report left in `prs/prs.reports.json` once.
- Delete the old state dir only after one more install. Restore your
  backup somewhere you can read it first, so nothing in Fixers or
  Reviewers still needs a field from it. Each station's marker records
  the files it copied.

## Open, for you to decide

- **The DeepSeek `xhigh` → `max` map.** The one approved paid call (in a
  throwaway Pi dir, with the map added) printed nothing for about 10
  minutes and was stopped. It was most likely waiting on stdin. No map
  was added. Rerun it once with `< /dev/null` if you want `max`.
- **Safety's commits-only memory is in-process.** After a daemon restart,
  a session counts again as soon as one of its calls carries the ref,
  which is every call from a first-line session. A sub-Worker delegated
  before the restart is caught only through its ancestry.
