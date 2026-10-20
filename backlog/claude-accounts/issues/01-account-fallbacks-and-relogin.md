ID: CA-01
Status: ready-for-agent
Type: task
Created: 2026-10-20
Priority: high

# Claude Code: account fallbacks and sign-in again when auth expires

Brian, 2026-10-20: "Allow account swapping on claude code on tend and auto re
login, with the same flow we use for sign in to the devbox. If claude code auth
expires on the devbox we should catch it, get a handled error to sign in
interactively from the mac's browser. And then the default account should be
the current one here, the next one should the personal account with the same
theo email and then we fallback to whatever fallback is configured on tend.
This basically means adding an account dimension to claude code fallbacks. Just
to Claude code for now."

Scheduled after the next release build, together with MR-01.

## What exists

- Accounts per program: `packages/tend/src/program-accounts.ts`
  (`CLAUDE_CODE_ACCOUNTS`, `OWN_ACCOUNT`, sign-in command, credential file),
  `apps/daemon/src/conversations/agent-accounts.ts`, the account picker in
  `packages/renderer/src/shell/AgentSettings.tsx`.
- The devbox sign-in flow: `apps/daemon/src/machines/sign-in-watch.ts` (a
  refused sign-in becomes a handled ask the person answers in the Mac's
  browser).
- Model fallbacks (the ladder a Worker falls to when its model is out).

## Ask

1. Catch an expired or refused Claude Code login on any machine, the devbox
   included, as a typed failure (not a crash or a silent dead Worker). It
   raises the same handled sign-in ask as the devbox sign-in: the person signs
   in from the Mac's browser and the held work resumes on its own.
2. Account dimension on Claude Code fallbacks: each ladder rung is (account,
   model). When an account is out (limit or expired login) the next rung is
   tried before the model fallbacks. Brian's order: the account in use now
   (Team, brian@theoai.ai), then the personal account on the same email, then
   the fallbacks already configured in Tend.
3. The order is setup configuration (ai-sharing brian-setup), never written
   into core; core only gives the generic (account, model) ladder.
4. Claude Code only. Codex and the rest keep today's behaviour.

## Done when

- A Worker whose Claude Code login expires shows a sign-in ask instead of
  failing; signing in from the Mac resumes it.
- A Worker that hits the Team account's limit moves to the personal account,
  then to the configured fallbacks, each move visible on the Worker.
- Tests cover expiry → ask → resume and limit → next account → configured
  fallback.
