# Grid-mode session focus: zoom the tile, or fold to the rail?

Type: research
Status: open

When a session is opened (card click) while the workspace is in **Grid mode**,
what should happen on screen? The prototype currently folds to the rail — the
decided views.md behavior. This ticket parks the alternative until Brian has
daily-driven the grid enough to rule by feel.

## Option A — rail fold (prototype behavior today)

The whole grid goes away; the board folds into the 276px rail and the session
takes the full stage. Esc restores the grid exactly as it was.

```
before:  grid                    after:  focus
┌─────────┬─────────┐            ┌────┬──────────────────┐
│ ctx A   │ ctx B   │            │ A  │                  │
├─────────┼─────────┤     →      │ B  │   terminal       │
│ ctx C ◉ │ ctx D   │            │ C◉ │   (full stage)   │
└─────────┴─────────┘            │ D  │                  │
                                 └────┴──────────────────┘
```

- Maximum room for the session; one mental model everywhere; already built
  and animated (the fold's FLIP morph).
- Cost: opening a session ejects you from the grid — the side-by-side
  awareness the grid exists for disappears exactly when you start working.

## Option B — tile-local focus

The grid stays put; the clicked tile expands in place (or grows to take more
of the grid) and hosts the session's terminal, while the other contexts stay
visible as live tiles around it. The zellij/tiling-WM reading.

```
┌─────────┬─────────┐            ┌──────────────┬───────┐
│ ctx A   │ ctx B   │            │              │ ctx B │
├─────────┼─────────┤     →      │  terminal    ├───────┤
│ ctx C ◉ │ ctx D   │            │  (in tile C) │ ctx D │
└─────────┴─────────┘            │              ├───────┤
                                 └──────────────┴───────┘
```

- Preserves the multiplexer promise: work in one pane, watch the rest (CI
  going red, an agent finishing) without Esc-ing out.
- Costs: a second focus behavior to design and animate (does the tile grow?
  do neighbors shrink? what does Esc do?), terminals get less than the full
  stage, and it's a new concept views.md has not ruled on.

## Hybrid worth considering

Tile-local focus for glanceable interaction, with a "maximize" affordance
when the full stage is wanted.

## Notes

- The renderer already supports either answer: modes are a preference slice,
  regions never unmount, and the morph machinery generalizes.
- If the grid stays rail-folded forever, it risks becoming a dashboard you
  only look at between sessions rather than a place you work.

## Comments

- 2026-08-21 — Brian: "I'm actually not sure. I feel like I need to use the
  product more myself to know." Parked as an exploration ticket; rule after
  daily-driving the mux prototype.
