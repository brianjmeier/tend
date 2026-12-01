ID: AFTER-72
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# Every kit field shows where the focus is

**Why**: The kit's fields (`packages/kit` `field.ts`, the `FIELD` class every input in Settings and the sheets uses) name `outline-none` beside the focus-ring token, and in Tailwind 4 that draws no ring. A person who moves by keyboard cannot see which field has the focus. Found while fixing the same cause on the rename field and the long-text field (AFTER-71).

**What**: Every kit field draws the app's one focus ring when it has the keyboard's focus, by the one token, in light and dark. One place fixes it for all of them.

**How it is proved**: A test on a kit field reads the ring's class with `outline-none` gone; the layout bed (AFTER-61) reads a focused Settings field's outline in the real web view and finds it drawn.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-nits-REPORT.md`, "Review fixes", item 4.

## Comments
2026-11-29: filed from the review fixes of the small defects.
2026-11-29: built (FD-R173): every field of the kit and seven beside it draw the one focus ring: the kit's field, the press card, the secret field, the Start sheet's two fields, and the account, ask, Settings row, linked machine and relay fields. Tested per field on its class; the layout bed reads the Start sheet's Name field in the real web view and finds the outline its ring draws with (a focused outline cannot be read there: the bed's window never holds the focus). Eight borderless fields that sit in a box of their own still show no mark: AFTER-76 holds them. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
