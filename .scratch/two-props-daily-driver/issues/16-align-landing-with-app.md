# 16 — The landing shows what a fresh install shows

Type: task
Status: resolved

## Question

Same instruction, second half: "make sure the landing page and the app are
aligned so the user does not expect one thing and get another." Two
misalignments: the hero mockup still shows board chips and a board peek while
a fresh install is board-dark (ticket 14), and the hero's controls speak the
sketch language ticket 15 just retired from the app.

## Decisions (Brian, 2026-08-01, question round)

- **Drop board from the hero** (supersedes the earlier keep-the-peek call —
  the default flip is why it was re-asked): no board chips, no peek, no
  "full board ↗". The board keeps its later act on the page, labeled
  experimental/opt-in.

## Spec

- Hero mockup: remove BOARD chips from session rows (including the moving
  card of ticket 12's animation), remove the board peek block; the NEEDS YOU
  attention moment and the red handwritten agent line stay — attention and
  agent voice are not board features.
- Hero controls restyle to mirror ticket 15's app exactly: straight stamps,
  firm buttons; agent scrib lines keep the hand.
- The board's later act (`#write-back`) states plainly that the board ships
  off by default behind Settings → "Shared board (experimental)".
- Ticket 12's hand-off animation must still read after the chip removal;
  re-QC per the 05 recipe into a fresh `docs/ui-audit-<date>/`, both themes.
- `tend/site` suite green (update any assertion pinned to removed hero bits).
- `design-qa.md`: record the refinement — the dynamic language is the agent's
  live voice (and the board when on); context presentation is static and
  prints firm.

## Answer

**Resolved 2026-08-02**, implemented by Fable inline. Site suite 8 pass / 0
fail. QC: `docs/ui-audit-20260802-landing-align/` — light + dark full pages
plus a light frame with the hand-off mid-flight.

- The hero has no board surfaces: all four `board-chip` uses, the
  `board-peek` block and "full board ↗" are gone, with their now-dead CSS
  (`.board-peek`, `.bp-head`, `.bp-body`, `.board-hint`, `.board-chip`,
  `chip-call`). The `bp-item`/`bp-title` styles stay — §04's vignettes use
  them. The `.sess` grid dropped its `peek` row. The attention moment
  survives as the straight NEEDS YOU chip + the agent's red line; the
  hero's screen-reader label was rewritten to describe what is actually
  shown; the page margin note reads *"stuck on a red check — it wrote you
  a note"* (was "…it's all on my board").
- `.stamp` is now byte-for-byte the app's chip recipe (sans 9px/700,
  1px border, radius 4, no rotation); the §04 `ab-stamp` straightened too.
- Ticket 12's mover flies with only its RUNNING chip; timing untouched;
  verified mid-flight in the travel capture.
- §03's sub no longer claims statuses and stamps are drawn by hand — the
  split is *who is speaking*: the app prints, the agent's own words
  handwrite. Its second column is tagged **"Alive — your agent writes it"**.
- §04 adds: *"The board is experimental and ships off by default — one
  switch in Settings (Shared board) turns it on."*
- Kept hand deliberately: the page's narrative margin notes and §04's board
  content — the narrator's hand and the agent's hand, per the redrawn line
  recorded in `design-qa.md` (revision 2026-08-02).
