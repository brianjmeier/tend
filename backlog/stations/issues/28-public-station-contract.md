# ST-28 — One public station contract

ID: ST-28
Status: done
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-02](02-the-name.md)

## Problem

The UI says Station and parts of the SDK already expose `defineStation`,
`StationConfig`, `StationProps` and `stations.*`, but `defineContext`,
`ContextProps`, `contextId`, older tool descriptions and example prompts still
teach a second name for the same Tend concept. This is a public contract and
prompt problem, not a global text replacement: an LLM context window and
React context keep their names.

## Outcome

One documented station vocabulary for authors, agents and users, with a
bounded compatibility contract for existing authored code.

## Acceptance criteria

- [ ] Inventory the exported `tend` SDK, descriptor catalogue, authoring types,
  examples and all agent-facing action descriptions. Publish a before/after
  list of actual public names; do not guess from the UI label.
- [ ] Amend `docs/rebuild-plan.md` first so its glossary and authoring examples
  name Station and specify the temporary aliases. Later implementation slices
  must follow that amended contract, not work around the old text.
- [ ] The canonical authoring surface uses `defineStation`, station props and
  `stations.*` consistently. Session movement, spawn, refs and action inputs
  use a station identifier where they mean a Tend station. Preserve the one
  descriptor catalogue and plain `async`/`await` authoring surface.
- [ ] Existing authored code using `defineContext` and related aliases either
  compiles under documented, deprecated aliases or gets a separately proved
  source migration before the alias is removed. No two independent verb
  implementations or duplicate agent tools are introduced.
- [ ] The nine agent-facing descriptions cited by ST-02 say station for the
  Tend unit. Tests prove that descriptions cannot read as LLM window guidance.
- [ ] A typecheck fixture covers both a new station author and an unchanged
  legacy author. Keep `context` for model context, React context and literal
  third-party APIs.

## Comments

2026-09-27 — The [station vocabulary migration audit](../rename-audit-2026-09-27.md)
maps current public aliases, source roots, daemon/renderer owners, schema 8
state and strict wire fields. It recommends fixing the public naming contract
and source dual-read rules before code/folder moves or a schema 8→9 write.
Canonical SDK/wire/config-root names and the compatibility window remain
Brian's decision; A-10 records that choice. No installed state was changed.

2026-09-26 — Brian chose Station for code as well as UI. Start with the
contract because the source and persistence tickets need a fixed target.

2026-09-30 — `docs/rebuild-plan.md`'s glossary names Station and lists the one-alpha aliases. The SDK, catalogue, agent tool names and descriptions say station; `packages/tend/src/aliases.test.ts` pins every alias, including the kit's `useContextView`.
