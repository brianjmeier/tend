# UPK-29 — An explicit pi pick only falls back when its own provider's account is spent

ID: UPK-29
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

PRs delegated a child asking for pi + DeepSeek at high thinking and the report
said it ran as pi + litellm Opus at medium (R-79, from R-76). Spent marks were
keyed by program and account, and pi has no accounts, so a pi limit was
written as `markExhausted("pi", undefined)`. That one mark matched every pi
pick whatever its provider and moved it down the ladder. A spawn that did fall
back took the rung's thinking level and was announced without what was asked.

On dev-brian the child (sess-ac99643e-4435, slot 619f788f) was not moved: its
roster recipe and result both read pi · `litellm/fireworks/global/deepseek-v4-1-flash`
· high, and every turn in its pi session ran on that model. The Opus/medium in
the report is a `model_change` pi wrote for its own profile default during
startup, before Tend's settings; it was reverted 100 ms later, before the first
message. The ledger held only a claude-code mark, so no delegate field was
lost on the way to the launch.

## What

- `ledgerAccountOf` in `agent-policy.ts`: a pick's account is its named
  account, else its model's provider. `isSameAccount` compares that, so a pi
  mark carries `fireworks`, `litellm` or `openai-codex` and moves only picks on
  that provider. An old pi mark with no account matches no provider's pick.
- A run that hits its limit writes its mark under `ledgerAccountOf`; a probe
  clears the mark under the same key.
- A spawn that lands on a fallback keeps the thinking level it asked for when
  the landing program offers it (`keptEffortOf`); otherwise it wears the rung's.
- The fallback line in the first prompt and the Workers `fellBack` answer name
  both the asked-for and the landed program · model · thinking.

Tests: `agent-policy.test.ts` ("a Pi pick's account is its provider"),
`agent-probes.test.ts`, `conversation-host.test.ts` ("a spent limit on a
provider-routed model marks that provider's account", "keeps the thinking
level…", "names what was asked for…"), `worker-delegation.test.ts`.

Not done: a mid-conversation move on a limit still wears the rung's thinking
level. No fake program takes an effort setting, so the test harness cannot show it.

## Comments

- Landed in the commit that adds this ticket (size: install).
