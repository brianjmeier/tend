# Installing the Fixers / Reviewers split

A runbook for Brian. Nothing here was run by the build. Do the steps in order.
Stop at the first one that surprises you.

## 1. Before anything moves

- Wait until no fix, second-pass or review session is mid-turn. Prefer a
  moment with the PRs rail off: the retiring station only moves resting
  sessions, so a quiet station moves everything on its first pass.
- Back up the old station's state directory, the whole of it:
  `cp -Rp ~/.local/state/tend/stations/prs ~/tend-prs-backup-$(date +%F)` (use the
  path your setup's `statePath` points at; the new stations read
  `<state root>/prs/prs.json`, a sibling of their own directories). Also copy
  the lease book (`leaseBookPath`); Fixers rewrites the old station's holds
  to itself.
- Note which PRs are held for your Push. A held fix keeps its prepared
  push in Fixers, but read the list before and after.

## 2. Dry run on a copy (devbox first)

The split has only been run against fixture state. On the devbox:

1. Copy the old station's state dir and the lease book into a throwaway
   state root.
2. Start an isolated daemon on that root
   ([[tend-mobile-emulator-route]] has the recipe). Never use the installed app.
3. Load `stations/fixers` and `stations/reviewers`. Each writes
   `split-from-prs-v1.json` beside its `prs.json` and logs what it wrote.
4. Check that the PRs authored by you are in Fixers and everyone else's are
   in Reviewers, and that the old dir is byte-identical to the copy you
   started from.
5. Restart once. Both stations must report `already` and write nothing.

If a station refuses with "already holds other state", a directory of
that name existed before the split. Move it aside and restart.

## 3. ai-sharing (on a branch there)

- **Sync and contexts.** Run `sync-setup`, then bring
  `contexts/fixers`, `contexts/reviewers` and `contexts/prs` (now the
  retiring station) in from the tend tree. Keep `contexts/prs`
  until step 6. `sync-setup --check` must come back clean.
- **Settings.** Set `firstLine` (model and thinking level) and `leadLadder`
  in the setup's workflow settings, not in core. The example uses DeepSeek
  v4.1 flash at `xhigh`. Pi runs `xhigh` as `high` for that model until a
  thinking map is added (see "Open" below).
- **Agent policy.** The `prs` ladder in `agent-policy.json` has
  `"stations": ["prs"]`. Change it to `["fixers", "reviewers"]`, or give
  each its own ladder. Each lead runs in its station's `lead` seat on
  the ladder that `leadLadder` names.
- **Tests that name the old station** (`ui-actions-agent-callable`,
  `board-authoring-reach`, `source-collection`, `contexts/leads.test.ts`,
  `pantry/lib/worker-capabilities.ts` action ids). Point them at fixers
  and reviewers. Before you start, count the known lib-copy drift
  ([[ai-sharing-lib-copies-diverge]]). Gate:
  `TEND_REPO=<tend checkout> bun run scripts/test.ts contexts/fixers contexts/reviewers`
  and `scripts/prs-typecheck.sh`. The drift count should be the same
  before and after.
- **Skills and the pr-fix-agent note.** Rename `actions.prs.*` to
  `actions.fixers.*` (your PRs) or `actions.reviewers.*` (others').
  The pr-fix-agent skill must tell a first-line fixer to commit and file
  `committed` or `escalate`. Its push steps no longer apply: Safety
  refuses any push from a `commits-only` session, and the station pushes.

## 4. Install

Build from main after this branch lands, then install
([[brian-builds-from-main-paced]]). Phones need the same version.

## 5. What looks odd afterwards (expected)

- The **Pull Requests tab is "Pull Requests (retiring)"**. It holds only
  sessions still mid-turn. Two new tabs appear: **Fixers** and
  **Reviewers**.
- **Both leads start empty.** The old `prs-lead` and its lock keepers
  are archived, not moved. The new leads spawn into their seats with no
  history.
- First-line fixers moved from the old station now wear `commits-only`.
  A fix they had already committed goes through a second pass before it
  is pushed.
- A Worker whose ref pointed at a PRs desk now points at Fixers.
- The ledger, roster and monitors still say `prs` for history from
  before the split. They were not migrated.
- An agent that calls `actions.prs.progress` is told the new names.
  `actions.prs.report` from a turn begun before the split is still
  delivered to the right side.

## 6. When to delete the old station

- **Delete `stations/prs/` (and `contexts/prs`)** once the retiring tab
  has been empty through a full working day. That means no session is
  left and no report has come in through `actions.prs.report`.
- **Delete the old state dir** only after one more install. Restore
  your backup somewhere you can read it first, so nothing in Fixers or
  Reviewers still needs a field from it. Each station's marker records
  the files it copied.

## Open, for you to decide

- **The DeepSeek `xhigh` → `max` map.** The one approved paid call (in a
  throwaway Pi dir, with the map added) printed nothing for about 10 minutes and
  was stopped, most likely because it waited on stdin. No map was added.
  Rerun once with `< /dev/null` if you want `max`.
- **Safety's commits-only memory is in-process.** After a daemon
  restart, a session counts again as soon as one of its calls carries
  the ref, which is every call from a first-line session. A sub-Worker
  delegated before the restart is caught only through its ancestry.
