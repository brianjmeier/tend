ID: FRAME-11
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# The frame names Jump once

**Why**: To show Jump in the sidebar when it is open and in a slim band when it is hidden, the frame's description names Jump twice and CSS shows one. The sidebar also stretches the Jump press by reaching into its markup. Both were accepted on 27 November to get to an install.

**What**: One Jump in the description, placed by the shell; the Jump part has a look that fills its row, so the sidebar styles no markup it does not own.

**How it is proved**: The frame tests of 27 November pass with one `Jump` in the description.

**Ref**: `apps/app/src/frame/frame.ts`, `apps/app/src/descriptions/parts/sidebar/sidebar.tsx` (`JUMP_ROW`).

## Comments
2026-11-28: built on brian/night-waits: the frame names Jump once, in its Sidebar, which also draws it beside the unfold press in the top band; Jump fills its row by its own look and the sidebar reaches into no markup of it.
