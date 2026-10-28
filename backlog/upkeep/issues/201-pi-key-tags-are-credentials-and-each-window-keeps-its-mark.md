# UPK-201 — A LiteLLM key tag is its own credential, and each limit window keeps its own mark

ID: UPK-201
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-300 (report 169), slice 1 of the fallback design (`.scratch/fallback-model/design.md`, §2 Credential and Window, §5 slice 1). Brian wants PRs on LiteLLM tag `tend-prs` and Workers/Backlog on `tend-base` then `tend-backup`. Tend could not tell two LiteLLM keys apart: `ledgerAccountOf` (`agent-policy.ts`) took a Pi pick's account from its model's provider, so a 429 on one key marked every LiteLLM pick spent across stations. `accountsOf("pi")` threw, and Tend never passed `LITELLM_KEY_TAG`. The ledger kept one mark per account (`markExhausted` replaced it), so a later five-hour Claude limit erased a weekly one and the conversation went back too early.

## What

- `packages/tend/src/program-accounts.ts`: a credential kind, `home` (Claude Code's `CLAUDE_CONFIG_DIR`, Codex's `CODEX_HOME`) or `tag`, and a Pi entry of kind `tag`. `overlayOf("pi", <tag>)` is exactly `{ LITELLM_KEY_TAG: <tag> }`. Tend stores and shows tag names only: no home directory, no sign-in, never reads or resolves a key; a wrong tag fails at launch like a wrong model.
- The ledger key is (program, credential). `ledgerAccountOf` and its provider fallback are gone: a Pi pick without a credential is on credential `own`.
- `accounts-v1.json` keeps one mark per (program, credential, window); a credential is spent while any of its marks is current, and its row shows the mark that frees last. The decoder reads both the old `{program, account, window, until}` entries and the new `{program, credential, window, until}`, and writes only the new shape. An old Pi mark on a non-`own` account named a provider, not a credential, so it is dropped on load.
- State document rung "a Pi pick names its credential": a Pi default, rung, `onRefusal`, probe or station default with no account gets `account: "own"`, so the Mac's ChatGPT-plan Pi rung keeps working.
- Settings › Accounts adds a Pi key tag by name ("Add key tag"); a tag row reads "key tag" with no sign-in. The rung account picker offers the machine's Pi tags.
- The design doc is committed at `.scratch/fallback-model/design.md` for the later slices.

Tests: `agent-accounts.test.ts` (two tags on one provider are two credentials; a weekly mark survives a later five-hour one and frees only when both pass; an old-shape ledger loads and is rewritten; Pi on `tend-prs` launches with `LITELLM_KEY_TAG=tend-prs` and nothing else), `agent-policy.test.ts`, `agent-probes.test.ts`, `conversation-host-usage-limit.test.ts`, `state-document-version.test.ts` (the Pi credential rung), `AccountSettings.test.tsx` (adding a Pi tag by name), `AgentSettings.test.tsx` (a Pi rung offers Pi tags).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
