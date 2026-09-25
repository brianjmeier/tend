# BD-24 baseline ruling and three-way comparison

On 2026-09-25 Brian chose the **immediate pre-#313 helper output** for BD-24's
generator criterion. The generator must reproduce all fourteen boards drawn by
the helper implementation #313 replaces. The 2026-09-23 audit-frozen boards and
the nine geometry differences below remain historical evidence; they are not
relabeled as #313's causal baseline. The old literal frozen-fixture condition
matched only five of fourteen because the helper changed before #313.

## What was compared

The audit-frozen JSON is the fourteen committed boards at `main@016a51ad`, immediately before #313. In a detached checkout at `90b476d74` (the first #313 commit), I ran `bun run board-scorecard:regenerate --out /private/tmp/tend-board313-before-generated`. That commit adds the generator and refreshes fixture JSON, but changes **no** flowchart helper, router, or daemon board-patch implementation. Its output is therefore what the immediate pre-#313 helpers generate. I compared shape fields and scored both sets with the *same* current scorecard to avoid scorer-version drift. The output exactly matches the first commit's refreshed fixtures, 14/14. This comparison did not modify either checkout's tracked files.

Five boards match byte for byte: **02, 07, 08, 11, 14**. The other nine change geometry in the shape JSON (position, size, or routed points), with **zero** changes to shape IDs, kinds, text, colors, edge endpoints, route modes, or board metadata. Every differing board changes an extent or text-fill score; four also change a crossing or label/arrow defect score. “Geometry only” describes the stored fields, not a promise that the reader sees no change: fixture 06's labels are visibly less tangled with the immediate pre-#313 geometry.

| Fixture | Frozen JSON vs pre-#313 generator | Board extent, frozen → generated | Additional score change |
| --- | ---: | --- | --- |
| 01 SIGTERM | 7 of 11 shapes change geometry | 238×890 → 160×890 | Text fill changes |
| 02 hand patch | exact | 420×380 → 420×380 | None |
| 03 decision loop | 5 of 8 | 420×410 → 390×410 | Crossings 1 → 0; Fit size and fill change |
| 04 architecture LR | 13 of 25 | 2378×250 → 2000×250 | Fit size and fill change |
| 05 architecture TD | 12 of 22 | 665×890 → 620×890 | Fit size and fill change |
| 06 options | 7 of 9 | 438×570 → 390×570 | Crossings 2 → 0, leaders 4 → 3, stray labels 4 → 2, overlaps 1 → 0; Fit size and fill change |
| 07 two columns | exact | 480×260 → 480×260 | None |
| 08 file card | exact | 440×324 → 440×324 | None |
| 09 fanout/join | 13 of 17 | 1200×410 → 1080×410 | Head/tail clashes 3 → 1; Fit size and fill change |
| 10 long label | 4 of 7 | 373×570 → 160×570 | Fit size and fill change |
| 11 beside drawing | exact | 1001×540 → 1001×540 | None |
| 12 revised loop | 9 of 13 | 746×570 → 620×570 | Crossings 2 → 1, diagonal share 12% → 6%; Fit size and fill change |
| 13 lifecycle | 14 of 30 | 420×2010 → 390×2010 | Text fill changes |
| 14 two diagrams | exact | 1130×250 → 1130×250 | None |

Representative shape coordinates: in **01**, `tests` stays at `(0,0)` but narrows from `238×90` to `160×90`, and `why` at `(0,160)` does the same. In **04**, `agent tool call` moves from `x=1904, w=202` to `x=1610, w=160`; its source remains misranked on the far right in both. In **10**, all four boxes narrow from `373×90` to `160×90`; their vertical positions do not change. Compare [01 frozen](./01-frozen.png) with [01 immediately before #313](./01-immediate-pre.png), and [06 frozen](./06-frozen.png) with [06 immediately before #313](./06-immediate-pre.png). The [all-fixture montage](./frozen-vs-pre313-montage.png) uses the current daemon image renderer for both input sets; it illustrates geometry, not a byte-for-byte reproduction of the historical renderer.

## Why they differ

The frozen helper source at `615df5b32` used one graph-wide width, `max(160, text.length × 9 + 40)`. Later, before #313, the helper moved to `tend/kit` and used `fitBoxToText` to choose one graph-wide cell. That existing change narrowed boxes and shifted later columns. The generator's source content and patch sequence did not change those stored identities; it captures the later helper implementation.

The `615df5b32` source is still available from Git in a detached read-only checkout. Its original flowchart and revision tests ran here: **28 pass, 0 fail** (`/private/tmp/tend-board313-old-helper-tests.log`). The audit's original `gen.ts` is **not** committed at that revision. Re-running all fourteen through precisely that historical script would require reconstructing its driver against the old `examples/board-authoring` API. That can be done in an isolated checkout without modifying product code, but it would validate the archived helper rather than the pre-#313 code that this PR replaces.

## Choice made

- **Accepted generator criterion:** reproduce 14/14 fixtures from the helper implementation immediately before #313. The generator did so, and `tooling/board-scorecard.test.ts` holds all fourteen current fixtures to what `tend/kit` draws now.
- **Separate historical audit:** the audit-frozen fixtures and `drawing-scorecard-before-layout.json` retain the older measurements. The nine pre-existing differences are recorded above; the generator is not claimed to recreate those older files.

The fourteen generated JSON files were verified byte-for-byte against the first
#313 commit, `90b476d74` (14/14). Their scores, computed with the current
#313 scorer, are committed as
`packages/boards/src/drawing-scorecard-immediate-pre-313.json` (SHA-256
`1245a028a24b76d90be1825a9350c8a0ff2c0c7bad32f54f048ab4815b17668c`).
The regression test uses these immediate-pre scores. It records ten worse
cells: eight increased diagonal shares (BD-29), fixture 09's clashes 1→2
(BD-28), and fixture 12's climbs 0→1 (BD-38). The historical frozen-score
comparison identified eight cells; it missed the latter two because their
pre-#313 scores had already improved after the audit. Fixture 12's diagonal
share is 6→19 in the causal comparison, rather than 12→19 against the frozen
audit.
