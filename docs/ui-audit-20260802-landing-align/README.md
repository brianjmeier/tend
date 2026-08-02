# UI audit — ticket 16, the landing shows what a fresh install shows

Captured 2026-08-02 off a local static server, 1440 viewport; light + dark
full pages plus one light frame with the hand-off mid-flight.

- **The hero has no board surfaces**: no board chips, no board peek, no
  "full board ↗". The attention moment survives as the straight NEEDS YOU
  chip plus the agent's red handwritten line; the page's margin note now
  reads "stuck on a red check — it wrote you a note".
- **Hero chrome mirrors the app after ticket 15**: stamps are the same
  straight sans chips the app prints; agent scrib lines keep the hand.
- **The mover** (ticket 12's animation) carries only its RUNNING chip —
  `landing-travel-light.png` catches it mid-flight; timing untouched.
- **§03 copy tells the redrawn line**: the app prints, the agent's own words
  handwrite. **§04 discloses the board**: experimental, off by default,
  Settings → Shared board.
- §04's board figure draws on scroll; the full-page capture catches it
  pre-entrance (viewport-resize artifact known since ticket 12), not a
  regression.

Site suite: 8 pass / 0 fail.
