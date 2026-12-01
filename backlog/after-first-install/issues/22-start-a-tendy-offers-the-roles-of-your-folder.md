ID: AFTER-22
Status: done
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# Start a Tendy offers the roles of your folder

**Why**: The Start a Tendy sheet offers Builder, Fixer and Gardener only. A role from the person's own folder, shown as loaded in Settings › Machines, can be started only by a Tendy with `garden.start`, never by the person.

**What**: The sheet lists every role that is loaded, Tend's own first, then the folder's, each by its name.

**How it is proved**: A page test with one folder role loaded: the sheet offers it, and Start sends that role.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, "Other things that looked wrong"; `apps/app/src/spawn/`.

## Comments
2026-11-28: built as the review's option B, with no new field on the wire: the daemon touches its changes whenever the code is loaded again (`apps/daemon/src/compose.ts`), so a role placed in your folder after start is in the app's next listing, and `roleInfos` (`apps/daemon/src/registry/index.ts`) lists Tend's own roles by id, then your folder's by id, then the Gardener. Proved through the daemon's data stream in `apps/daemon/src/compose.test.ts` and by a page test in `apps/app/src/garden-app.test.tsx` that Start a Tendy offers that order and starts a role of your folder.
2026-11-28: the owner ruled the order: "I lean to Option B 2a. And let me add as a follow up I'd love you to take than having data.roles.at(-1) be special, is a smell and so easy to miss. We should have better quality code and avoid those arbitrarial positions. If a role is special we should say it when modeling the role, not by the position on a random array." So `roleInfos` lists Tend's own roles by id with the Gardener among them, then your folder's by id; every slot stays as it was; nothing finds a role by its place any more, and Start a Tendy chooses the Builder by its id (`BUILDER` beside `GARDENER` in `packages/protocol/src/tendies.ts`), or nothing when no Builder is offered. Slot and `paletteOf` are the follow-up.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
