# F1-A baseline audit — today's kit, before the new language

Date: 2026-10-09 · main `98c4070f9` · plan: [F1 and F2](../../../docs/foundation-f1-f2.md)

The "before" every F1 and F2 slice is compared with. No product code changed.
Two commands re-run it:

```sh
bun run audit:tokens
```

```sh
bun run audit:a11y http://localhost:5199 .cache/evidence/f1a
```

```sh
bun run audit:a11y-deep http://localhost:5199 .cache/evidence/f1a-deep
```

The browser passes need the harness running (`bun run dev --port 5199 --strictPort`)
and fixture views built from the in-repo stations
(`bun tooling/visual/fixture-views.ts examples/stations/brian/stations`).

## What ran

| Check | Scope | Tool |
| --- | --- | --- |
| Colour in its role | 16 token pairs × light and dark, translucent tokens composited over paper | `tooling/visual/token-audit.ts` |
| Semantics | `kit`, `kit-dark`, `shell`, `shell-dark` at 320, 768, 1440 px; WCAG 2.0–2.2 A/AA rules | axe through `@axe-core/playwright` |
| Focus follows the interaction | 80 Tab presses per state at 1440 px; a stop counts as visible when it draws an outline or a ring | `tooling/visual/a11y-audit.mjs` |
| Quiet motion | running animations with and without `prefers-reduced-motion: reduce` | same |
| Real content | horizontal overflow at each width | same |

| 200% zoom | `shell`, `shell-dark`, `kit` at 720 and 640 CSS px (200% of 1440 and 1280 px windows): overflow and text clipped without an ellipsis | `tooling/visual/a11y-deep.mjs` |
| Accessibility tree | landmarks, headings, unnamed controls and live regions; the full tree is saved per state | same |
| Menus and dialogs | every visible popup trigger in the shell opened from the keyboard: axe inside it, focus moves in, Escape closes, focus returns | same |
| Station colours for colour-blind people | the station palette simulated for protanopia, deuteranopia and tritanopia (Machado 2009), ΔE76 between every pair | one-off measurement, below |

Not covered: the per-family state matrix (it is the F2 inventory), and a
spoken screen-reader session. The accessibility-tree pass reads what a screen
reader would announce; it does not replace listening to VoiceOver.

## Findings

