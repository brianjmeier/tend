# Next goal — Tendy and stations as live boards

Requested by Brian after the combined build's QA. Start this as the next active goal once the delivery goal is actually complete; the current goal has not been replaced or marked complete.

## Objective

Make Tendy a continuous assistant available across Tend, inheriting Day's existing conversations, identity and current powers. Keep daily planning in Today. Prove a generic interactive live board element and compose Today from authored Goals, Agenda and Needs me elements, then bring the existing PR work-review interaction into that same host. Use this proof and reviewable prototypes to refine Tend's product shape and release criteria with Brian and the Day chat's Astra design partner.

## Milestones

The inherited-Tendy release proof and board-platform portability proof are separate. The first release is not gated on converting PRs or proving an unrelated plugin. Milestones 4–5 broaden the platform only after the inherited assistant and one real Today interaction work. See [the release shape](release-shape.md), including the current Take action's placement semantics.

1. Inventory and preserve the existing Day assistant, conversations, memory, settings, refs, grants and outstanding work. Introduce Tendy's presence and Today naming without duplicating the assistant or broadening its powers.
2. Prove one real live board element, then one existing revision-validated action with a retained editable draft. Reuse authored views, projections and actions; keep domain semantics out of Tend core.
3. Compose Today from stable collection elements and ordinary annotation space. Preserve the person's layout, focus, drafts and source identities across updates and restart.
4. Host PR work reviews and an unrelated plugin fixture to test the boundary beyond Day. Preserve station views until the generic host proves the required behavior.
5. Run model-outage, stale/out-of-order response, authority/revocation, uncertain action outcome, multi-view ownership, resource cleanup, accessibility and actual mobile interaction proofs. Measure rendering separately from provider/model latency.
6. Refine stations, built-in defaults, interruption rules and release scope through concrete product questions and adversarial/pro reviews. Preserve proposed alternatives and decisions with before/after visual evidence.

## Existing framing

Audience priority: technical solo builders, then small teams, then broader use. Built-in stations provide convenience for developers. The promise is visual communication with agents, involvement when it matters, and reviewable delegation when it does not. Interruption policy belongs to the user. V1 starts with what Day can do today, rather than expanded replacement or shell authority.

Normal Goal editing, block interaction, request responses and source refreshes require no model call. Tendy contributes reasoning and proposed compositions asynchronously. gdp-ts is optional internal inspiration, not an adopted dependency or a substitute for runtime authority/freshness.

See [the user decisions](framing-2026-10-06.md), [live board contract](live-board-elements/spec.md), [adversarial review](live-board-elements/adversarial.md), and [existing visual prototype](experiment/index.html).

The Day chat is the only external collaborating chat. Other referenced chats remain read-only context. Use isolated development state and preserve the daily setup. Questions and decisions remain documented; routine implementation does not invent approval checkpoints.
