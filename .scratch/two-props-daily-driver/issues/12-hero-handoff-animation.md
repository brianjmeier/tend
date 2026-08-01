# 12 — Animated session hand-off in the hero mockup

Type: task
Status: resolved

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

## Answer

Shipped in `7605556b` — the hero mockup of `site/index.html`, CSS, markup and
script all in the one file, no library, no new token.

**What you watch.** `Checkout implementation` starts where it always was, in
Workers, with `checkout-agent` reconciling the payment retry path. Its line
changes first — *done here — passing it to review* — and only then does the card
lift: it tilts a degree and a half, takes the window shadow, and leaves an open
dashed slot behind it while PR Reviewers opens one to receive it. Workers' count
drops to `1 session · devbox over ssh` at that moment, because that is when the
session left. Half a second later it crosses the canvas over about nine tenths
of a second, drawing its path behind it as a single arc in the accent (blue on
paper, amber on dark) — the `.draw` stroke-dashoffset idiom the agent-board
section already uses. It lands in PR Reviewers as the same card: same title,
same agent, same `Running` stamp, briefly ringed, saying *still running — PR
Reviewers has it now*; PR Reviewers becomes `3 sessions` and the floating
session window's breadcrumb changes from `Workers /` to `PR Reviewers /` in
accent for a beat — the proof that the thing that moved is the thing still
running in that terminal. Half a second after that Workers closes over its gap;
the whole thing rests for five seconds, resets quietly, and repeats about every
thirteen seconds.

The reading is transfer of *control*, not a slide: nothing pauses, no state
changes, no stamp is invented — the session runs the entire way across, and the
only things that change are which context holds it and which context is named in
the breadcrumb.

**Reduced motion** and **narrow viewports** both hold the rest state — the page
exactly as ticket 05 left it. That follows the page's own precedent: the
typewriter does not run, the caret does not blink, the board entrance snaps to
its end. The move is still stated in copy in `01 · What it does`, whose three
machine rows (`Workers 2 → 1`, `Checkout implementation → PR Reviewers`,
`PR Reviewers 2 → 3`) now describe exactly the hand-off the hero performs, down
to the same *done here — passing it to review* line.

**Judgment calls inside the loose spec** (none of them decisions; all reported
to Brian):

1. **Which session moves** — `Checkout implementation`, Workers → PR Reviewers,
   because `01 · What it does` already names that exact move, and because the
   floating session window is open on it, which is what lets the breadcrumb
   prove identity across the move.
2. **It loops** rather than playing once, like the hero's typewriter. The reset
   is quiet and slow: no reverse flight, both slots trading places over half a
   second after a five-second hold.
3. **Both ends hold an open dashed slot** while the card is in the air. Without
   it, a collapsed Workers left the drawn trail starting in blank paper, and the
   arrival looked like a card appearing from nowhere.
4. **Counts move with the event, not together**: Workers drops when the card
   leaves, PR Reviewers rises when it lands.
5. **No new state vocabulary.** The stamp stays `Running` throughout — a
   "Moving" or "Handing off" chip would be inventing a product concept on a
   landing page.
6. **The cycle does not run below 881px**, where the columns stack and the
   crossing becomes a long vertical leap past a whole context. Same instinct as
   the margin note, which the page already drops under 1330px.
7. **The `role="img"` label gains its hand-off sentence only when the cycle
   actually starts**, so it never describes motion a visitor is not being shown.
8. Workers' two rows swapped order (`API implementation` first) so the moving
   card is the last row in both contexts — a collapsing slot can then swallow
   its own row gap with one rule.

**One thing worth knowing.** A collapsed slot keeps a 21px scar: with
`box-sizing: border-box`, `min-height: 0` cannot compress a card's padding and
border, so the closed slot gives those up too.

QC captures: `docs/ui-audit-20260801-hero-handoff/` — rest, leaving,
travelling, arrived and settled in both themes, plus reduced motion, 390 wide,
and the whole page. Gates: **8 pass / 0 fail** (`tend/site`); changes are
confined to `site/`, `docs/` and `.scratch/`, so no `src/` gate applies. Three
consecutive cycles leave identical state with no leftover clone, and the page
logs nothing across a cycle, a resize and a narrowing.
