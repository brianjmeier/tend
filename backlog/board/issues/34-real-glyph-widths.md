# BD-34 — Board text measures real glyph widths and balances its lines

ID: BD-34
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "box labels wrap early" and the title half of "guidance asks agents to fix layout"
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

"supervisor swallows / it" and "tests: restarts on / SIGTERM" wrap onto a second line in the pairing
skill's own example, although the text is about 130 px wide in a 160 px box. The width is a flat 7 px
per character (`BOARD_LABEL_CHAR_PX`, `packages/boards/src/board-text.ts:24`; capacity at `:55`) and
wrapping is greedy, so a short last word sits alone. A size-l title wraps at about 22 characters
because `textShapeLines` scales the 320 px wrap width down by 12/24 (`:99-104`): "Zellij vs tmux for /
sessions".

No single advance table can be right today, because the two renderers do not use the same font. The
canvas draws board text in Geist: `font-sans` is `--font-sans` in `packages/kit/src/design-system.css:133`,
loaded from `packages/renderer/public/fonts/geist-latin.woff2`. The agent's image is rasterised with
embedded Arimo (`apps/daemon/src/boards/board-image.ts:30`, `board-image-assets.macro.ts:10`), and
`board-svg.ts` names `Helvetica, Arial, sans-serif` (`:40-41`).

Evidence: [shots/02-guidance-sigterm-patch.ipad-land.png](../evidence/2026-09-23-audit/agent-drawings/shots/02-guidance-sigterm-patch.ipad-land.png), [agent-image/02-guidance-sigterm-patch.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/02-guidance-sigterm-patch.agent-image.png),
[agent-image/07-comparison-two-columns.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/07-comparison-two-columns.agent-image.png).

## Outcome

Board text uses one font and one advance table.

**The font.** The agent's image draws in Geist, the font the person sees. The PR vendors Geist's static
Regular, Medium and SemiBold TTFs (SIL OFL 1.1, with `Geist-OFL.txt` beside them) into
`apps/daemon/src/boards/assets/`, next to Arimo.ttf. It embeds them through
`board-image-assets.macro.ts`, sets `defaultFontFamily` to Geist in `board-image.ts`, and changes
`board-svg.ts` to name `Geist, Arimo, sans-serif`. Arimo stays for glyphs that Geist lacks.

**The table.** A committed script generates a per-glyph advance table from those files, and the table is
committed with the script. It replaces the flat 7 px estimate in `board-text.ts`, and both renderers
wrap with it.

**The wrapping.** Box labels choose the wrap that minimises raggedness. Size m and l text wraps at its
wrap width in real pixels.

## Acceptance criteria

- [ ] "supervisor swallows it" fits on one line in a 160 px box; "tests: restarts on SIGTERM" has no
  one-word last line; an l-size "Zellij vs tmux for sessions" fits on one line at the default wrap width.
  Proof: `board-text.test.ts`, failing on main.
- [ ] The canvas and the SVG image break lines identically, and the SVG names Geist first. Proof:
  `board-svg.test.ts`.
- [ ] The image rasterises board text in Geist: a label's inked width in `boardToImage` is within 3 % of
  the table's width for that label. Proof: `board-image.test.ts`.
- [ ] The table is generated, not typed: the script rebuilds it byte for byte from the vendored files.
  Proof: a test that runs the generator in memory and compares.
- [ ] Visual proof: each fixture's agent image (`boardToImage`) before and after, and a desk and an iPad
  screenshot of it in the harness's whiteboard state after Fit, for fixtures 02 and 07.

## Scope and non-goals

The only font change is in the agent's image, because the canvas already draws Geist. The canvas's
fallback for glyphs outside the Latin subset is unchanged, and the table gives those glyphs an average
advance.

If the Geist files cannot be fetched from the task sandbox, the agent stops and asks Brian for them. That
is the only human step.

## Existing tickets

[BD-25](25-boxes-sized-to-labels.md) sizes boxes through the same `fitBoxToText`.
[BD-27](27-edge-labels-on-their-arrow.md)'s label rects and [BD-39](39-one-file-card-face.md)'s file-card
lines come from shared layout code, so they already match between renderers; after this ticket their
glyphs match too.

## Defaults taken

Both renderers use Geist, because the canvas is what Brian reads and the design system already owns
Geist.

The alternative is to draw the canvas's board text in Arimo, so that the image does not change. That
means adding a `font-family` to the board's text, serving Arimo.ttf to the renderer, and regenerating
the table from Arimo.ttf. The table is generated from whichever file is chosen, so switching fonts is
one script run and one family name.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. As written, the ticket could not be built: the canvas draws Geist and the image draws Arimo, so no single advance table fits both. It now decides on Geist for both (the image embeds Geist), and it is sized M.
