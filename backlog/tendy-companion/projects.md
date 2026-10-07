# Tendy — scoped projects

Updated October 7, 2026. Tendy is a program of independently bounded projects,
not one rewrite. Each project charter defines an outcome, responsible modules,
in/out scope, milestone dependencies, first slice and completion gate.
Existing ticket IDs/files remain canonical so draft PRs and historical proofs
keep their references. [TENDY-01](issues/01-revisit-companion.md) coordinates the
program; it is not another implementation queue.

| Project | ID | State | Canonical tickets |
| --- | --- | --- | --- |
| [Design language and specimen library](projects/design-language/spec.md) | TD-DESIGN | done | [TENDY-14](issues/14-design-language-library.md) |
| [Compact Tendy presence and source notices](projects/companion-presence/spec.md) | TD-PRESENCE | needs-triage | [TENDY-04](issues/04-instance-appearance.md), [TENDY-06](issues/06-prove-inherited-assistant.md) |
| [Station and board interaction prototype](projects/station-board-interaction/spec.md) | TD-INTERACTION | ready-for-agent | [TENDY-13](issues/13-station-board-interaction.md) |
| [Generic live station views and portability](projects/live-views-portability/spec.md) | TD-HOST | needs-triage | [TENDY-05](issues/05-integrate-live-view-contract.md), [TENDY-07](issues/07-live-goals-today-board.md), [TENDY-10](issues/10-board-station-portability.md) |
| [Native mobile station editing](projects/native-mobile-editing/spec.md) | TD-MOBILE | needs-info | [TENDY-08](issues/08-isolated-mobile-live-views.md) |
| [Shared UI and station visual rollout](projects/shared-ui-station-rollout/spec.md) | TD-ROLLOUT | needs-triage | [TENDY-15](issues/15-shared-kit-station-rollout.md) |
| [Per-session tending policy](projects/session-tending-policy/spec.md) | TD-POLICY | needs-triage | [TENDY-03](issues/03-session-tending-controls.md) |
| [Guarded work review and uncertain outcomes](projects/guarded-work-review/spec.md) | TD-REVIEW | needs-triage | [TENDY-09](issues/09-guarded-work-review.md) |
| [Reviewable station authoring and repair](projects/station-authoring-repair/spec.md) | TD-AUTHOR | needs-triage | [TENDY-11](issues/11-station-authoring-and-repair.md) |
| [User-controlled interruptions and handback](projects/interruptions-handback/spec.md) | TD-ATTENTION | needs-triage | [TENDY-12](issues/12-interruptions-and-handback.md) |
| [Shared MCP and tool promotion](projects/shared-tool-promotion/spec.md) | TD-TOOLS | needs-triage | [TENDY-02](issues/02-promote-mcp-or-tool.md) |

## Six UI/platform projects

The first six rows separate completed design artifacts, companion delivery,
interaction decisions, generic hosting, native editing and visual adoption.
The other five own tending policy, guarded actions, authoring research, user
attention policy and deferred tool sharing. A component family is a coverage
item, not a separate project.

## Dependency boundaries

Dependencies apply to named ticket/milestone gates, not whole-project closure.
The host sequence is 05 → 07 → 08 → 10, with interaction decision 13 → 08.
Mobile consumes the 05/07 milestones; it does not wait for portability 10.
Appearance consumes preserved continuity 06. Design delivery 14 is complete;
visual rollout 15 is future production work. General tending 03 and guarded
review 09 retain their own action/policy contracts.

[NIGHT’s seven scoped projects](../night-reliability/projects/README.md) repair
existing feed/double/results/diagnostic paths independently of a new general
tending policy or visual approval. Their canonical NIGHT-01–12 tickets are
adopted locally from checked main26301a3e9; no duplicate issues are filed.

Later Today composition beyond the single Goals proof is a follow-through
to scope after the interaction contract; it does not enlarge TENDY-07’s
completion gate or turn visual adoption into workflow implementation.

## Decisions — October 7, 2026

