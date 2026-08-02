# UI audit — ticket 15, the app prints firm

Captured 2026-08-02 off the visual harness (`bun run dev` →
`/visual.html?state=…`), 1440×1000, full page.

What changed, visible in these frames:

- **Margin notes** (context status: "both waiting on CI", "Ready for
  review", "cutting 2.4") print firm small sans with their tone color —
  `status-dark`, `presented-*`.
- **Stamps** (RUNNING, NEEDS YOU) are straight bordered chips: no rotation,
  no worn-edge mask — `status-dark`, `intake-light`.
- **Buttons** ("Review next", "Start a review", "Cut it") are real buttons:
  firm border, accent, hover wash; the freehand SVG frame is gone —
  `presented-*`.
- **Field labels and checkboxes** print firm; the checkbox is a clean
  rounded square — `presented-*` (Release Crew).
- **Glance strips** print by default; only elements stamped
  `author: "agent"` keep the hand — PR Medics in `presented-dark` shows
  both: the agent's line handwrites, the mono receipt prints.
- **What kept the hand:** the agent's own session line ("Reconciling the
  payment retry path", "waiting on a review") and the wordmark.

Not captured: the unreachable (NOT RUNNING) stamp — same chip recipe as
RUNNING, verified by the App tests; and the interactive board surface,
which is unchanged (drawn marks keep their authorship texture).
