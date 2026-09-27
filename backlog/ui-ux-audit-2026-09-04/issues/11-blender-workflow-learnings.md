# UX-11 — Capture reusable Blender workflow learnings

Status: ready-for-agent
Type: task
Priority: {"lane": "later", "rank": 61000, "note": "Deferred consolidation requested by Brian; capture notes during UX-10 without diverting animation delivery."}
Project: Leaf animation
ID: UX-11
Created: 2026-09-14
Difficulty: S
Model: Opus 5.5
Effort: low

## Outcome

Leave a practical record of what we learn while building Tend's Blender
animations, so Brian can reuse the workflow for the landing page and additional
assets. Capture observations alongside the main task; consolidate the guide
later without diverting animation delivery.

## Acceptance criteria

- Record the actual computer-use modeling/animation, preview, feedback and export
  workflow, including successful techniques and observed limitations.
- Link editable Blender sources, agreed previews and delivered exports, with
  reproducible editing/export instructions and relevant software versions.
- Explain choices learned from compact and elaborate loading animations:
  readability at UI sizes, appearances, reduced motion, playback and asset costs.
- Separate demonstrated results from untested ideas for landing-page assets.
- Preserve useful failure evidence without claiming the current connection
  timeout establishes a limitation of Blender itself.

## Scope

Documentation from the authorized animation work. No landing-page implementation,
additional asset production, software installation or new dependency is requested
by this follow-up. Canonical backlog ownership remains with the coordinator;
this local record is intake, not a duplicate launch ticket.

## Comments

2026-09-14 — Brian requested this later output while keeping the main task focused.
No Blender session or animation preview has yet been successfully inspected.

## Captured progress — 2026-09-14

UX-10 is now paused and deprioritized by Brian. Consolidation remains deferred.
The earlier comment about no inspected preview is historical and superseded.
Native Blender authoring, rendering, QuickTime playback and browser fixture QA
have since been exercised.

Start with the study index and resume guide (`../../../.scratch/leaf-animation/README.md`; historical local artifact not committed),
[Blender editing/export notes](../../../packages/kit/motion/ux-10-study.md),
paper exploration (`../../../.scratch/leaf-animation/paper-exploration.md`; historical local artifact not committed),
actual-size QA (`../../../.scratch/leaf-animation/qa/README.md`; historical local artifact not committed),
and sketch-flight learnings (`../../../.scratch/leaf-animation/sketch-flight.md`; historical local artifact not committed).

Captured topics include preserving editable baselines; checking paste outcomes;
using a filled, UV-mapped surface for paper texture; evaluating pencil stroke
weight in a close camera; folding contours with the paper; forward rider framing;
compact silhouette loss; distinguishing an arrival sequence from a wait loop;
static resource unloading; and separating preview evidence from product QA.
No landing page or additional assets were implemented. Guide consolidation and
validation of future reuse remain open.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent (later)**.
Ranked **#105 (P3)** in the 2026-09-22 prioritization.
Assignment: S · Haiku 4.5 · low effort — Documentation consolidation from already-written scratch notes; mechanical synthesis, no new decisions or code.

Definition gaps:

- Says 'Native Blender authoring, rendering, QuickTime playback and browser fixture QA have since been exercised' but doesn't point to a single canonical source for each; the 'Captured progress' comment lists five separate scratch files an agent must synthesize with no stated target document path for the final consolidated guide.

Proposed acceptance criteria:

- [ ] Name the target path for the consolidated guide (e.g. docs/ or packages/kit/motion/) so 'consolidate later' has a concrete deliverable location.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

### Historical main comments retained at reconciliation

Start with the study index and resume guide (`../../../.scratch/leaf-animation/README.md`; historical local artifact not committed),
[Blender editing/export notes](../../../packages/kit/motion/ux-10-study.md),
paper exploration (`../../../.scratch/leaf-animation/paper-exploration.md`; historical local artifact not committed),
actual-size QA (`../../../.scratch/leaf-animation/qa/README.md`; historical local artifact not committed),
and sketch-flight learnings (`../../../.scratch/leaf-animation/sketch-flight.md`; historical local artifact not committed).
