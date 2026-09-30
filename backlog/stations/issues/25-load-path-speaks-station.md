# ST-25 — The sentences on a station's load path still say "context" and "defineContext"

ID: ST-25
Status: done
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-stations`)
Spec: [Stations](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [ST-11](11-define-context-one-screen.md) closing proof row #10 (the wording follow-up), carried past `defineStation`'s own refusals by the 2026-09-23 stations gap pass
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The 2026-09-23 gap pass on `claude/close-gaps-stations` moved `defineStation`'s own refusals to the
station vocabulary, including "A station id is required…" and "A station title is required…". Other
sentences an author meets while loading a station still use the old words:

- `apps/daemon/src/contexts/context-build.ts:212`: "The context file must default-export a
  defineContext({...}) value."
- The headings "The context could not be built" (`context-build.ts:259`, `:264`, `:296`) and "The
  context's top level failed" (`:206`).

An author who wrote `defineStation` in `tend.station.ts` then reads about a context.

## Outcome

Every sentence on a station's load path uses the station vocabulary. `defineContext` is mentioned
only as the deprecated alias, and `tend.context.ts` is still accepted.

## Acceptance criteria

- [ ] The listed sentences say station/`defineStation`. Tests pin the new text, including the
  `context-build` default-export refusal.
- [ ] Grep the daemon, `packages/protocol` and `packages/tend` for other author-facing "context"
  sentences on the load path. Move them, or list them in the PR with the reason each one stays.
- [ ] Consistent with [CA-05](../../context-authoring/issues/05-rules-not-ifs.md), which quotes
  these refusals.
- [ ] `check-types`, `check-deps`, `bun test packages/tend` and `apps/daemon/src/contexts` stay
  green.

## Comments

2026-09-30 — The load-path sentences say station and `defineStation` (`station-build.ts`); `defineContext` appears only as the deprecated alias.
