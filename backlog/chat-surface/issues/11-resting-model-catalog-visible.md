# CH-11 — A Pi Worker can open its model catalog from chat

ID: CH-11
Status: ready-for-agent
Type: bug
Priority: alpha
Created: 2026-09-28
Spec: [Chat surface](../spec.md)

## Problem

The installed alpha.52 backend serves a fresh, selectable resting Pi catalog
with 33 LiteLLM routes. It includes separate
`fireworks/global/deepseek-v4-1-flash` and
`venice/us/deepseek-v4-1-flash` rows with their own input/output rates.
Computer-use QA opened eight distinct existing Pi Worker desks and found only
the `Provider: Pi` program switch, never a model-name button or Model menu.
The board snapshot records a model for seven of the 12 Pi sessions, so at
least some model-bearing desks were in that eight-desk sample. The route list
and prices are available in the SDK but not reachable in those chat views.

The New Worker intake also has a free-text `provider/model` field. Keep its
behavior distinct from this chat-menu bug; decide separately whether intake
should offer the same catalog.

## Outcome

An existing Pi Worker, including one resting or without a currently named
model, can open its program's model catalog from the chat composer. One
combined Provider and model control has provider tabs; browsing a tab does not
switch the conversation. Clicking a named model in another provider's tab
changes program and model in one atomic SDK operation. The menu prints the
upstream route and input/output cost beside each model name, so same-name
Fireworks and Venice DeepSeek choices are unmistakable. Browsing does not
revive a resting session, run a turn, or refresh credentials outside the
authored hourly cache policy. Selection refuses stale, unselectable rows and
unsafe switches before changing the conversation.

## Acceptance

- [x] Reproduce the missing control through the installed Workers desk
  composition, not only a standalone `ModelMenu` unit test. Determine whether
  a blank stream model, lost board glance, authored footer, or visibility rule
  hides the trigger.
- [x] Show a combined Provider and model trigger when a Pi catalog exists
  even if no model name is currently displayed. Keep the selected model
  truthful; do not invent one
  to make the button appear.
- [x] Show both DeepSeek routes with distinct upstream provider labels and
  input/output rates in the reviewed alpha.53 menu. Use one combined tabbed
  provider/model control, as Brian ruled, instead of separate selectors.
- [x] Browsing provider tabs changes only the menu; clicking a named model
  on another tab makes one atomic program/model change, while refusal keeps
  the previous conversation intact. Covered by local alpha.53 tests.
- [x] Prove resting catalog reads are cache-only and do not wake a Worker or
  send its credential to the UI. Preserve the one-hour refresh policy.
- [ ] Run an installed computer-use check on a Pi Worker: open the menu,
  inspect route/provider/cost, close without choosing, and verify the Worker
  remains at rest.

## Comments

2026-09-28 — Alpha.52 E2E evidence: the local user-scoped
`sessions.agentInfo` read for a stopped Pi Worker returned 33 cached models,
`stale: false`, `selectable: true`, and the distinct Fireworks
($0.22/$0.66) and Venice ($0.375/$1.50) DeepSeek rates per million tokens.
No credential command ran for that cache read. Eight existing Worker desks
were inspected through computer use without changing a model or sending a
prompt; none exposed the Model menu. The app was left on Home.

2026-09-28 — Brian ruled for one combined provider/model dropdown with tabs,
like T3 Code: one click on a named model in another provider tab switches
both program and model. The reviewed alpha.53 renderer implements that
control. The old footer hid its separate Model press when the stream/glance supplied
an empty displayed model, even when a resting Pi catalog was available. Local composition tests now pass for an
unnamed resting Pi model trigger, tab-only browsing, one atomic cross-program choice, refusal without
changing the current conversation, and distinct Fireworks/Venice route and
price rows. A resting source that cannot safely supply switch history
refuses before waking or changing its epoch; a target without a safe named
model catalog cannot offer a named model click. See
[Worker preview evidence](../../../.scratch/alpha53-worker-qa/2026-09-28-worker-preview.md).

The isolated alpha.53 Desktop preview opened the combined menu read-only on
its disposable OpenCode Worker; it did not perform a model change. The
installed alpha.52 Pi Worker was inspected for the original defect, but the
new alpha.53 menu has not been checked in the installed app. The last
acceptance item remains open, as do final combined gates (the post-mobile
five-shard run had one unrelated core failure, then a clean core rerun).
This ticket stays open for installed computer-use verification.
