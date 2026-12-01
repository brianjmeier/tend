ID: AFTER-42
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# The repository picker offers Tendies' worktrees as repositories

**Why**: The picker's list "Known on this machine" holds every folder the daemon knows as a git checkout, and that includes the worktrees Tend itself made for Tendies (`…/worktrees/t-3ace…`). Picking one makes a garden's repository a folder that another Tendy works in and that goes away when that Tendy is archived. Seen in both looks at the head strip on 28 Nov.

**What**: The list never offers a folder under the daemon's own worktrees folder. The daemon knows which folders it made, so the list is filtered where it is built, not in the picker. Typing or browsing to such a folder by hand is unchanged.

**How it is proved**: A daemon test through its served interface: with a Tendy that has a worktree, the list of known repositories holds the repository and not the worktree.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye7-REPORT.md` item 5b ("Still there"); the list is built in `apps/daemon/src/machines/shown.ts`.

## Comments
2026-11-28: filed from the second look at the head strip; left out of FRAME-26 on purpose (the list is the daemon's).
2026-11-28: filtered any path under `composition.worktrees` out of `knownFoldersOf` in `apps/daemon/src/folders/index.ts` (wired in `apps/daemon/src/compose.ts`), leaving manual browsing under the worktrees folder unchanged; proved via `folders.list` in `apps/daemon/src/compose.test.ts` and `apps/daemon/src/folders/index.test.ts`.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
