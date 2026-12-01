ID: AFTER-46
Status: done
Type: task
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A role says what is special about it, and nothing reads its place in a list

**Why**: Brian, 28 Nov, answering how Start a Tendy should order roles (AFTER-22): "let me add as a follow up I'd love you to take than having data.roles.at(-1) be special, is a smell and so easy to miss. We should have better quality code and avoid those arbitrarial positions. If a role is special we should say it when modeling the role, not by the position on a random array." Today the Gardener is known by where it sits: the daemon put it last in the list of roles, a test read the last entry to find it, and its `slot` is the number 0, which `paletteOf` reads as "Home's colours".

**What**: Whatever sets a role apart is said where the role is modelled, as a named fact of the role, and every reader asks for that fact. No reader finds a role by its index in a list, by being first or last, or by a magic value of `slot`. AFTER-22 already stops putting the Gardener last and makes the one test find it by id; this ticket takes what is left: the colours a role wears (today `slot === 0` means Home's) become something the role says, and every other place the builder of AFTER-22 lists under "Where a role's position or slot number carries a meaning" is closed the same way. If the fact has to cross to the app, it is a field with a name on the role's listing, added so that an older build still reads the listing.

**How it is proved**: A search of the tree finds no reader of a role's index, order or `slot` value as a meaning. A test that gives the registry its roles in another order, with a folder role whose id sorts before and after the Gardener's, and sees the same colours, the same lead role and the same Start a Tendy sheet. What an older build sees, in both directions, is written in the report.

**Ref**: `apps/daemon/src/registry/index.ts` (`roleInfos`), `packages/protocol/src/tendies.ts` (`RoleInfo`), `packages/view/src/index.ts` (`paletteOf`), `roles/gardener/index.ts`; the list in `/Users/brianmeier/dev/tend-worktrees/ag-settings-REPORT.md`, "Review fixes (lead session)"; FD-R148.

## Comments
2026-11-28: filed from Brian's answer on AFTER-22. Built after AFTER-22 is on main.
2026-11-28: AFTER-22 is built: the Gardener sits by id among Tend's own roles, the one test finds it by id, and Start a Tendy no longer preselects the first role. What still reads a position or a magic number, from that build's report: `paletteOf` in `packages/view/src/index.ts` and its callers in `asks.ts` and `fill.ts` (slot 0 means Home's colours); `roleInfos` in `apps/daemon/src/registry/index.ts` makes every other slot from the role's place among all roles sorted by id, so a folder role whose id sorts early shifts a shipped role's colour; `RoleInfo.slot` on the wire and the fixtures that number slots by hand; `toolkitsPicked`, whose order follows the roles' order; and Start a Tendy's default, which is the constant `BUILDER` in `packages/protocol/src/tendies.ts` where the role should say it of itself.
2026-11-29: built on brian/night-rolefacts. Every role says `palette` ("home", or "role-1" to "role-6") and `offeredFirst` where it is defined; the listing carries both and no longer a `slot`. Shipped roles keep their colours (pinned by a registry test, also beside a folder whose roles sort before, between and after them); Start a Tendy preselects the one pickable role offered first, else "Choose a role"; `paletteOf` and `BUILDER` are gone. A listing from an older build is read with the colours it drew and no role offered first; an older build refuses this one, as it did any new field. A folder role written before is refused in words naming the field to add. `toolkitsPicked` keeps its order, which nobody reads as a meaning.
2026-11-29: review fixes on brian/night-rolefacts. The reader of an older build's listing is gone (no listing crosses builds: the phone's wire mark, the desktop's builds gate, linked machines send no roles); the palettes are one list. A Tendy whose role is not listed wears the kit's quiet look ("unlisted"), not Home's. Two roles offered first get a "Loaded, but" note on your folder. A role file written before is refused once, naming both fields with a line for each.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
