# Tendy roadmap and release gates

Updated October 7, 2026. Canonical issues are individual files in `issues/`;
the [scoped project map](projects.md) owns delivery boundaries, and this
phase map preserves milestone order and dependencies. Passing a prototype or a component
suite does not close a release gate.

## Scoped project entry

Use the [eleven project charters](projects.md) and
[NIGHT project map](../night-reliability/projects/README.md) to choose work.
Design delivery is TENDY-14 (done); the next unresolved UI contract is the
bounded TENDY-13 prototype. TENDY-15 is future visual adoption, with one PR
per shared-family or station slice. Milestone dependencies never require a
whole project to finish first: 05/07 → 08 → 10 remains acyclic.

## Current design request

Review [local HTML canvases](design-system-2026-10-07/index.html), the
[discussion and approval record](design-discussion-2026-10-07.md), and
[NIGHT integration](night-integration-2026-10-07.md) from latest fetched main
`26301a3e9` (NIGHT source unchanged from pinned `eefa7d2ae`). The palette and local companion direction are approved. The
component study is complete as design evidence; production tokens, native
interaction and policy gates remain. Existing NIGHT-04/05/06/12 own feed and
implemented-double integration; no duplicate Tendy bug tickets are filed.

## Preserved implementation frontier

**Question boundary: actual phone editing.** TENDY-05 and TENDY-06 have small
draft PRs targeting `codex/tendy-companion`: [#532](https://github.com/brianjmeier/tend/pull/532)
and [#534](https://github.com/brianjmeier/tend/pull/534). Exact local verification
passes; GitHub jobs could not start because of account billing/spending limits.
Actual Goals desktop proof passes, with final small UI retakes/PR pending. The
isolated bridge works, but scaled mobile Goals editing is unusable; TENDY-08
remains parked while the broader station/board interaction is prototyped. The installed
alpha.75 build remains separate.

| Ticket | Outcome | Status | Depends on |
| --- | --- | --- | --- |
| [TENDY-01](issues/01-revisit-companion.md) | Product/release coordination and onboarding | ready-for-agent; umbrella, not implemented | Child evidence |
| [TENDY-05](issues/05-integrate-live-view-contract.md) | Coherent strict shape/link integration, green types, durable round-trip | done; isolated candidate | Existing WIP |
| [TENDY-06](issues/06-prove-inherited-assistant.md) | Same inherited instance reachable with history/draft/authority intact | done; draft PR #534 | 05 for combined candidate |
| [TENDY-07](issues/07-live-goals-today-board.md) | Real authored Goals inside existing Day-owned board | ready-for-agent | 05 |
| [TENDY-03](issues/03-session-tending-controls.md) | General per-session tending, bounded termination, persistent Pause | needs-triage; accepted decisions, policy design remains | Current-policy inventory; coherent action contract |
| [TENDY-04](issues/04-instance-appearance.md) | Many-instance visual grammar and simpler labels | needs-triage; visual study complete, production proof open | Accepted decisions; actual instance/status facts |
| [TENDY-08](issues/08-isolated-mobile-live-views.md) | Named live views through the existing isolated mobile bridge | needs-info; actual editing host preference | 05, 07, 13 decision |
| [TENDY-09](issues/09-guarded-work-review.md) | Changed-facts/unknown-outcome work review with honest action semantics | needs-triage; later extension | 07 and owner-side basis contract |
| [TENDY-10](issues/10-board-station-portability.md) | PR and unrelated plugin portability, broader station surface proof | needs-triage; later platform gate | 07, 08 |
| [TENDY-11](issues/11-station-authoring-and-repair.md) | Reviewable built-in selection and authored station repair/building | needs-triage; later product research | 06, 10; existing stock/customization backlog |
| [TENDY-12](issues/12-interruptions-and-handback.md) | User-controlled interruptions and immediate handback | needs-triage; later prototype | 03, 06; preserve current Needs me first |
| [TENDY-02](issues/02-promote-mcp-or-tool.md) | Shared daemon-hosted upstream MCP/tools | needs-triage; P3 explicitly deferred | Separate generic SDK/client amendment |
| [TENDY-13](issues/13-station-board-interaction.md) | Runnable station/board navigation/editing contract | ready-for-agent; prototype only | Approved visual reference 14 |
| [TENDY-14](issues/14-design-language-library.md) | Portable local design-language library | done; design artifact | Retained review evidence |
| [TENDY-15](issues/15-shared-kit-station-rollout.md) | Shared UI and eight station visual adoption | needs-triage; future production | 14; resolved interaction only where encountered |

Policy/appearance design can proceed alongside integration. Do not have two
workers rewrite the same Day controller/view. Composition and portability do
not need new workflow paths in Tend core.

```mermaid
flowchart LR
  I[05 Strict integration] --> C[06 Inherited continuity]
  I --> G[07 Real Goals element]
  G --> M[08 Isolated mobile]
  J[13 Interaction contract] --> M
  G --> R[09 Guarded work review]
  G --> P[10 Portability]
  M --> P
  D[03 Tending policy] --> E[General Tendy release]
  V[04 Visual instances] --> E
  C --> E
  G --> E
  M --> E
```

## Evidence boundaries

**First useful vertical slice:** inherited instance + one real editable Goals
component, model-independent source updates, retained focus/layout/draft and
an independently verified effect. This is a demonstration, not proof that all
station UIs have been converted.

**General tending claim:** TENDY-03 additionally proves A tended while present,
B not automatically enabled by backgrounding, bounded agreed termination,
Pause overriding every rule across restart, no duplicate rule effects, and
preserved legacy AFK claims/epochs/current authority. Process liveness alone
never proves coverage.

**Multi-device claim:** isolated mobile registry mounting, touch/keyboard/focus
and reconnect evidence are required. Responsive browser captures alone do not
prove packaged enrollment or native sealed transport.

**Portability claim:** a real PR surface and unrelated plugin fixture prove no
Day/PR semantics were encoded into core. Existing station views stay usable
until the new surface meets the relevant contract.

## Keep separate

- Today's board and each conversation board have distinct existing owners.
- Source facts/actions and board layout have separate revisions/undo.
- Actual work, model proposals and confirmed outcomes have separate states.
- Visual identity, tending status and authority have separate meanings.
- Current Take and future exact-placement application have separate guarantees.
- Completed alpha.75 audit delivery and unverified Tendy WIP have separate provenance.

Each issue records acceptance and open choices. Update status only after its
own evidence exists; never close an umbrella because one prototype looks good.
