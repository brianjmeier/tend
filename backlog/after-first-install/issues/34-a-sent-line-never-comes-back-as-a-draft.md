ID: AFTER-34
Status: done
Landed: 87bfe390d5
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A sent line never comes back as a draft, and a long unbroken line never pushes Send off the edge

**Why**: The fifth look by eye (28 Nov, a scratch daemon on main) found a line already sent from a wide window sitting in the same Tendy's composer when it was opened at phone size: what is kept as the draft was written after the send, or never cleared by it. That line was one long run with no space, and it pushed the ask card, the field and Send in the talk's sheet past the sheet's inner edge (392 px against 364), so Send was cut.

**What**: Once a line is sent, what is kept as that Tendy's draft is empty, whatever the order of the send's steps, and stays empty after a reload and in a second window. A draft, an ask's words or a row holding a long unbroken run wraps or scrolls inside its own box; the field, the ask card and Send stay inside the sheet at every width.

**How it is proved**: A page test: type a line, send it, mount the same Tendy's talk again on the same place: its composer is empty. A test pinning the classes that bound the composer's and the ask card's width, and a look in a real browser at 390 px with a 300-character run.

**Ref**: `apps/app/src/conversation/`, `apps/app/src/composer/`, `apps/app/src/asks/`; `/Users/brianmeier/dev/tend-worktrees/eye5-REPORT.md`, item 3 and "Other things seen".

## Comments
2026-11-28: Fixed and on main, in no install. The draft keeper no longer skips writing the empty draft after a send when a read arrived mid-typing; the asks-and-composer column is bounded and an ask's title can break. Still needs a browser at 390 px. Left: two windows on one Tendy can still race on the draft; an ask option that is one long unbroken run can still overflow its press.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 87bfe390d5.
