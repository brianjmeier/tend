# UPK-301 — Pi gets a "chatgpt" account on the ChatGPT subscription, signed in like Claude Code; Safety and PRs start on it and fall back to the automations key

ID: UPK-301
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-406 (report 238). In Tend, a Pi account could only be a LiteLLM key tag. `PI_ACCOUNTS` in `packages/tend/src/program-accounts.ts` declared only the kind "tag", and `credentialKindOf` assumed one kind per program. So pi could not run on Brian's ChatGPT subscription (pi's `openai-codex` provider) under a Tend account. Safety and the PRs workers both spent the shared LiteLLM keys.

## What

- **Two kinds for one program.** A home kind may now serve exactly one named account, its `subscription`: `{ account, provider, label }`. `accountKindOf(program, account)` picks the kind: the subscription home for its own name, and the program's general kind for every other name. `credentialKindOf`, `routeCredentialKindOf` and the account registry resolve per account. `isHomeProgram` still asks only about the general kind, so pi keeps its own sign-in and its key tags.
- **pi·chatgpt.** `PI_CHATGPT_ACCOUNTS` declares the following:
  - Its home is `PI_CODING_AGENT_DIR`, and its credential file is `auth.json`.
  - `sharedWithPrimary` is `{ allExcept: ["auth.json", "sessions"] }`. The home links everything else in `~/.pi/agent`, so the settings, extensions and permissions stay Brian's.
  - The status check is `pi auth print-bearer-token --provider openai-codex`. Its stderr words "is not configured with an OAuth bearer token" mark the account signed out. Status answers are now read from stderr as well as stdout.
- **Shared sign-in.** Claude Code and pi share the same code in `agent-accounts.ts`: home creation, the sign-in run (address out, code back), the status check, the signed-out marks and the sign-in questions. Pi's only sign-in is `/login` inside a pi session, and RPC mode has no `/login`. So Tend materializes `program-adapters-v1/pi-sign-in.mjs` (`apps/daemon/src/agents/pi-sign-in.ts`). It finds pi's own package from the `pi` on PATH, past Tend's shim, and calls pi's `ModelRuntime.login("openai-codex", "oauth", …)` for that home: the same login `/login openai-codex` runs. It prints the browser address and reads the pasted code or landing address from stdin. pi's local callback on port 1455 can also finish it. `openAgentAccounts` takes a `signInPrograms` map, bound at the composition root, that names where `tend-pi-sign-in` lives.
- **Model fence.** `allowed()` in `agent-fence.ts` refuses any route on a subscription account whose model is from another provider. The words name the account and its provider: `the account "chatgpt" is the ChatGPT subscription and runs only openai-codex models`. That covers spawns, ladder walks and Settings. Settings now refuses such a ladder when it is written, for any station. A live model switch is refused with the same words. A conversation's own catalog marks the other providers' rows refused.
- **Price ceiling.** Models from a subscription provider (`SUBSCRIPTION_PROVIDERS`, exported from the SDK) cost no per-token spend, so `model-limits.ts` lets them past `maxInputPerMillion`. Every LiteLLM model is still gated.
- **Limits.** pi's openai-codex error "You have hit your ChatGPT usage limit…" is now a spent `usage` window on the account, with pi's words as the reason. "OAuth refresh failed" and the expired-token text are signed out. The fixtures are in `packages/tend/src/pi-transport.fixtures.ts`. The ladder walk and R-404's automatic try need no new code: a spent pi·chatgpt moves to the next rung, and once its try answers it moves back.
- **Words.** Settings › Accounts › Pi offers "Add chatgpt · ChatGPT subscription", and the row reads "chatgpt · ChatGPT subscription" with a Sign in press. A pi choice on chatgpt in Settings › Agents lists only openai-codex models and says "Only ChatGPT subscription models are offered."
- **Stations.**
  - Safety starts its declared defaults with `{ program: "pi", account: "chatgpt", model: openai-codex/gpt-6-luna, effort: "high" }`, followed by today's LiteLLM defaults. It does this only on a Tend whose SDK exports `SUBSCRIPTION_PROVIDERS` with openai-codex in it, and declares today's defaults otherwise.
  - The PRs fence admits pi on a home as well as on a tag.

Tests:
- `agent-accounts.test.ts`: pi's tags and the chatgpt home listed together; the home links the primary's settings and keeps its own `auth.json`; sign-in through a fake `tend-pi-sign-in`, then removal; pi's bearer-token check; one sign-in flow run for both a Claude Code home and a pi home.
- `pi-sign-in.test.ts`: the materialized script against a fake pi package.
- `agent-policy.test.ts`: the spawn fence; a spent pi·chatgpt moves to the key tag and a wake moves it back.
- `agent-settings.test.ts`: a pi·chatgpt rung with a LiteLLM model is refused when written.
- `agent-probes.test.ts`: the automatic try on the rung's own model.
- `model-limits.test.ts`: the exemption, while unpriced and over-ceiling LiteLLM models are still refused.
- `session-host.test.ts`: the live switch and the catalog marks.
- `pi-transport.test.ts`: the usage limit and the sign-out.
- `AccountSettings.test.tsx` and `AgentSettings.test.tsx`: the words and the fenced picker.
- Safety: the chatgpt rung first, and a Tend without it.
- `prs/agents.test.ts`: the PRs fence.

## Comments

- Landed in the commit that carries `R-406 · UPK-301`.
- The fallback is a machine ladder, so no policy file was written. On the devbox (`brian@dev-example`), Brian or the keeper first adds and signs in Pi › "chatgpt" in Settings › Accounts. Then, in Settings › Agents:
  - **PRs**, the ladder `prs` serving `prs`: rungs `pi · chatgpt · openai-codex/gpt-6.1-sol · xhigh`, then today's `pi · tend-prs · litellm/anthropic/us/claude-opus-5-5 · medium`. Keep its `onRefusal`.
  - **Safety**, a new ladder `safety` serving `safety`: rungs `pi · chatgpt · openai-codex/gpt-6-luna · high`, `pi · own · litellm/openai/us/gpt-5.6-luna`, `pi · own · litellm/fireworks/global/deepseek-v4-1-flash`. Today Safety walks the `default` ladder, whose kimi-k3 rung is over its ceiling, and runs its declared LiteLLM defaults on pi's own sign-in, the machine's LiteLLM key.
  - Neither the devbox's recorded policy nor its credentials (`examples/stations/brian/agent-policy.json`, `agent-credentials.json`) has a tag named "automations". If the automations key is a separate tag, add it as a Pi key tag and name it on the second rung instead.
- A route on pi·chatgpt that names no model, or a bare model id, is refused too. Without a model, pi would fall back to the default model in Brian's shared settings, which may be a LiteLLM one.
- The status check only marks the account signed out when pi says the home holds no openai-codex credential. A token pi cannot refresh answers "Failed to resolve credential", which is also what pi says offline, so that answer marks nothing. A turn then hears "OAuth refresh failed" and marks the account signed out.
- The chatgpt home links what is in `~/.pi/agent` when the account is added. Anything added to the primary home later needs the account to be removed and added again.
