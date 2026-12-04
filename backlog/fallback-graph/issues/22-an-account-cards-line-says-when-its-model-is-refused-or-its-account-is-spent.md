ID: FG-22
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# An account card's line says when its model is refused or its account is spent

**Why**: Found in the review of the Fallbacks editor (AFTER-101): an account card's "Runs …" and "On a security block, runs …" are written from the map alone, so they name a model the role's fence refuses, or an account that is spent, as if it would run.

**What**: The card's line is asked of the same rule routing follows, with the fence and whether the account is free: when the fence refuses the model it says so, and when the account is spent it says so and until when, in whole words.

**How it is proved**: Through the map's description: a fenced model, a spent account, and a free one each read what routing would do.

**Ref**: AFTER-101. `packages/protocol/src/fallback-maps.ts`, `apps/app/src/settings/fallback-map.ts`.

## Comments