| # | Finding | Evidence | Severity | Fixed in |
| --- | --- | --- | --- | --- |
| 1 | Input borders are nearly invisible: an empty field's edge measures 1.33:1 in light and 2.36:1 in dark, under the 3:1 a control boundary needs | `line_strong` on `card`, token audit | serious | F1-C added the `input-line` role (passing today at 3.42:1 / 3.52:1, approved values in F1-D); inputs move onto it in F2-4 |
| 2 | Status text on its own tinted chip fails AA: amber 4.02:1, green 4.28:1 (`rows.tsx:1138-1143`, 10% `color-mix` washes) | axe `color-contrast`, 8 nodes on the kit sheet | serious | F1-D: today's amber is 4.56:1 even on white, so no wash can pass before the values change; F1-D adds the green and amber wash roles and their pairs |
| 3 | Amber text on a light grey surface (`#f6f6f6`) measures 4.22:1 | axe `color-contrast` | serious | F1-D |
| 4 | A row shown at `opacity-60` drops its secondary text to 2.42:1; if the row is settled rather than disabled, it needs a muted colour, not opacity | axe `color-contrast` | serious | F2-2 rows |
| 5 | Interactive controls nested inside interactive rows and tabs (tab with a close button, worker and shell tiles) | axe `nested-interactive`, kit and shell, 4 nodes | serious | F2-2 rows and navigation |
| 6 | Tabs whose close buttons sit inside the `tablist` break its required-children rule | axe `aria-required-children`, 2 nodes | critical | F2-2 |
| 7 | Small targets: tab close 11×11 px, colour swatches 14×14 px, size keys 17×19 px, under 24 px | axe `target-size`, up to 11 nodes | serious | F2-1 controls, F2-7 board chrome |
| 8 | The composer's textarea shows no focus ring; the caret is the only cue (`chat.tsx:479`) | focus pass, both kit states | moderate | F2-5 conversation: decide a ring or a field-level focus state |
| 10 | Station menus lose keyboard focus: Escape closes the Workers, Pull requests, Planner, Shells and Toolwrights menus but focus does not return to the button that opened them. "Open a station" does return it under the same test | menu pass, light and dark | serious | F2-3 menus |
| 11 | The shell has no headings, so a screen-reader user cannot move between sections by heading; landmarks are only the sidebar and main | accessibility tree | serious | F2-2 shell |
| 12 | At 200% zoom on a 1280 px window, state words clip without an ellipsis in 12 places ("needs you", "working", "3 listed items. 3 need you") | zoom pass at 640 CSS px | serious | F2-2 rows |
| 13 | Menu items in the station menus are under 24 px tall | axe `target-size` inside the open menu, 2 nodes | serious | F2-3 menus |
| 14 | One kit specimen renders a runtime error ("Cannot read properties of undefined (reading 'leng…") | text found on the kit sheet | to investigate | F2-9 catalogue |
| 15 | Station colours tell stations apart only for people with typical colour vision. Simulated, the approved four collapse in pairs: deuteranopia sage≈rose ΔE 10, protanopia sage≈ochre ΔE 12, tritanopia ochre≈rose ΔE 5; the proposed six add lavender≈slate at ΔE 3. Contrast is fine (about 8:1 dark, 3.6:1 light) and the name always sits beside the dot, so WCAG 1.4.1 is met; the cue itself is lost wherever colour has to identify a station alone (Tendy's scarf, a chip) | simulation below | serious for F1-E | F1-E: decided 2026-10-09, each palette slot is a shape and a colour |
| 9 | The kit sheet overflows at 320 and 768 px (920 and 472 px) because it is a fixed-width specimen page | overflow check | not a product defect | F2-9 catalogue renders specimens responsively |

## What passed

- Every text pair in the token audit passes in both themes except the input
  border (finding 1): body, muted, placeholder, accent, status and focus ring.
- The shell has no horizontal overflow at 320, 768 or 1440 px, in light and dark.
- 39 shell and 73 kit focus stops; all but the composer draw a visible ring, and
  none lands off screen.
- Reduced motion is handled as designed: the leaf loader swaps its gust for an
  opacity breathe and the working dot pulses opacity, so nothing moves; both
  keep running under `reduce` on purpose
  (`packages/kit/motion/README.md:34`).
- The shell at 768 px has no axe violations.
- At 200% zoom the shell never scrolls sideways; at 720 CSS px nothing clips.
- Every shell control has an accessible name, and there is a live region for
  announcements. The kit's "unnamed" inputs are Base UI's hidden form inputs
  (`aria-hidden`, `tabindex=-1`), not controls.
- Every menu takes focus when it opens, closes on Escape, and carries no axe
  violation beyond finding 13.

[Raw results](a11y-audit-2026-10-09.json) and [deeper pass](a11y-deep-2026-10-09.json) list every rule, node count and the
first five targets per state and width.

## After F1-C (2026-10-09)

New roles (`control`, `control-hover`, `control-ink`, `focus`, `selection`,
`input-line`, `station-{1…6}-{mark,wash,text}`) are declared with today's values
and nothing on screen changed: the browser audit matches this baseline in all 12
state and width combinations. The contrast gate in `tokens.test.ts` measures 29
pairs per theme and all 58 pass. Isolated station frames now paint in the host's
appearance. The PWA manifest (`packages/renderer/public/manifest.webmanifest`)
still names `#191712` for its splash and theme colour; a manifest takes one value,
so F1-D picks it with the switch.

## After F1-D, the switch (2026-10-10)

Light and dark now carry the approved values. Two values moved from the
specimen board to meet floors earlier rulings set: the conversation turn
(`#f0edf2` light, `#36303d` dark, 1.15:1 and 1.22:1 from the surface) and dark
faint (`#a9a0b1`, 6.2:1); light faint stays equal to muted. Surfaces stay flat
(one value for paper, surface and card). `accent` became the plum focus colour;
the primary button moved onto `control`, status chips onto the new green and
amber washes, and the board onto plum `#7a5c92` / `#c6a9de`. Metadata is 12px.

The F1-C `selection` role duplicated `selected` and shadowed the text-selection
highlight in dark; it is removed and the highlight restored.

Measured: the contrast gate passes 31 pairs per theme (62 of 62). axe
`color-contrast` falls from 26 nodes to 9, and all 9 are the faded
`opacity-60` row (finding 4, F2-2). Findings 2 and 3 are closed. Other rules
are unchanged.