| Question | Brian's answer |
| --- | --- |
| Backlog-only rule | Lifted per project: code starts when Brian names a project or lane |
| Phase PRs | Merged into `codex/tendy-companion` (#532, #534 and the 81bf candidate) |
| `kind: "view"` versus BA-06 | Admitted as a station primitive, only on station-owned boards ([TENDY-05](issues/05-integrate-live-view-contract.md)) |
| How station UI opens | The TENDY-13 prototype decides |
| Take on a changed day | Exact or refuse ([TENDY-09](issues/09-guarded-work-review.md)) |
| Tending end-condition presets | An agent drafts them as rules, Brian approves ([TENDY-03](issues/03-session-tending-controls.md)) |
| Shared MCP/tool promotion | Stays deferred |
| Merge gate while GitHub Actions cannot start | Local types, tests and boundary checks are enough |

## Current next step and PR shape

Code starts per project when Brian names it. The next UI decision is the
bounded local station/board prototype (TENDY-13); palette/local-companion choices
are settled. Finish candidate Goal retakes after its constraints are known.
NIGHT’s ready repairs can use current UI without waiting for that decision.

Make one small PR per milestone/station and keep future phase PRs pointed at
`codex/tendy-companion`. Do not bundle the source/board/native/policy projects
into one conversion. The existing feature branch and candidate evidence remain
separate from a release or daily-driver installation.

## Tracking rules

One ticket has one primary project. Dependencies and reference links do not
create a second owner. Project completion follows its own gate; done design or
continuity milestones do not close unrelated runtime work. Open questions stay
in the charter that can answer them. Project readiness is not a command to
execute application changes from this backlog-only filing.

[Machine-readable project map](projects/project-map.json) ·
[Current evidence and handoff](HANDOFF.md) · [Historical phase roadmap](roadmap.md)

## Existing program owners

[Board](../board/spec.md) keeps geometry, direct manipulation, selection and ink.
[Board artifacts / BA-06](../board-artifacts/desktop-spec.md) owns the desktop
artifact working view, explicit HTML focus, scrolling and typed element
feedback for worker/session and existing station-owned boards. The station
interaction project tests live forms/mobile editing; the live-view host supplies
named source-bound components and consumes that workspace where applicable.
Neither duplicates BA-06’s desktop workspace/comment loop or treats its no-new-
shape-kind contract as approval of the historical candidate view shape.
Mobile does not wait for the whole desktop-artifact project to complete.
[Context authoring](../context-authoring/spec.md) keeps author-facing examples,
preview tooling and copy-owned component work; [Context Builder](../context-builder/spec.md)
keeps ordinary agent-driven station creation. [AL-01/02](../alpha-launch/spec.md)
keep stock packaging, first install, Customize and return. CAL-01 keeps calendar
connector/external-write safety; AL-05 keeps Tend’s own MCP catalogue delivery.
These projects consume those contracts instead of filing duplicate owners.

Shared source files are coordinated per slice: assign exact file ownership
before parallel implementation, and serialize competing edits.

| Hotspot | Competing owners | Rule |
| --- | --- | --- |
| `packages/renderer/src/boards/BoardCanvas.tsx` | TENDY-05/07 view hosting, BA-06, Board BD-* | One holder at a time; the view-shape question below is settled first |
| `packages/tend/src/catalogue.ts`, `index.ts` | TENDY-05 `view` shape, BA-06 typed element feedback | BA-06 says "no new shape kind"; decide whether `kind: "view"` is admitted before either lands |
| `DeskStage.tsx`, `pen.ts`, `board-delta.ts`, `apply-ops.ts`, `LazyBoardCanvas.tsx` | TENDY-05/07, Board BD-* | Serialize with the Board program |
| `packages/kit/src/design-system.css`, `kit/src/index.ts` | TENDY-04, TENDY-05, TENDY-15 | 05 → 04 → 15 |
| `packages/renderer/src/sessions/SessionSurface.tsx`, `app/App.tsx` | TENDY-04, TENDY-06 | 06 → 04 |
| Day `station.ts`, `tend.view.tsx` (ai-sharing) | TENDY-03/04/06/07/09, TENDY-15 R3, NIGHT-04–12 | NIGHT's order in its [hotspot table](../night-reliability/projects/README.md#one-owner-per-hotspot) first, then Tendy |
| `apps/mobile/web/src/isolated-view.tsx` | TENDY-08 only | BA-06 excludes mobile |

Day and other authored stations live in ai-sharing `brian-setup/tend/contexts/`;
`examples/stations/brian/` is a drifted sanitized copy. The Tendy candidate
edits Day inside that copy; a slice whose Day change should reach the running
station also ports it to ai-sharing. A project’s
responsible module list describes the seam, not permission to rewrite another
project’s behavior or mutate the installed station tree.
