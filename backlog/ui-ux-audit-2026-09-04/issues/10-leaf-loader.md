# UX-10 — Improve the leaf animation and use it as Tend’s shared loader

ID: UX-10
Project: Leaf animation
Workflow: {"stage": "implement", "implementer": "Astra", "reviewer": "Astra", "wave": 2, "needsSpec": true, "humanReview": true, "dependsOn": [], "definition": "Astra uses Blender through computer use to create the leaf animation, iterating on concrete previews with Brian. Coordinate tokens and integration with the design-system chat. Also create a distinct, more elaborate Blender animation for context loading, whole-app loading and application installation, with Brian preview checkpoints. Coordinate placements and install integration with Installation lane; UX-11 records reusable workflow learnings later. Latest visual direction supersedes the realistic study as a default: use Tend’s simple graphic language; treat skins/leaf-on-the-wind as separate work pending task organization.", "questions": "", "decisions": "This is also a HITL ticket. The idea is to have Astra with computer use use Blender to build the animation and I provide feedback.\n2026-09-14: Brian requested a separate elaborate animation for larger loading states (context, whole app, installation) and deferred reusable Blender workflow documentation under UX-11. This does not resume blocked computer use.\nBrian explicitly resumed: now Blender is open, continue. Connection blocker cleared; preview checkpoints remain.\nBrian visual feedback: a realistic leaf does not fit Tend’s default. Default animation should match the app’s simple graphic language. Keep realistic sprig as exploration only; variants/skins and leaf-on-the-wind work should be separate conversations. Task organization is pending with the animation supervisor; no default art approval inferred. Brian decision 2026-09-13: Use Blender's existing player for playback QA. Existing lane owns the simple graphic default; a new separate task owns optional skins. Brian directly authorized the Leaf lane to correct the preview: existing-logo-like leaf in the same graphic design language, physically traveling through wind with drift/lift/turn/flutter rather than anchored bending. Lane reports resuming preview work in reserved paths, preserving realistic sprig exploration. No app integration or art acceptance implied. Exported-file playback QA remains incomplete; Blender viewport inspection may support authoring. Brian likes the corrected traveling-leaf basics and directly requested a bounded art-direction subagent to reimagine it while preserving its essence. Leaf supervisor retains exclusive Blender execution and will produce one comparison preview. Baseline preserved as accepted-basics.mp4/.blend in its .scratch/leaf-animation directory. This is iteration direction, not final acceptance or app integration approval. QuickTime verification authorized; Brian says he already checked the preview. Keep human check distinct from future-iteration acceptance and full seam/device QA.\n2026-09-14 latest: prior A/B/C and green arrival study did not meet Brian’s direction. Use ivory paper, graphite sketch language, paper folds, short drawn wind strokes, and a forward-facing flying-carpet POV; land the camera into the app, then let the leaf drift into its top-left logo. Brian then explicitly paused and deprioritized this ticket; it is no longer a launch blocker. No further iteration until resumed.", "evidence": "See ../../../.scratch/leaf-animation/README.md for all preserved studies, QA, limitations, and resume steps.", "progress": "Paused and deprioritized by Brian on 2026-09-14. Preserve work in a draft PR; resume later. Latest study is sketch-flight.blend/mp4; no final art approval or app integration.", "task": "01a09d6d-b63a-7712-b413-9cc2e5b84ea0", "reviewTask": "01a09d43-0f50-7013-bf5f-56f1ec1464cb", "worktree": "/Users/brianmeier/.codex/worktrees/a85c/tend (base 41c5be9)", "pr": "https://github.com/brianjmeier/tend/pull/189"}
Status: ready-for-agent
Created: 2026-09-09
Paused: 2026-09-14 — deprioritized by Brian; resume only when requested.
Type: task
Priority: {"lane": "later", "rank": 61000, "note": "Brian paused and deprioritized on 2026-09-14; continue later. No longer a launch blocker.", "guidance": "Final art requires Brian’s review."}
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Brian (human)
Effort: high


## Current handoff — paused 2026-09-14

This decision supersedes historical launch-blocker and provisional art-selection
notes below. The ticket is unfinished, deprioritized, and preserved for later.

- Complete progress and resume guide (`../../../.scratch/leaf-animation/README.md`; historical local artifact not committed)
- Latest sketch flight (`../../../.scratch/leaf-animation/sketch-flight.md`; historical local artifact not committed): ivory
  paper, graphite contour, crease folds, forward rider camera, short wind lines,
  then camera landing and leaf docking into the top-left logo.
- Latest editable source (`../../../.scratch/leaf-animation/sketch-flight.blend`; historical local artifact not committed)
  and eight-second preview (`../../../.scratch/leaf-animation/sketch-flight.mp4`; historical local artifact not committed).
- Earlier traveling/circular studies, Astra xhigh A/B/C exploration, first filled
  arrival study, and actual-size/static-mode QA are retained and indexed.
