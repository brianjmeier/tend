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
model, can open its program's model catalog from the chat composer. The menu
prints the upstream route and input/output cost beside each model name, so
same-name Fireworks and Venice DeepSeek choices are unmistakable. Browsing
does not revive a resting session, run a turn, or refresh credentials outside
the authored hourly cache policy. Selection still uses the existing
catalogued model-setting path and refuses stale, unselectable rows.

## Acceptance

- [ ] Reproduce the missing control through the installed Workers desk
  composition, not only a standalone `ModelMenu` unit test. Determine whether
  a blank stream model, lost board glance, authored footer, or visibility rule
  hides the trigger.
- [ ] Show a Model trigger when a Pi catalog exists even if no model name is
  currently displayed. Keep the selected model truthful; do not invent one
  to make the button appear.
- [ ] Show both DeepSeek routes with distinct upstream provider labels and
  input/output rates. The current program selector remains a separate
  control.
- [ ] Prove resting catalog reads are cache-only and do not wake a Worker or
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
