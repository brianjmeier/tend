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
- [x] Model discovery names its source program and preserves upstream route
  identity; same-name Fireworks and Venice LiteLLM routes remain distinct
  for Pi without granting those routes to OpenCode by accident. Verified in
  reviewed alpha.53 code and local tests; installed-app proof remains below.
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

### Invocation contract for the fix

`contexts.start` already validates the selected program against the context's
machine and binds it to an unnamed conversation spawn. Its action also needs
to know that selection *before* accepting a durable Worker recipe. The daemon
stamps `ActionProps.start?: { program }` only for that invocation; ordinary
actions and loops receive no selection. This is read-only invocation context,
not a new SDK verb or an action input an agent can forge. Workers records the
chosen program in its launch recipe and names it on spawn, including replay
after activation replacement. Ordinary `actions.workers.delegate` calls use
the context's declared program. `actions.workers.models` takes an optional
`program` and reports `sourceProgram`; its live catalog must come from a
conversation on that program. A program with no matching live catalog is
validated by its own launch handshake and model configuration before a
session stands; a background launch records that precise refusal on its
Worker entry.

2026-09-28 — Reviewed alpha.53 implementation binds the selected program to
Worker admission and the authored launch recipe. `actions.workers.models`
accepts a program and identifies `sourceProgram`; a Pi conversation cannot
supply OpenCode's admission catalog. Local tests passed for an OpenCode Go
start beside a live Pi conversation and for the route identity/cost display.
The disposable alpha.53 Desktop preview started exactly one fresh-clone
OpenCode Worker on `opencode-go/gpt-5.6-luna`; it answered “Tend QA ready.”
and settled. Its private roster and checkout were verified, then that one
Worker was archived and its checkout removed. See
[Worker preview evidence](../../../.scratch/alpha53-worker-qa/2026-09-28-worker-preview.md).

The installed alpha.52 app was not changed or used to verify this fix. The
first acceptance item remains open for complete UI/action and retry proof,
the precise Pi/unknown/policy refusal item remains open for integrated proof,
and the last item explicitly requires installed computer-use QA. The
post-mobile five-shard run had one unrelated core failure that passed in a
separate core rerun; the packaged gate passed. This ticket stays open for
final combined and installed verification.
