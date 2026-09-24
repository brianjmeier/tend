# BD-09 — snapping and alignment guides

Built in an isolated checkout on the exact PR #353 head
`3fba16aeedc8be3a5251df90d437068b808bdca0` (BD-08), stacked on #352
(BD-06) and #348 (BD-10). No installed Tend configuration was used.

`snap-align` moved **intake** off **rank**'s top edge, then brought it to three
screen pixels from that line. On desk mouse, iPad landscape touch, and iPad
portrait touch, each run saw one `[data-snap-guide="y"]` and intake at exactly
rank's top **before release**. The committed box stayed there and the guide
disappeared. See [the run log](snap-align.run.log), each profile's
`*.facts.json`, and the `*-near-aligned-mid-drag.png` / `*-aligned-after-release.png`
screenshots and `*.webm` videos here.

BD-02's production `drag-cost` run on desk passed the unchanged frame gates:

| Board | Event-to-paint p95, 40 moves | Long tasks during moves | Gate |
| --- | ---: | ---: | ---: |
| 96 shapes | 7.9 ms | 0 | ≤16.7 ms, 0 long tasks |
| 384 shapes | 8.0 ms | 0 | ≤33 ms |

The release at 384 shapes took 68.6 ms and had one long task; BD-05's gate
measures the **moves**, not the release. The scenario's landing check now allows
BD-09's at-most-six-screen-pixel correction while retaining its original frame
thresholds. See [timing output](drag-cost.run.log) and
[facts](drag-cost.desk.facts.json).

Commands (with a locally present Chromium selected through `TEND_CHROMIUM` and
the existing Playwright browser cache through `PLAYWRIGHT_BROWSERS_PATH`):

```sh
bun tooling/visual/board-proof.mjs --scenario snap-align
bun tooling/visual/board-proof.mjs --scenario drag-cost --profile desk --prod
bun test packages/renderer/src/boards tooling/visual/board-proof.test.ts
bun run check-types
bun run check-deps
```

The board/proof tests passed (483 tests across 26 files), including stationary
Meta/Control transitions during move, resize and creation: the preview and
guides update before the hand moves again, and the drop matches that preview.
Type and dependency gates passed. These iPad captures use Chromium's emulated touch profile. A
physical iPad Safari check has not been run in this checkout.
