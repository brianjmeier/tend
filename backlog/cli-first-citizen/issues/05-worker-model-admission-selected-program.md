# AG-05 — A Worker model is checked against its selected program

ID: AG-05
Status: ready-for-agent
Type: bug
Priority: alpha
Created: 2026-09-28
Spec: [Feature context](../spec.md)

## Problem

Alpha.52 computer-use QA selected OpenCode, the configured `tend`
repository, `main · fresh clone`, dev-brian, and the explicit
`opencode-go/gpt-5.6-luna` route for one approved disposable Worker.
`Start worker` refused before creating a session:

> Unknown or disallowed configured model. Call actions.workers.models and use its exact id.

The roster stayed at 12. The same Workers context's read-only
`actions.workers.models` returned 33 live Pi LiteLLM routes and **zero**
`opencode-go/` routes. Its `createModelCatalog.validateModel` chooses a live
conversation in the context without binding it to the program selected for
this start, then rejects an explicit route absent from that conversation's
catalog. A live Pi session must not decide which OpenCode route is admissible.
This is separate from CH-11's missing chat model-menu trigger.

## Outcome

The program selected in New Worker intake, or by the same authored start
action through the SDK, determines model admission. Syntax and the Worker's
repository/model policy still apply. Where that selected program has a
catalog, use its exact route identities; where it has none, do not reject a
route because a different program's catalog omits it. Let the selected
program's actual preflight/launch return its own precise refusal.
`actions.workers.models` must identify which program supplied the routes,
or accept a selected-program input; it must not present Pi's list as the
answer for an OpenCode start. No key or endpoint reaches the UI.

## Acceptance

- [ ] In a real Workers context with an existing live Pi conversation,
  select OpenCode and an explicit Go route through both UI and the same
  authored action. Pi's LiteLLM catalog cannot reject that route. The
  selected OpenCode program validates or launches it, with one durable
  Worker and no duplicate on retry.
- [ ] Pi starts still use their own exact catalog and policy. An unknown
  route or a policy-refused route gets the selected program's precise
  refusal before any workspace/session residue remains.
- [ ] Model discovery names its source program and preserves upstream route
  identity; same-name Fireworks and Venice LiteLLM routes remain distinct
  for Pi without granting those routes to OpenCode by accident.
- [ ] Installed computer-use proof uses one disposable OpenCode Go Worker in
  a fresh Tend clone, captures its visible one-sentence response and idle
  state, then archives only that Worker. No existing Worker is changed.

## Comments

2026-09-28 — Brian approved one disposable OpenCode Go Worker. The single
alpha.52 UI submission refused before creating it; intake was canceled and
Tend returned to Home. No retry or alternate model was sent. The exact
read-only `actions.workers.models` result was `status: ok`, 33 models,
zero OpenCode Go routes. The installed Mac and dev-brian daemons stayed
`alpha.52 / ready`; Workers remained at 12 sessions.
