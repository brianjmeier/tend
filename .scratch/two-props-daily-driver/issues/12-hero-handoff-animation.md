# 12 — Animated session hand-off in the hero mockup

Type: task
Status: open

## Question

Show a session *moving* between contexts as motion, not only copy: an animated
hand-off inside the landing's hero mockup (a session card leaving one context
region and arriving in another), so the page's central claim — sessions move
between them — is something you watch happen.

## Spec (loose — this is landing polish, decided by Brian 2026-08-01)

- Lives in `tend/site/index.html`'s hero mockup (the faux app window). The
  movement card in `01 · What it does` keeps its machine rows; this is the
  bigger, watchable version.
- Same craft rules as ticket 05: work within the existing single-file
  structure, design tokens, and animation idioms (the hero already runs a
  typewriter cycle on one scrib line); both themes; no external libraries.
- Honest motion: the card should read as *transfer of control* (leave, travel,
  arrive — maybe the agent's line updates on arrival), not decorative sliding.
- Respect `prefers-reduced-motion` (the page's existing animations set the
  pattern — check).
- QC per the 05 recipe: local server + Playwright full-page captures, both
  themes, into a fresh `docs/ui-audit-<date>-hero-handoff/`.

Unordered relative to 10/11 — any session can take it after they land.
