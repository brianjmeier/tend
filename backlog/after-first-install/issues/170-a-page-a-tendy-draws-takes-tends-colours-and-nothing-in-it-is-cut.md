ID: AFTER-170
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A page a Tendy draws takes Tend's colours and nothing in it is cut

**Why**: 1 Dec (FD-R336), installed 0.1.25. His words: "for the board improvements, colors are bad and elements don't fit". A Builder's html page on the dark board: light pastel boxes made for white paper, paragraphs too dark to read, words running past their boxes, the last column cut off at the page's edge.

**What**: A page reads like Tend in light and dark without its Tendy choosing a colour. Boxes, chips and shapes are coloured by meaning from Tend's tones. A page that names a colour of its own is refused with what to write instead. A box grows with its words; what is still wider than the page scrolls inside its card and is never clipped. The tool's own sentence says all of it.

**How**: Branch `brian/board-pages`. The frame gives a page only a colour scheme and a width rule today (`apps/app/src/descriptions/region-kinds/framing.ts`), and cuts at 720 px (`page-frame.tsx`). One stylesheet built from the kit's tokens goes into every page's frame; the colour check lives where a page is accepted. Drawn at three widths in both faces with contrast measured, and the tool's words tried on a weak model. A graph part in the kit is not part of this ticket.

## Comments
2026-12-01: built on `brian/board-pages` (board-pages). Every page's frame carries one stylesheet built from the app's tokens at draw time: paper, ink, quiet ink, line, and Badge's four tones (`tone-plain`, `tone-good`, `tone-warn`, `tone-waits`) as classes and custom properties, in both faces. A colour written out in a style attribute, a `<style>` element or `fill`/`stroke`/`stop-color`/`color`/`bgcolor` is refused where a page is accepted, naming the first three. A page wider than its card scrolls sideways inside a holder at most 720 px wide (the Gardener's room rule is not on main). The tool's sentence says all of this. Report: `/Users/brianmeier/dev/tend-worktrees/board-pages-REPORT.md`.
2026-12-01: a scripted page now takes the app's face and Tend's look as a page without scripts does, follows a change of face, and sits in the same holder, so the same html draws the same both ways in light and dark (pictures `both-*` in `board-pages-LOOK/`).
