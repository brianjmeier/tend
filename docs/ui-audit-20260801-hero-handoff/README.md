# Hero QC — animated session hand-off (ticket 12)

Captured 2026-08-01 against `tend/site/index.html` served locally, Chromium,
both themes (the toggle stamps `data-theme` on the root; these runs drive it
through `prefers-color-scheme`). The hand-off beats are `.stage` element shots
at 1440 wide / 2× DPR; the whole-page shots are 1440 wide at 1× DPR.

The cycle is: rest → the agent says it is done → the card lifts out of Workers →
it crosses the canvas → it lands in PR Reviewers → hold → quiet reset → repeat.
Each beat below was driven deterministically by waiting on the DOM state rather
than on a clock.

| File | The beat it holds |
| --- | --- |
| `hero-rest-1440-light.png` / `-dark.png` | Rest. Checkout implementation sits in Workers, 2 sessions each side, terminal breadcrumb `Workers /`. This is also exactly what reduced motion and narrow viewports show, forever. |
| `hero-leaving-1440-light.png` / `-dark.png` | Leaving. The agent's line has become *done here — passing it to review*, the card is lifted and tilted off its slot, Workers already reads `1 session`, and PR Reviewers has opened a dashed slot to receive it. |
| `hero-travel-1440-light.png` / `-dark.png` | Travelling. The card is in the air between the two open slots with the drawn trail behind it; both ends show where it left and where it is going. |
| `hero-arrived-1440-light.png` / `-dark.png` | Arrival. Same title, same agent, same Running stamp, in PR Reviewers — ring still lit, count now `3 sessions`, breadcrumb switched to `PR Reviewers /` and briefly tinted. |
| `hero-settled-1440-light.png` / `-dark.png` | Settled — the state the cycle spends most of its time in. Workers has closed over the gap; nothing is highlighted. |
| `hero-reduced-motion-1440-light.png` / `-dark.png` | `prefers-reduced-motion: reduce`. Nothing runs; the mockup holds the rest state, the same way every other animation on this page goes quiet. |
| `hero-narrow-390-light.png` | 390 wide. Columns stack, so the cycle does not run — the crossing would be a long vertical leap past a whole context. Rest state, unchanged from before this ticket. |
| `landing-1440-light.png` / `-dark.png` | The whole page, hero settled after the hand-off. |

Checked in the captures: both themes read (blue trail on paper, amber on dark);
the lifted card sits above the floating session window and the margin note; the
dashed slots are legible without shouting; `01 · What it does` still tells the
same move in machine rows (`Workers 2 → 1`, `Checkout implementation → PR
Reviewers`, `PR Reviewers 2 → 3`) with the same *done here — passing it to
review* line; nothing below the hero moved.

Two capture notes for whoever re-runs this:

- **Do not use Playwright's `fullPage`.** It resizes the viewport, and a resize
  deliberately restarts the hand-off cycle (measured positions go stale the
  moment the board reflows), so the shot lands mid-transition. These whole-page
  captures use a 1440×5700 viewport instead.
- The board demo below still only paints once it scrolls into view; a tall
  viewport satisfies that on its own.

Verified alongside the captures: three consecutive cycles leave identical state
(counts, breadcrumb, arrived card) with no leftover clone in the mover, and the
page logs no console errors or warnings across a full cycle, a resize, and a
narrowing.
