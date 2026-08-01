# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase. Layout: **single-context**, rooted at `tend/`.

## Before exploring, read these

- **`tend/CONTEXT.md`** — the Tend vocabulary (context / session / canvas). This is the glossary.
- **`tend/docs/core-direction.md`** — the authoritative product contract; treat its approved sections the way you'd treat ADRs.
- **`tend/docs/adr/`** — read ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `tend/CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids (e.g. "group" is not a Tend concept; "workflow" is user configuration, never a Tend product concept).

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR or an approved section of `core-direction.md`, surface it explicitly rather than silently overriding:

> _Contradicts core-direction §UI ("workflows are user configuration") — but worth reopening because…_
