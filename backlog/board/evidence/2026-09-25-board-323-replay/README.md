# BD-27/28 on the repaired BD-24–26 base

This replay starts at the unpublished, repaired #313 head `298a447ff`
(GitHub main `146013319`). It carries #323's eight commits, then one local
compatibility repair. The audit-frozen fixtures, #313's repaired fixture 10,
and BD-24's pending acceptance wording are unchanged. The new
`drawing-scorecard-before-ports.json` records the exact repaired #313 scores,
including fixture 10's 200×344 extent and 21.2% text fill.

The production visual harness applied each committed board as an agent patch,
pressed Fit, and captured it on a 1440×1000 desk and a 1366×1024 iPad-sized
Chromium touch profile. The scenario asserts that every stored shape is on the
board. These are browser emulations, not a physical iPad Safari run.

| Fixture | Desk | iPad-sized touch |
| --- | --- | --- |
| 03 decision loop | [desk](desk--01-03-flowchart-decision-loop.png) | [iPad](ipad-land--01-03-flowchart-decision-loop.png) |
| 05 architecture | [desk](desk--02-05-architecture-td.png) | [iPad](ipad-land--02-05-architecture-td.png) |
| 06 transport options | [desk](desk--03-06-comparison-options.png) | [iPad](ipad-land--03-06-comparison-options.png) |
| 09 fan and join | [desk](desk--04-09-fanout-join-td.png) | [iPad](ipad-land--04-09-fanout-join-td.png) |
| 13 worker lifecycle | [desk](desk--05-13-worker-lifecycle.png) | [iPad](ipad-land--05-13-worker-lifecycle.png) |
| 14 two diagrams | [desk](desk--06-14-two-diagrams.png) | [iPad](ipad-land--06-14-two-diagrams.png) |

The fixture 13 visual still has two left-hand loop shafts 8 px apart. The
green? `no` label's centre is 10 px from its own shaft and 18 px from the
adjacent loop, an 8 px distinction below the scorecard's 20 px margin, so it
counts one **stray**. Its shared runs, leaders, label
overlaps and head clashes are zero. BD-27 remains open for that ambiguity.
The bottom of this tall drawing also reaches the floating tool strip after
Fit, as the original #323 evidence records; this replay does not change Fit.

Focused board, route, label, SVG, scorecard, kit, daemon patch, pen and canvas
head suites: **412 pass, 17 future todos, 0 fail** across 12 files. Types and
dependency-boundary checks pass. The scenario source is
`tooling/visual/board-scenarios/bd27-28-replay.ts`. #323's three recorded
diagonal-share percentage increases remain attributed to BD-29; the diagonal
segment counts themselves do not increase.

## 2026-09-25 current-main continuation

Brian accepted the immediate pre-#313 generator as BD-24's causal baseline;
#397 merged that test and its historical-audit separation. This BD-27/28
replay is rebased onto merged `main@b42ed3b34`. Its
`drawing-scorecard-before-ports.json` is the repaired #313 scorecard,
including fixture 10's 200×344 extent and 21.2% text fill. The conflict
resolution preserved BD-24's causal regression test and the BD-28 scorecard
helper; its focused scorecard test passed before the rebase continued.

The later [fixture 13 repair](../2026-09-25-bd27-fixture13/README.md)
separated the two labelled return loops and reduced that last stray count
from one to zero. The earlier screenshots and measurements above are retained
as the pre-repair review record.

On this rebased head, eleven focused board, renderer, kit, daemon and
scorecard files passed **492 / 16 future todos / 0 failures**. TypeScript
types and dependency/runtime boundaries passed. The socket-enabled local
integration gate passed **62 / 8 expected skips / 0 failures**. GitHub Actions
cannot start runners for this repository, so these local results are the
merge gate.
