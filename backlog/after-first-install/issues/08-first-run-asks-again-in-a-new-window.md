ID: AFTER-08
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [After the first install](../spec.md)

# First run asks about programs again in every new window until one is added

**Why**: Seen in the walk through of 27 November: with Home running and no program added, a window with fresh storage shows "Which programs should Tendies use?" and the Safety question again, though both were answered once.

**What**: What was answered is remembered by Home, not by the window: once the person went past the two questions they are not asked again on that Home.

**How it is proved**: A test through the page: answer both, open a second window with empty storage, Home shows.

**Ref**: The first-run screens under `apps/app/src`.

## Comments
- 2026-11-28: built on brian/night-home. A Home whose Safety was chosen (first run's last step writes it) opens on its board in every window; a Home whose Safety was never chosen still asks. Limit: tendies.startHome also writes Safety, so a Home started but not yet answered opens on its board in another window.
