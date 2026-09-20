# ST-13 — A context without a view: the default decided face

ID: ST-13
Status: ready-for-agent
Type: task
Created: 2026-09-18
Blocked by: [ST-12](12-determinism-line-adr.md)
Spec: [Stations](../spec.md)
Was: new; rewritten 2026-09-18 from "words-only improver in prs" after Brian's simplification lens

## Problem

Every context of Brian's carries a face — view, page, presentation, region —
and the face is about half of it: prs 1,337 of 2,707 lines, backlog 1,568 of
3,253, workers 2,165 of 3,956, retrospective 529 of 1,066, tunnels 119 of 415.
The `poc/dynamic-station` proof showed a render can be decided from facts, but
as built it would sit beside a context's face, not replace it, and it let a
model choose verbs, which [ST-12](12-determinism-line-adr.md) forbids. Brian's
ask (2026-09-18): deciding a render is fine for some things, as an option, and
only if it is on the simplification path — it must delete code per context
while adding one mechanism once, and a context that wants its own view keeps
it untouched.

## Outcome

A context that ships no view gets a face from Tend: its rows drawn from the
facts it hands over and the actions it declares. Two steps, the first with no
model at all.

1. **Deterministic default face.** Rows are the context's facts; each row's
   verbs are the actions whose guard holds for it (the guard is the action's
   own `when` predicate, deterministic); needs-you is a fact (`asks`), never a
   judgment; plates come from the guards in a fixed order (needs you · working
   · settled · later); the headline is a template over named fact paths. No
   endpoint, no port. A context opting in deletes its face.
2. **Optional model for words and order.** Behind a per-context switch, off by
   default: a model rewrites the state word and the second line, each with a
   fact-path citation verified by code, and orders rows within a plate. It
   never chooses a plate, a state or a verb. Decides only when the facts'
   fingerprint changes; 5 s timeout; last-good render, then step 1. Needs
   [ST-16](16-inference-endpoint.md) for anything but Brian's own repos; the
   Decider port from `poc/dynamic-station` moves into Tend once, not into any
   context's lib.

First customers: tunnels (119-line face), retrospective, and the no-agent
context of [ST-10](10-no-agent-context.md), which is born without a view.
prs, backlog and workers keep their faces; they may opt in later, one at a
time, each deletion a PR.

## Acceptance criteria

- [ ] A context with facts and guarded actions and no `tend.view.tsx` draws rows in the kit's grammar on desktop and phone, with verbs only where a guard holds.
- [ ] Tunnels ships on the default face and its view files are deleted; the row count on screen and the verbs available are unchanged, proven by its existing tests.
- [ ] Step 2 is a switch in the context's settings, off by default; with it off no network call is made; with it on and the endpoint down, the page is step 1's within 5 s.
- [ ] Every model-written line cites a fact path that exists; a line that does not is dropped, not shown.
- [ ] The mechanism is one module in Tend; no context imports a decider.
- [ ] concepts.md gains one sentence: the default face is Tend's; a context's own view is the context's.

## Comments

- 2026-09-18 — Rewritten from "words-only improver in the prs context behind a
  switch". The earlier shape added a mechanism beside prs's face; this shape
  removes faces for contexts that opt in and leaves the rest alone. The Jev
  spike (ST-17) decides nothing here: step 1 has no model, and step 2's model
  is any endpoint the port accepts.
