# UI audit — canvas board theming + strip glance (2026-07-30)

The canvas board shipped theme-blind (hardcoded `#ffffff` bitmap, fixed ink
hexes) and the strip glance became a bitmap box. Both fixed against the
landing page's board language (site/index.html): warm paper + dot grid, four
inks (`--ink`/`--brick`/`--accent`/`--green`), obsidian paper with cream ink
in dark. Stored element hexes stay canonical — the theme decides what a hex
draws as at repaint time (`resolveCanvasInk`), so one board reads natively in
both themes. A still canvas of nothing but text renders handwritten glance
lines instead of a bitmap; an empty one renders nothing.

Captures, 2160×1350, from `bun run dev` → `/visual.html`:

| file | state | what to check |
| --- | --- | --- |
| `board-open-light.png` | `boards`, session open, board shown | warm paper card, near-black ink, brick user annotation, light swatches, cobalt hand-back |
| `board-open-dark.png` | `boards-dark`, same flow | obsidian paper, cream ink, brick annotation, dark swatches, brass hand-back — NO white card |
| `presented-light.png` | `presented` | PR Medics strip: hand glance line + mono receipt line, no bitmap |
| `presented-dark.png` | `presented-dark` | same, cream on dark — the defect's original shape, fixed |
| `boards-light.png` / `boards-dark.png` | `boards` entry | strip state before opening the session |

Reproduce: open the session (`Open session Board vocabulary`), toggle
`board`, maximize. **Watch for a stale dev server**: an old vite on another
port serves yesterday's code; check the port the fresh `bun run dev` prints.

Guards that hold this without eyes: `ArtifactPanel.test.tsx` — palette
resolution per theme, luminance fallback, glance/bitmap boundary, and a
ratchet that the dark CSS block defines its own `--canvas-paper`/`--canvas-grid`.