- Brian liked the earlier traveling basics, but did not accept A/B/C or the green
  material as final art. The latest sketch version is also awaiting feedback.
- No shared loader replacement, app source change, final delivery-format choice,
  or platform acceptance is included. Larger context and installation studies
  remain future work, alongside whole-app arrival refinement.
- Reusable Blender learnings remain a separate deferred [UX-11](11-blender-workflow-learnings.md).

## Outcome

Improve the wind-blown leaf animation in dedicated animation software using
computer use, then use the agreed result consistently as Tend's shared loader.
The current animation and motion study are starting points, not a frozen design.

## Acceptance criteria

- [ ] Inspect the existing animation in motion at actual UI sizes. Improve it in
  animation software through computer use, and review moving alternatives or the
  refined result with Brian before final integration.
- [ ] Keep editable animation source, an appropriate exported asset, and clear
  editing/export instructions. Choose the application and playback/export format
  when tackling the work; the old Lottie format and exact timings are not binding.
- [ ] Check current loading sites and replace inconsistent or duplicated generic
  wait indicators with the shared loader. Preserve distinct activity, queued and
  determinate-progress meanings; use the old inventory as a starting point.
- [ ] Ensure the animation reads well at compact and full-page sizes, in light
  and dark appearances, without clipping or layout shift.
- [ ] Provide reduced-motion/static behavior and accessible status feedback.
  Animation must never delay completed work or keep controls disabled for polish.
- [ ] Verify actual playback, short and long waits, multiple loaders, completion
  and cleanup on the required macOS/Linux launch surfaces. Mobile-specific proof
  does not independently block this desktop-first launch.

## Implementation notes

Reuse the shared kit loader and motion assets. Recheck the installed animation
software when beginning; older notes mention Glaxnimate. Do not assume an old
installation or that a new runtime dependency is necessary. Scope any dependency
choice to the agreed playback needs rather than building an animation engine.

The earlier [motion study and inventory](../../research/2026-09-05-fable-design-audit.md)
are background inputs. Brian's request to improve the animation supersedes the
former requirement to exactly match that study and avoid new motion exploration.

## Comments

### Launch priority and animation direction — 2026-09-13

Brian: "prioritize. I also think we should make this animation better with an
animation software and computer use". This is a launch blocker with the active
scope above. This triage update does not implement or claim a new animation.


> *This was generated by AI during triage.*

2026-09-05 — Brian supplied the completed loader inventory and motion study.
Merged into the Fable implementation scope; application code remains unmodified.

### Freshness review — 2026-09-13

Partly delivered. `packages/kit/motion/leaf-loader.ts`, JSON asset, loader component/tests are shipped. The ticket's 31-site migration, seven preserved non-loaders, reduced-motion/device evidence, and edit/export instructions remain.

Source: coordinator’s 2026-09-13 backlog freshness audit (historical handoff; report not included in this branch), checked against main `187fdac850517df89fdc86812f274d5506ace099`. No product suites or device checks were rerun for this update.

## Delivery decision — 2026-09-13

Astra uses Blender through computer use to create the leaf animation, iterating on concrete previews with Brian. Coordinate tokens and integration with the design-system chat.
Latest saved Brian decisions govern any conflicting historical proposals above.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent (paused)**.
Ranked **#104 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Brian (human) · high effort — Blocked on Brian's iterative visual-direction decisions; an agent can prepare the 31-site migration and reduced-motion/device evidence work once art is approved, and should first check the three unmerged related branches for salvageable work.

Out of date:

- packages/kit/motion/leaf-loader.ts, leaf-loader.json and a loader component exist (packages/kit/src/loader.tsx) — the shared component is built, consistent with the ticket's own 'Partly delivered' freshness note; the 31-site migration itself is not evidenced in the tree beyond the loader component's existence.
- Remote branches origin/codex/drop-leaf-loader-rawr, origin/codex/defer-leaf-animation and origin/fix/leaf-stays-in-its-box exist but are not merged to main and not referenced by the ticket — worth checking before resuming, since one may already contain unmerged migration or fix work.

Definition gaps:

- The ticket is unusually well self-documented (extensive Comments/Workflow JSON tracking Brian's iterative art feedback), so remaining gaps are less about definition and more about scope size: the 31-site migration, reduced-motion/device evidence, and edit/export instructions are still explicitly open per the 2026-09-13 freshness review embedded in the ticket.

Needs Brian:

- Final art direction and default-animation acceptance is explicitly Brian's; ticket is paused until he resumes it.
- Brian should say whether the three unmerged remote branches (drop-leaf-loader-rawr, defer-leaf-animation, fix-leaf-stays-in-its-box) contain work that should be reviewed/merged before resuming.

Split: Split into (a) resume Blender art iteration with Brian (human-in-the-loop, stays paused until resumed) and (b) once art is accepted, the mechanical 31-site loader migration + reduced-motion/device evidence (agent-doable, sonnet/fable).

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, before leaving).
