# 16 — The landing shows what a fresh install shows

Type: task
Status: open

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

(pending)
