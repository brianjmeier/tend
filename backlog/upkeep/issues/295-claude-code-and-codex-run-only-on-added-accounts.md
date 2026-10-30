# UPK-295 — Tend runs Claude Code and Codex only on accounts it added, and an expired sign-in raises the same flow as gcloud's

ID: UPK-295
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-403 (report 235). Claude Code and Codex could run on the machine's own sign-in (`account: "own"`, or no account at all). That sign-in sat outside Tend's account registry: it had no check, no Settings row and no sign-in flow. When it expired, Tend did not notice until a turn failed. gcloud's expiry already raised a sign-in question and a Settings prompt; these two programs did not.

## What

- **Only added accounts.** Claude Code and Codex never list, offer or launch on the anonymous own sign-in. An own or unset choice resolves to the machine's first signed-in managed account (`wornAccountOf` in `conversations/agent-accounts.ts`), at spawn and relaunch in `conversation-host.ts`, and in the ladder rungs the router walks, so a held conversation wakes once its account is signed in again. Launch refuses only when no managed account is signed in, and its words point to Settings › Accounts. Pi's own tag is unchanged.
- **Adoption.** When a program has no added account and its default home is signed in, Tend registers that home under its email (falling back to "default"). An adopted account keeps pointing at the default home. It is launched, checked and signed in with no home variable, and removing it never deletes the home. Adoption runs when accounts open and on every list, and it moves the program's `own` exhaustion marks to the new name.
- **Sign-in check.** Every `SIGN_IN_CHECK_INTERVAL_MS`, Tend runs `claude auth status` (`"loggedIn": false`) or `codex login status` (`Not logged in`) for each account, adopted accounts included. On Linux it also watches the home's credential file. A sign-out marks the account `signed_out`. A later sign-in clears the mark.
- **One flow per expiry.** `accountSignedOut` (`sessions/sign-in-asks.ts`) raises one sign-in question per account slot, on the first session wearing that account, and closes it once the account is signed in again. Settings shows "Signed out · Sign in". The sidebar's machines chip reads "Signed out · Sign in" and opens Settings › Accounts.
- **Wider detection.** The Claude Code transport now reads `authentication_failed` and the program's expiry phrases ("Not logged in", "Login expired", revoked or expired OAuth token, "Invalid bearer token") as a sign-out, and reports it once per turn.
- **State document.** A new last rung, `addedAccounts`, rewrites Claude Code and Codex own or unset choices to the machine's first signed-in added account. It covers sessions, station defaults and the default agent. A ladder's own rung instead names the first signed-in account the ladder does not already climb, and its probes and refusal follow. When every signed-in account is already a rung, the own rung, its probes and its refusal are dropped rather than duplicated. On the devbox, workers' `work, own, tend-base, tend-backup` becomes `work, personal, tend-base, tend-backup`. A program with no signed-in account on the machine keeps its own rung, so a migration run without the machine's accounts never erases a ladder. Pi's own is left alone. Accounts now open before the state writer, so the rung sees an adopted account.
- **Settings.** "This machine's sign-in" no longer appears for Claude Code or Codex. Their own choice reads "First signed-in account".
- **Stations.** Upkeep's delegate and Workers' picks no longer pass `account: "own"`. The daemon resolves the account, so the station calls no new procedure.

Tests: `agent-accounts.test.ts` (a sign-out is heard without a turn, one notice per expiry, adoption by email and by "default", nothing adopted beside an added account or from a signed-out home, removing an adopted account keeps the home, `homeAccountsIn`), `sign-in-asks.test.ts` (one question across sessions, the next expiry raises a new one), `claude-code-transport.test.ts` (expiry texts, one limit per turn, a refresh is not a sign-out), `state-document-version.test.ts` (the added-accounts rung, the devbox workers ladder, a dropped own rung), the renderer's Settings and sidebar tests, `signed-out-accounts.test.tsx`, and the Upkeep and Workers station tests (no own account on a delegate).

## Comments

- Landed in the commit that carries `R-403 · UPK-295`.
- On macOS, Claude Code keeps its sign-in in the Keychain and writes no credential file, so the status command is the only signal there.
- The keeper changed the spec twice while this was built. The first version refused own launches. Adoption replaced the refusal, because the Mac's Claude Code sign-in is the one Tend already runs on.
- Sign-in questions used to be raised per session. They are now raised per account slot, so one expiry asks once.
- An adopted account's name may be an email. Account names allow that only for adopted accounts.
- Docs that still describe the own sign-in for Claude Code and Codex: `docs/agents/claude-code.md`, `docs/agents/codex.md`, `docs/agents/providers.md`, `docs/getting-started.md`, `examples/stations/brian/README.md`, and the agent-policy and routing ADRs. They are left for a follow-up.
