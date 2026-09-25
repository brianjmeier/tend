# Local review of #313's BD-24–26 replay

This is local review evidence for `codex/board-layered-313-on-016@3560196e8`, based on `main@016a51adf65d5a80a9a70a81601cb4f83e7fcc38`, plus the focused repair in this checkout. It is not a publication gate or a current-main replay.

## BD-25 fixture 10

The prior helper's fixture 10 covered 160×570 = 91,200 px². #313's first one-line long label made its drawing 275×344 = 94,600 px², failing the ticket's shrink claim against the helpers it actually replaced. A flowchart rectangle now wraps at 200 px; `fitBoxToText` still grows width for an unbreakable word and height for the wrapped lines. Curved and diamond nodes retain their extra horizontal room. The regenerated fixture and scorecard now give **200×344 = 68,800 px²**, with 21.2% text fill (was 18.4%). Regeneration changed only `10-one-long-label.json`; `scorecard.txt` is the current stored-board table. `10-one-long-label.agent-image.after.png` is a new daemon `boardToImage` rendering, visually inspected for legible two-line text and connected arrows.

The historical before/after image and desk/iPad screenshots under `../2026-09-23-layered-layout/` still show #313 before this repair. Replace the fixture-10 after screenshots on the final integration head before using them as visual acceptance evidence.

## User-authored automatic arrows

The daemon `board.patch` regression adds two user boxes, a blocking box, a user's line, and a user's automatic arrow. It asserts that the arrow takes the clear upper corridor. The test passes with #313's global crossing cost of 80 and failed when the cost was temporarily restored to 40; the source was restored to 80. This proves the policy reaches user-authored automatic arrows through the actual patch path. It does not prove that the higher crossing cost improves every user board. Hand-placed arrow points remain under their existing tests.

## Open criterion and checks

BD-24's generator reproduces only five of the fourteen audit-frozen fixtures when run against the immediate pre-#313 helpers; those helpers had drifted from the version that froze the fixtures. The mismatch is documented in [the earlier review](../2026-09-23-layered-layout/README.md). The current generator deterministically reproduces all fourteen *regenerated* fixtures, but the literal pre-change frozen-fixture acceptance criterion remains unmet. Do not substitute a refreshed baseline for that historical claim.

Focused scorecard, route, flowchart, revision, layered-layout and daemon board-patch tests passed at the final code head: **298 pass, 27 future todos, 0 fail** across seven files. `bun run check-types`, `bun run check-deps`, and `git diff --check` passed. Captures: `/private/tmp/tend-board-313-repair-exact-head-focused.log`, `/private/tmp/tend-board-313-repair-exact-head-types.log`, `/private/tmp/tend-board-313-repair-exact-head-deps.log`. Current-main integration, full local gates, and replacement fixture-10 desk/iPad screenshots remain open.
