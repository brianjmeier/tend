# Easier context authoring with ordinary code

## Motivation and confirmed constraints

Brian finds contexts too hard to build: matching Tend's design, adapting to
different screens and panes, integrating with the sidebar, and discovering
quirks all require too much work. Improving this is a product goal alongside
the Context Builder agent, not merely a better prompt for that agent.

Keep ordinary TypeScript and React, arbitrary behavior and layout, and the
shadcn-style distribution model: import defaults or copy working source and
change anything. Convenience must remain optional. A constrained schema,
mandatory layout vocabulary or proprietary visual builder would miss the goal.
User changes must survive; copied source is never silently regenerated or
overwritten. Tend renders authored meaning and does not infer workflow roles.

## Current foundations and friction to investigate

This is a source review, not a completed usability or device audit. Brian's
reported difficulty is confirmed; individual causes still need reproduction.

| Foundation | Evidence | Question for the project |
| --- | --- | --- |
| Shared tokens, text voices and copy-owned kit components | [Design system](../../docs/design-system.md), [shared and authored components](../../docs/design-system.md#shared-and-authored-components) | Can authors discover and compose the right patterns without studying Tend internals? |
| Arbitrary React region and optional Desk, shared draw types and action dispatch | [Public view types](../../packages/kit/src/view.tsx), [view loader](../../packages/renderer/src/contexts/RegionView.tsx) | Are host sizing, scrolling, action placement and optional capabilities clear and easy to use correctly? |
| Explicit sidebar/navigation projection through `present` | [Presentation guide](../../examples/ui/presentation.md), [sidebar model](../../packages/renderer/src/shell/sidebar-model.ts) | Can authors keep page, desk, navigation and actions coherent without duplicating logic or learning hidden conventions? |
| Context-source utility compilation against shared design tokens | [Style compiler](../../apps/daemon/src/contexts/context-view-styles.ts) | Are source scanning, shared imports, style scope and rebuild failures understandable? |
| Copyable contexts and a visual fixture harness | [Examples](../../examples/contexts/), [fixture view builder](../../tooling/visual/fixture-views.ts), [visual fixtures](../../tooling/visual/src/visual-fixtures.ts) | Can an arbitrary user context be previewed as easily as Tend's own fixtures? The current fixture builder lists specific context IDs and defaults to Brian's authored source path. |

The sidebar currently consumes a presentation projection; it is not simply the
full region rendered narrower. Cover that projection and actual narrow panes
separately. A wide desktop window can still contain a narrow pane, so viewport
breakpoints alone are not sufficient evidence of responsive behavior.

## Proposed direction

1. Reproduce authoring tasks and record the concrete friction. Separate missing
   examples, tooling gaps and primitive defects; fix each at its proper owner.
2. Supply a small set of complete, editable examples: consistent typography,
   spacing, controls and states; adaptive region/desk layouts; matching authored
   navigation. Build on existing kit source. Users may replace every choice.
3. Make the edit-preview-correct loop accessible to humans and agents using the
   actual view compiler, tokens and host integration. Preview fixture data,
   widths, appearances and interaction states without running live workflow
   actions. Reuse the existing harness where useful; decide the entry point
   after the friction audit rather than preselecting an app or CLI feature.
4. Provide concise author guidance and editable agent skills that use those
   same examples and previews. The builder must show the result and discuss
   tradeoffs with the user, verify it across surfaces, and leave ordinary code.

A first proof should take a copied context, change its draw shape and behavior,
give it a custom view and navigation, then verify desktop, narrow split pane,
sidebar and phone behavior in both appearances. Include long content, empty,
busy and failed actions, keyboard use and touch. Record effort, corrective
iterations and remaining workarounds; compare the same task before and after.
Do not claim automatic responsiveness for arbitrary user code.

## Relationship to other projects

- [CB-01](../context-builder/issues/01-context-builder.md) supplies the agent
  authoring experience. This project improves the authoring tools and material
  both that agent and a person use. CB-01 can begin without waiting for every
  improvement; it must not invent a separate privileged authoring path.
- [Configuration without forks](../configuration/spec.md) owns broader missing
  customization boundaries. Escalate a concrete blocked customization there;
  do not disguise a core limitation as an author skill problem.
- [WF-05](../workflow-visualization/issues/05-authoring-and-retention.md) consumes
  these tools for stages and workflows, while general contexts remain supported.
- [Visual pairing](../session-sheets/motivation.md) governs how an agent shows
  and discusses its work. [UX research](../ui-ux-audit-2026-09-04/spec.md) can
  contribute cross-device findings; this project's focus is author effort.

## Open decisions

Choose the first representative authoring tasks with Brian, the smallest set
of examples, and where preview is most useful. Determine whether public host
capabilities need changes from demonstrated failures. New APIs, a component
registry and automatic update/merge tooling are not assumed requirements.

## Tickets

- [CA-01 — Audit and measure context-authoring friction](issues/01-authoring-friction.md)
- [CA-02 — Ship editable examples that fit Tend across surfaces](issues/02-editable-examples.md)
- [CA-03 — Preview arbitrary contexts across layouts and states](issues/03-context-preview.md)
- [CA-04 — Teach and verify context authoring for humans and agents](issues/04-authoring-guidance.md)

## Ephemeral contexts are a required capability

A worker may need a context that did not exist when work began. Its current
context can expose an authored tool to create that context on disk, activate or
hot-reload it and use it immediately. Brian's personal Workers configuration
will expose this capability to every worker; Planner will not. Tend does not
special-case either name or require a separate builder session.

These are ordinary contexts created as needed, optionally kept or removed by
user/authored code. They are not a new ephemeral type or workflow/run entity.
Creation does not automatically grant broader actions. Each context explicitly
defines its tools and behavior.

[CB-02 — Let authorized workers create and immediately use contexts](../context-builder/issues/02-worker-created-contexts.md)
proves the source → activation → usable destination path, including edits/reload
and move/spawn. Existing discovery is a foundation, not proof of a complete
agent-facing authoring path. Every proposed new SDK verb must be presented to
Brian and explicitly approved before implementation. Do not bypass that rule
with special endpoints or implied powers. Context configuration determines
whether an already-approved capability needs human input during ordinary use.

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [CA-05 — A context's sections are born or refuse in their own words](issues/05-rules-not-ifs.md) | needs-triage |
