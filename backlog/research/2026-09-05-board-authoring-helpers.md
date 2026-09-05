# WB-02 / WB-03 copy-owned helper increment

2026-09-05. Bounded implementation of the authoring helpers, not full ticket
completion or independent approval. Governing tickets:
[WB-02](../whiteboard/issues/02-relative-placement.md) and
[WB-03](../whiteboard/issues/03-mermaid-to-shapes.md).

Changed paths:

- `examples/board-authoring/relative-placement.ts`
- `examples/board-authoring/relative-placement.test.ts`
- `examples/board-authoring/mermaid-flowchart.ts`
- `examples/board-authoring/mermaid-flowchart.test.ts`
- `examples/board-authoring/README.md`
- `tests/acceptance/board-authoring.test.ts` (subsequent root integration proof)
- This report.

The [README](../../examples/board-authoring/README.md) records usage, the complete
supported grammar, limits and revision semantics. Both helpers import only
public `tend` types and derive their shape type from `BoardOp`'s add operation.
There are no production runtime, protocol, renderer, kit, dependency, catalogue
or installed-configuration changes. The helpers are ordinary copy-owned source,
not a new daemon capability or a mandatory authoring layer.

WB-02 resolves below/rightOf with explicit size, gap and alignment from a full
board read. It supports finite positive rectangle/ellipse/diamond anchor bounds;
other geometry refuses instead of guessing visual measurements. Missing or
ambiguous anchors, partial reads and invalid/overflowing geometry refuse before
returning a result. `basedOnRevision` records provenance only: the existing
`BoardPatchInput` has no CAS and this increment does not imply one.

WB-03 parses and lays out the documented TD/LR flowchart subset before returning
only native add operations. It preserves labeled nodes, branches and cycles,
including explicit self-cycle bends. Source order and a caller-selected namespace
produce deterministic IDs; collisions refuse instead of overwriting or renaming.
Unsupported syntax, conflicting declarations, duplicate directed pairs, missing
endpoint labels and size limits refuse without touching the destination. Layout
is a bounded breadth-first starting drawing, not a general Mermaid engine.

## Verification

Tests were written before the helpers; the initial red run refused the missing
modules. The first implementation run found a sample assertion that counted nine
operations where four nodes and four edges correctly produce eight; corrected
the expectation. Subsequent focused execution with `/opt/homebrew/bin/bun`
1.3.5 passed **11 tests, 81 assertions**:

```sh
/opt/homebrew/bin/bun test examples/board-authoring
```

The tests cover useful placement, all alignments, branching/cyclic diagrams,
determinism, invalid inputs, ID collision refusal, unrelated content preservation,
and insertion followed by independent node/edge edits through the existing pure
board patcher. That patcher performs its real text fitting and arrow routing;
no mocked owner or new implementation of patch semantics is used. No daemon,
native window, browser, remote machine or provider was started.

A scoped TypeScript compiler check uses the repository's compiler options with
the four helper/test files as roots; it does not invoke broader runtime tests.
It passed with no diagnostics after the helper and board-patcher tests were in
place. The helpers use type-only public imports; test-only imports exercise the
existing decoder and pure patcher. The scoped whitespace check also passed.

## Remaining integration evidence

Root subsequently verified the same copied helpers through a real disposable
daemon and authored `place`/`diagram` actions in
`tests/acceptance/board-authoring.test.ts`: **1 pass, 16 assertions** with
`TEND_ACCEPTANCE=1 /opt/homebrew/bin/bun test tests/acceptance/board-authoring.test.ts`.
The actions applied both relative placements and the branching/cyclic conversion;
ordinary board operations then edited node geometry/text and an arrow label.
Missing anchors, unsupported input and duplicate insertion identities each
refused while preserving the exact prior board. The first fixture run omitted
required action descriptions; correcting the fixture produced the passing run.
Log: `/private/tmp/tend-board-authoring-acceptance.log`.

Independent Astra Medium review found no substantive issues in the six helper
files or that integration test. Root reran all 11 helper tests (81 assertions),
and combined core/UI/example types passed before the separate stream-lifetime
fix began. This is daemon/action integration evidence, not native-window proof.

Root owns independent review, authored action/CLI integration and native visual
proof; code review and authored action integration are now complete as recorded
above. Representative desktop/phone/iPad drawing and human editing remain
unverified. Automatic arrow routing and text fit can refine the submitted
geometry; neither helper guarantees arbitrary text measurement or a layout clear
of existing content. Caller-selected placement and source grammar are documented
limits, not additional public capabilities.

The authorized single Claude `/simplify` pass ran on 2026-09-05. It found the helpers already lean, with no correctness defect or structural change needed. The coordinator retained the existing explicit guards and small types rather than applying optional cosmetic rewrites or introducing another lookup collection. Report: `/private/tmp/tend-board-helpers-single-simplify-result.md`. This completes that cleanup pass; native and full WB acceptance remain open.

## Isolated candidate on the migrated acceptance harness

After rebasing onto merged main `f0f1136a`, the copied-helper authored-action scenario passes again: **one test, 16 assertions, zero failures**. All 11 helper tests pass (81 assertions), all three TypeScript projects pass, and 310 dependency boundaries pass. Independent Astra Medium review cleared the exact seven-path assembly, with only the local dependency link outside it.

Final plain Bun 1.3.5 suite: **3,308 pass, 68 opt-in skips, zero failures**, 16,188 assertions across 268 files (604.28 seconds). Logs: `/private/tmp/tend-board-authoring-rebased-acceptance.log` and `/private/tmp/tend-board-authoring-final-full-tests.log`. The enabled board proof above covers this slice's opt-in scenario; this does not establish the unrun native editing or stale-anchor acceptance.
