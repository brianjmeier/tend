# Density — the canvas at 40 items, and at 400

*2026-08-13. Brief from Brian: "the current design just does not scale with
many sessions." The evidence is one screenshot: PR Reviewers as a single
~700px column of ~150px cards, three screens of scrolling, half the window
empty. Mockup: `tend/tmp/proposals/density.html` — one dataset (the real
dev-brian board), five renderings, switch with 1–5.*

## The diagnosis

The shipped canvas prices every object identically: one full card, whether
it is a fire or the twentieth green PR nobody needs to touch today. At six
items that is generous; at forty it inverts — the calm majority crowds the
fires off screen, and the card's fixed width strands the rest of the
window. Scale is not a bigger list; it is a **cheaper price for calm**.

## The five directions

| # | Name | Steals from | One line |
|---|------|-------------|----------|
| 1 | **Ledger** | Linear | One 34px row per object, sticky context plates, actions on hover, fire = left rail. ~22 rows/screen. |
| 2 | **Columns** | Mission control / kanban | Contexts side by side across the full width, each scrolling alone. |
| 3 | **Triage** | Superhuman / Mail | Dense queue left, selected item at full working size right. |
| 4 | **Weather** | Dashboards' hero rule | Attention buys size: fires are full cards, calm is a one-line whisper mass. |
| 5 | **Lens** | tmux monocle | Everything one line; the focused row expands in place, collapses behind you. |

## What survives every variant (the law's constraints)

- **The two voices**: object rows print; a live session's word rides in the
  agent's hand (`--hand`). Density must not silence the handwriting.
- **Fires cannot be crowded out**: whatever the variant, warning/critical
  must be visible at any count — Ledger's rails, Columns' header counts,
  Weather's whole thesis.
- **Authored views keep their freedom**: a density mode is default-interior
  policy plus kit vocabulary; a context's own view may adopt it or not.

## Read on the trade

- Ledger is the safest single successor: same mental model, 6× density.
- Weather is the most *Tend* idea: it prices layout by attention, which is
  what the fires vocabulary already promises. Likely the default interior's
  long-term shape — possibly *combined* with Ledger (weather up top,
  ledger below).
- Triage answers "where does the mailbox/terminal live at density" better
  than any card grid; it may be the session-detail story rather than the
  canvas story.
- Columns is cheap to like at 5 contexts and worst at 400 items.
- Lens is a keyboard feel worth keeping regardless of the winner.

Brian vetoes everything; nothing here is implemented.
