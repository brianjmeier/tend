# Remove workflow interpretation from Tend core

Status: resolved
Owner: storage, ui_boundaries
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Replaced PR/worker/ticket JSON inference with explicit authored inbox(draw) and view present(ctx) projectors. Durable inbox validation occurs outside the writer, then commits atomically with draw. Presentation is renderer-local; generic fallback handles missing/invalid projections. Explicit wire parentId overrides inferred authored grouping. Examples own workflow-specific projection. Public SDK subpaths preserved and no SDK verbs added.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.
