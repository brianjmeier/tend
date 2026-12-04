ID: FG-21
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# Two programs serving one model name read alike on a Fallbacks map

**Why**: Found in the review of the Fallbacks editor (AFTER-101): two model cards of different programs that serve the same model name read the same words, so the person cannot tell which program a card runs on.

**What**: A model card names the program whose model it runs whenever two programs on that map list the same model name; a card whose name is the only one of its kind reads as today.

**How it is proved**: Through the map's description: two programs listing one model name, each card names its program; one program alone, the card is unchanged.

**Ref**: AFTER-101. `apps/app/src/settings/fallback-map.ts`.

## Comments
