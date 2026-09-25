# Local review of #313's BD-24–26 replay

The focused repair was first reviewed on `codex/board-layered-313-on-016`, based on `main@016a51adf65d5a80a9a70a81601cb4f83e7fcc38`. The sixteen commits have since been replayed linearly without conflicts onto `main@3f3ad6ae5bf2eae497b0971ea80bff1d78c4c16e` in local branch `codex/board313-after-384`. No PR has been published.

## BD-25 fixture 10

The prior helper's fixture 10 covered 160×570 = 91,200 px². #313's first one-line long label made its drawing 275×344 = 94,600 px², failing the ticket's shrink claim against the helpers it actually replaced. A flowchart rectangle now wraps at 200 px; `fitBoxToText` still grows width for an unbreakable word and height for the wrapped lines. Curved and diamond nodes retain their extra horizontal room. The regenerated fixture and scorecard now give **200×344 = 68,800 px²**, with 21.2% text fill (was 18.4%). Regeneration changed only `10-one-long-label.json`; `scorecard.txt` is the current stored-board table. `10-one-long-label.agent-image.after.png` is a new daemon `boardToImage` rendering, visually inspected for legible two-line text and connected arrows.

The historical before/after images under `../2026-09-23-layered-layout/` still show #313 before this repair. This folder's `10-one-long-label.after.desk.png` and `10-one-long-label.after.ipad-land.png` are new screenshots from the current-main replay's production visual harness, after **Fit the drawing**. The `fixture10-review` scenario checks the two painted lines and all fixture shapes, and passed on both profiles. I inspected the screenshots for legible text and connected arrows. The production capture is `/private/tmp/tend-board313-current-fixture10-prod-visual.log`.

## User-authored automatic arrows

The daemon `board.patch` regression adds two user boxes, a blocking box, a user's line, and a user's automatic arrow. It asserts that the arrow takes the clear upper corridor. The test passes with #313's global crossing cost of 80 and failed when the cost was temporarily restored to 40; the source was restored to 80. This proves the policy reaches user-authored automatic arrows through the actual patch path. It does not prove that the higher crossing cost improves every user board. Hand-placed arrow points remain under their existing tests.

## BD-24 criterion and checks

Brian chose the immediate pre-#313 helper output as the generator criterion on
2026-09-25. The generator reproduced all fourteen boards from that helper;
the current generator deterministically reproduces all fourteen regenerated
fixtures. The [all-fourteen comparison](./baseline-choice.md) records the nine
geometry changes that occurred before #313 and the accepted baseline. The
audit-frozen files remain separate historical evidence. The score regression
test now uses the immediate-pre snapshot and explicitly assigns its ten worse
cells to BD-28, BD-29, and BD-38.

The original focused repair passed **298 pass, 27 future todos, 0 fail** across seven files. `bun run check-types`, `bun run check-deps`, and `git diff --check` passed. Captures: `/private/tmp/tend-board-313-repair-exact-head-focused.log`, `/private/tmp/tend-board-313-repair-exact-head-types.log`, `/private/tmp/tend-board-313-repair-exact-head-deps.log`. [Current-main replay proof](./current-main-replay.md) records the wider local tests, builds and visual capture. The accepted baseline test passes with **179 pass, 27 future todos, 0 fail** across the scorecard and generator test files.
