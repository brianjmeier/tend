# Context Builder

Retained from rebuild issue 19. Brian explicitly wanted the Context Builder
back after removing its coupling to the old architecture (2026-08-03).

## Intended outcome

An app affordance starts an ordinary agent session that interviews the user
and writes a context directory: entry, draw types and optional view. Ordinary
discovery activates it. The builder ships as user-owned template source and
uses the same SDK as every other session, without builder-specific routes or
session kinds.

## Current evidence

The shell's `add-context` palette action opens Settings. It does not start the
authoring session described above. No Context Builder template was found in
the shipped examples during cleanup.

- [Station Builder requirements](issues/01-context-builder.md).
- [Current shell action](../../packages/renderer/src/shell/Shell.tsx).
- [Shipped context templates](../../examples/contexts/).

## To decide together

The [context-authoring project](../context-authoring/spec.md) improves the
examples, responsive/design patterns, preview tools and skills this builder
uses. The builder consumes the same public workflow as a human author and
leaves ordinary editable code. It must show and verify the context across
surfaces, including authored sidebar presentation; generation alone is not
the completion criterion. These improvements do not all block initial CB-01 work.

The [workflow-visualization project](../workflow-visualization/spec.md) now
reaffirms demand for creating ordinary contexts on demand and evolving them with an
agent. CB-01 supplies individual context authoring; WF-05 composes that experience
into workflows. The sweep recommends the existing Add a context affordance and
empty Home, selecting the user's configured program/model and daemon machine.

The builder remains an ordinary editable template using the same preview and
configuration capabilities as any author. Demonstrate bootstrap with no existing
authored context and the complete create/preview/edit/apply flow from every
device class. The old numbered rebuild dependencies remain historical.

## Tickets

- [CB-01 — Create a context through an agent session](issues/01-context-builder.md)
- [CB-02 — Let authorized workers create and immediately use contexts](issues/02-worker-created-contexts.md)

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
