# Fable review against the live design artifacts

Brian reported on 2026-09-05 that Claude Code and the Claude app had been on different accounts, preventing CLI access to the artifacts, and that he has corrected the accounts. Add this review to final integrated UI acceptance. Earlier local export comparisons remain evidence about those exports; they do not prove authenticated access to the current live artifacts.

## Inputs and source precedence

- [Tend Design Audit — final 42 proposals](https://claude.ai/code/artifact/5f83af84-3dc2-4b38-afac-bd902d6b8297?org=349ce479-cb17-468c-9749-7b605e085cc3): primary source for the current proposal work, including the Proposals page, visual studies, Loaders and LoaderMotion.
- [Tend Audit and Explorations](https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73?org=349ce479-cb17-468c-9749-7b605e085cc3): retained Files, Editor, Browser and Board Cards explorations. Use their current ticket scope, not unrelated historical explorations.
- [Earlier Stage 2 handoff](https://claude.ai/code/artifact/dd60949d-42b9-407d-9c32-e2e383a14fa4): background where the final proposals do not supersede it.

The existing [proposal ownership map](2026-09-05-fable-design-audit.md) and [success contract](../success.md) define scope. Do not replace the live artifacts with a new prose design specification.

## Execution order

1. Fable opens the exact primary and exploration URLs through its now-aligned authenticated account. Record whether each artifact actually opens, its visible title, pages/studies inspected, and any available revision or update identity. A login wall, cached local export or remembered design is not a successful access check. If access still fails, report the exact failed access and keep this gate pending; do not work around authentication.
2. On the final integrated candidate, capture the affected app states at matching viewport, content, theme and interaction state. Compare against the live artifact itself. Retain side-by-side evidence and identify the proposal/study plus source URL for every verdict. Check motion in playback, not only still frames.
3. Review in the bounded groups below as their implementation dependencies are ready. Fable owns visual judgments and any frontend corrections; Codex independently verifies behavior, accessibility, integration and code. Preserve the two-implementer limit and the existing single-cleanup/review discipline.
4. After repairs, recheck affected states and record intentional adaptations explicitly. Carry unresolved visual differences into their owning tickets. Finish with the integrated desktop, phone and iPad comparison; keep native keyboard, physical camera and other physical-only proof distinct.

## Review map

| Batch | Ticket owners and artifact coverage | When |
| --- | --- | --- |
| Shared UI and motion | UX-08: TDA-07/13/20/30/31/32/38/39/40; UX-10: TDA-26–29, Loaders and LoaderMotion | After the shared UI candidate's final correction; first verify live artifact access and compare its source with the earlier local exports. |
| Entry, recovery, navigation and touch | UX-04: TDA-04/17/18; UX-09: TDA-01; UX-05: TDA-14/21/22/23/33/34; UX-01: TDA-15/16/25/42; UX-03: TDA-19 | After the corresponding integrated surfaces and recovery states are runnable. |
| Authored contexts and conversation | CA-02: TDA-02/03/05/11/35/41; CFG-01: TDA-06/08/09/10/12/24/36/37 | After editable examples and conversation configuration are integrated. |
| Files, editor, browser and board evidence | SS-01–05 and WB-04/05 retained explorations | After each real file/browser/edit/review/evidence flow works; include selected, pending, stale, failed and recovery states. |
| Final integrated sweep | All groups above on desktop, phone and iPad | Before final acceptance and isolated runnable handoff. Reuse verified unchanged evidence only when source and candidate identity still match. |

## Required review record

For each checked proposal or exploration: exact artifact link and page/study, current candidate commit/manifest, matched app state and viewport, comparison captures or motion recording, pass/difference/adaptation verdict, owning ticket for a difference, and affected recheck after repair. Record authenticated live-artifact access separately from local export rendering and from native device behavior.

Status, updated 2026-09-06: Brian completed `/design-login`. A fresh read-only
Fable CLI check reached DesignSync: `list_projects` returned an empty list, and
`get_project`/`list_files` for both artifact IDs returned HTTP 404. The earlier
authorization refusal is resolved, but content access remains unverified.
Project type, visibility and artifact-to-project mapping require investigation;
none is yet an established cause. Chrome still lists both exact artifact tabs,
but fresh content reads failed with `Debugger unattached`. Agents should research
the supported artifact access route and browser connection before requesting
another login. The earlier report at
`/private/tmp/tend-shared-ui-final-visual/live-artifact-review.md` remains historical
evidence, not current authentication status. Full live-artifact comparison is
still required and no UX ticket is closed by this access check.
