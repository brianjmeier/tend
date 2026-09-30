# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase. Layout: **single-station**, rooted at `tend/`.

## Before exploring, read these

- **`tend/docs/rebuild-plan.md`** — the law. It is both the glossary (station / session / card / canvas / verb) and the authoritative product contract; treat its sections the way you'd treat ADRs. It absorbed the old `STATION.md` and `core-direction.md`, which were deleted in the 2026-08-02 demolition.
- **`tend/.scratch/fresh-canvas/map.md`** — what is currently being demolished or rebuilt, and every decision Brian has closed along the way.
- **`tend/docs/adr/`** — read ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## Use the law's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `tend/docs/rebuild-plan.md`. Don't drift to synonyms it explicitly avoids (e.g. "group" is not a Tend concept; "workflow" is user configuration, never a Tend product concept; "attention" is user code drawing, never something Tend can do).

If the concept you need isn't in the law yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`). A concept earns a place in Tend only by becoming a new verb Brian adds to the list.

## Flag ADR conflicts

If your output contradicts an existing ADR or a section of `rebuild-plan.md`, surface it explicitly rather than silently overriding:

> _Contradicts rebuild-plan §"Tend interprets nothing" — but worth reopening because…_
