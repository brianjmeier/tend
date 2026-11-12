# UPK-433 — Brian can put Safety's reviewers on Claude Code (Haiku first), and a reviewer there delivers its verdict

ID: UPK-433
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-604. On dev-brian, Safety's model menu listed only per-token LiteLLM models, each refused by the $0.50 per 1M input cap. Claude Code was not offered at all. Brian, 12 Nov: "biggest blocker is that I can't select claude code". On 11 Nov he said: "I asked for haiku (on claude code) to be an option, not the only option".

When Haiku on Claude Code stood in on 11 Nov (R-571), every reviewer ended its turn without calling `actions.safety.verdict`.

Causes, from the code and the installed Claude Code 2.1.322:

- **The Default model menu could not reach the reviewers.** It lists only the models of a live session's program, here pi. Safety's reviewers spawn on explicit routes from `settings.ts`, so a station default never reached them anyway. `settings.ts` `standInRefusal` refused every route off pi.
- **The daemon refused Claude Code's rows.** `model-limits.ts` `markRefusedModels` marked them "reports no price". It ignored the program, while `choiceRefusal` already lets a home program (Claude Code, which runs only on a person's sign-in) past the price ceiling.
- **The verdict tool was hidden from the reviewer, and Safety refused the way to reach it.**
  - Claude Code defers MCP tools behind ToolSearch unless the server says `alwaysLoad`. Tend's `--mcp-config` entry does not say it (`packages/tend/src/mcp-registration.ts`), so `mcp__tend__actions_safety_verdict` was not in the reviewer's prompt.
  - The brief said "Call no other tool but the two below" (`brief.ts`).
  - A reviewer that called ToolSearch anyway was refused by Safety's own gate: `station.ts` `reviewerOwn` answered "The Safety reviewer answers checks and runs nothing else." Pi had the same exemption for its code-mode tools; Claude Code had none.
  - So the reviewer could not reach its verdict tool.
- **Ruled out:** the prompt racing the tool listing. Every program's first prompt awaits the session's tool listing. Also ruled out: the tool missing from the list. The per-session catalogue does not depend on the program.

## What

- **A Reviewers entry in the Safety page's ⋯ menu.** Safety presents it through its view's `present`, and it offers three choices:
  - "DeepSeek Flash on pi (tend-prs, then tend-backup)": the default.
  - "Haiku on Claude Code · subscription".
  - "Sonnet on Claude Code · subscription".
- **Brian's press runs `actions.safety.chooseReviewers`.** It is refused for any agent and for a choice Safety does not offer. The pick is saved in `~/.local/state/tend/safety/reviewers.json` and read back after a reload.
- **The next check moves to the new route.** The reviewer's new `reroute` hands each caller's next check to a fresh reviewer on the picked route and deletes the one on the old route.
- **The Claude Code choices' routes, in order:**
  - Claude Code on the `work` account.
  - Then `personal`.
  - Then pi on `tend-prs`, then `tend-backup`.

  Claude Code joins the routes only when Brian picks it. `tend-base` is never chosen.
- **The settings check treats Claude Code on Brian's subscription accounts (`work`, `personal`) as subscription billing.** It refuses Claude Code on any other account, refuses programs that are neither pi nor Claude Code, and keeps refusing unpriced or over-ceiling LiteLLM routes, Opus included.
- **The daemon's `markRefusedModels` takes the program, and leaves a home program's rows unrefused.** LiteLLM rows on pi are still refused above $0.50.
- **A reviewer can now reach its verdict tool on Claude Code.**
  - A Claude Code reviewer may call ToolSearch. Loading a schema runs nothing, and every call it then makes is still judged.
  - The brief tells it to load its three Tend tools first: `ToolSearch({ query: "select:mcp__tend__actions_safety_verdict,…" })`.
  - The existing ready check makes a fresh reviewer prove its verdict tool before its first real check.

## Comments

- Station code calls no new daemon procedure or kit field, so it runs unchanged against the installed daemon. The daemon change only stops the Default model menu marking Claude Code rows refused, and needs the install.
- **Not done:** `alwaysLoad: true` on Tend's `--mcp-config` entry. It would load every Tend tool up front in every Claude Code session, not only the reviewer's, which costs context everywhere. Revisit if a reviewer still skips the ToolSearch step.
- **No end-to-end test with the real bridge.** No harness runs a real Claude Code process with the Tend MCP bridge and permission hook: `tests/acceptance/agents/fake-claude.ts` ignores `--mcp-config`. These tests cover the gate's verdict on the real classified ToolSearch call (`programCallOf("claude-code", "ToolSearch", …)`), the brief, and the spawn routes.
- **Still to do after landing, on dev-brian (only Brian's press can do it):** pick Haiku on Claude Code in Safety's ⋯ › Reviewers, confirm one real check gets a verdict, then switch back. If the `work` Claude Code account is absent there, the reviewer cannot start and the check is refused as unavailable.
- Landed in the commit that carries this ticket.
