ID: AFTER-66
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy on a linked machine is not called "not loaded" for a role that machine has

**Why**: The page reads the roles of the machine it is served from. A Tendy that runs on a linked machine, in a role only that machine's folder has, is drawn muted and reads "<Name>, not loaded" (AFTER-46, AFTER-52), although its role is loaded where it runs. Not yet seen with real roles; found in review.

**What**: The page knows each machine's roles, and a Tendy's role is looked up among the roles of the machine it runs on. "Not loaded" is said only when that machine does not list it. This needs the linked machine's roles in the data the page draws from.

**How it is proved**: A test with a garden on a linked machine whose role only that machine lists: its chip, row and card read the role's name in its own look; the same role asked for on this machine reads "not loaded".

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-smalls2-VERDICTS.md`, questions for the owner; `packages/view/src/index.ts` (`roleWordsIn`); FD-R160.

## Comments
2026-11-29: filed from the review of AFTER-52.
2026-11-29: built on brian/night-link. Each machine's roles reach the page as `machineRoles` (a linked machine lists its own in `tendies.listed`), and `roleWordsIn` takes the Tendy and looks its role up among the roles of the machine it runs on. "Not loaded" is said only when that machine does not list the role; a machine no longer linked lists nothing. Tests: the sidebar row, the card on Home and the head chip in `garden-app.test.tsx`, the listing in `listings.test.ts`, both daemons in `compose.test.ts`.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
