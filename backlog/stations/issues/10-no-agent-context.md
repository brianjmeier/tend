# ST-10 — A context that holds no agent: rows from elsewhere, verbs that are not spawns

ID: ST-10
Status: ready-for-agent
Type: research
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: WF-06
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Tiago at 35:59: a Shopify page where every order needs fulfilling; would Tend
show a list of orders. Brian at 36:45: "you can do that because the front end
is totally on the user side"; and at 42:08, "you can have something that
doesn't even call an agent." Backlog (Linear rows) and PRs already half-prove
it, but both spawn workers. Brian said he is too centred on agents to see
whether the SDK is already generic here.

## Outcome

The smallest context whose rows come from an external list and whose verbs
change that list without a session exists under `examples/`; every SDK gap it
hit is a ticket.

## Acceptance criteria

- [ ] One example context (orders, or any list with a state and two verbs):
  `every` reads the list, `view` draws the kit rows, two actions change the
  list, no `arrival`, no session ever created.
- [ ] Its `defineContext` call fits in one screen (ST-11's shape); the facts
  adapter and the two verbs are the only user code.
- [ ] Every place the SDK assumed a session (the desk door, the palette
  verbs) is listed with what happened; each gap that is not a
  one-line fix is filed.
- [ ] The example is a candidate native for ST-03's list only if Brian says
  so; by default it stays an example.

## Comments

2026-09-18 — Filed from the canvas (WF-06) into the Stations project.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#89 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Research probing SDK generality assumptions; genuinely ambiguous until the gaps are found.

Definition gaps:

- No example (orders or otherwise) exists yet under examples/ — confirmed unbuilt.
- Its promotion to a candidate native is gated on a future Brian decision with no trigger defined.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — There is no Inbox on main, and Brian removed the concept from the backlog, so the list of session-assuming places no longer names Inbox rows. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).
