# BA-12 anchored-shape cap proof

2026-10-10. Headed WebKit, 1440 × 900, device scale 2. The isolated fixture
server served this checkout's `visual.html`, `html-pages-many`, `s2boardwide`.
The board holds 16 HTML pages and 1,984 anchored rectangles: 2,000 shapes.
An independent browser read confirmed all 16 documents loaded their headings.

The fixture's original repeated SVG rectangles made the source board 2,971,834
bytes once the marks were added. Each chart now paints the same 40 bars with
two SVG paths. Page count, section/card count, chart count, colours, shadows
and gradients remain; the source board is 914,634 bytes. Its decoder test also
checks that remembered anchor placements fit inside the unchanged 1 MiB limit.
Anchored drawings follow their page's existing live/stand-in/hidden policy;
offscreen page content is omitted from the SVG drawing.

Commands:

```sh
bun run --bun vite --config apps/desktop/vite.config.ts --host 127.0.0.1 --port 5211 --strictPort
HEADED=1 node backlog/board-artifacts/evidence/board-camera-perf/wk-frames.mjs 5211 ba12-2000-index
```

No warm-up option, injection or pointer override was supplied. The script's
ordinary first-load delay and zoom preparation were used.

| Gesture | Frame gap p50 / p95 / max, ms | Main-thread render p50 / p95 / max, ms | Frames |
| --- | --- | --- | --- |
| Pan at 100% | 17 / 19 / 19 | 0 / 1 / 2 | 79 |
| Zoom at 100% | 17 / 18 / 18 | 1 / 1 / 1 | 48 |
| Pan at 35% | 17 / 19 / 26 | 0 / 2 / 5 | 80 |
| Zoom at 35% | 17 / 19 / 19 | 1 / 2 / 4 | 47 |
| Pan at 10% | 17 / 19 / 34 | 1 / 3 / 14 | 80 |
| Zoom at 10% | 17 / 19 / 19 | 1 / 2 / 2 | 50 |

All observed frame gaps are below 100 ms. The committed cap is 2,000.

Earlier attempts are retained under `.cache/ba12/`: a stale bridge CSP hash
invalidated the first run (its HTML bodies were empty); a valid live-page run
then failed at 1,674 ms maximum. Compacting the chart source alone still failed
at 1,738 ms; following page visibility alone still failed at 1,690 ms. The final
fix reuses one board index while calculating page drawing hit areas, instead
of constructing the complete index once per shape per page. The table above
is the successful run after that fix, not an inference from the failed runs.

The fixture doubles the production client port. This establishes renderer
frame cost on this machine, not daemon persistence or physical device input.

## Recheck with visible drawing surfaces

Slice 3's screenshot review found WebKit painting its live iframes above the
ordinary SVG marks. The cap was rechecked after the drawing surfaces made the
marks visibly paint over the pages, with the same fixture, viewport and
ordinary script preparation:

```sh
HEADED=1 node backlog/board-artifacts/evidence/board-camera-perf/wk-frames.mjs 5211 ba12-2000-visible
```

| Gesture | Frame gap p50 / p95 / max, ms | Main-thread render p50 / p95 / max, ms | Frames |
| --- | --- | --- | --- |
| Pan at 100% | 17 / 19 / 27 | 0 / 1 / 2 | 80 |
| Zoom at 100% | 17 / 19 / 21 | 1 / 1 / 2 | 50 |
| Pan at 35% | 17 / 19 / 25 | 1 / 2 / 7 | 80 |
| Zoom at 35% | 17 / 19 / 40 | 4 / 6 / 7 | 53 |
| Pan at 10% | 17 / 19 / 60 | 1 / 4 / 5 | 80 |
| Zoom at 10% | 17 / 19 / 22 | 1 / 2 / 3 | 48 |

All observed gaps remain below 100 ms with the marks visible. The cap remains
2,000. The first table is the earlier geometry/input proof; this recheck also
covers the corrected paint path. Raw output is `.cache/ba12/wk-2000-visible.log`.
