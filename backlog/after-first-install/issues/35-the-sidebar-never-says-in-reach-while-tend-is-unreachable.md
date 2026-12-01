ID: AFTER-35
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# The sidebar never says a machine is in reach while Tend itself is unreachable

**Why**: The fifth look by eye (28 Nov) stopped the daemon with the page open. The banner said "Tend has not been reachable since 3:29 PM" and, under it, the sidebar's foot still said "Home's machine in reach": two lines on one screen that cannot both be true.

**What**: While the page has no link to its daemon, the sidebar's line about Home's machine says so (or shows nothing), from the same fact the banner reads. It returns to "in reach" when the link does.

**How it is proved**: A page test: break the client's link; the sidebar's foot no longer says "in reach"; restore it; it does again.

**Ref**: `apps/app/src/shipped/frame.ts` and the part that draws the sidebar's foot; `/Users/brianmeier/dev/tend-worktrees/eye5-REPORT.md`, "Other things seen", shot 42.

## Comments
2026-11-28: **Built** on brian/night-smalls3: `frameFor` (`apps/app/src/shipped/frame.ts`) takes whether the page reaches Tend, read from the same `lost` the banner reads in `garden-app.tsx`, and leaves `Machines("line")` out of the sidebar's foot while it does not; the line comes back with the link. Proved by a page test in `garden-app.test.tsx` and a frame test.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
