ID: FG-23
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A card says where a security block moves it, by the rule routing follows

**Why**: Ruled in the review of the Fallbacks editor and not built: a card that serves no security target is moved by code written inline in the daemon's routing, so the page cannot say where it would go without a second copy of that rule.

**What**: The walk that picks the account for a security block moves beside the other routing rules as one function the daemon and the page both call (the daemon with free and allowed by the fence, the page with every card). The card then reads where a security block moves it, with the program, account and model by their shown names. The daemon's security branch gets its own routing test first.

**How it is proved**: A routing test of the security move, red first, unchanged in behaviour; through the map's description, a card with no security target reads the account routing would take.

**Ref**: AFTER-101, the builder's ruling 6 in its report. `apps/daemon/src/models/routing.ts` (`decide`, `inMapOrder`), `packages/protocol/src/fallback-maps.ts`.

## Comments
