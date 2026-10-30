# UPK-317 — A Claude Code conversation keeps working when Tend moves it to another account on the same machine

ID: UPK-317
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-436 (report 255). On the devbox, sess-00fab701-8b9b failed 54 deliveries in 6 hours: "The agent program exited (1) before it could be probed … No conversation found with session ID: 9d4002ac-…". It now runs on the Claude Code account "work". Its transcript lives only in the machine's own `~/.claude/projects`, where it started before R-403. R-422 kept `projects` private per account, so `claude --resume` on another account could not find it. Every mail retried the same failing launch, and nothing told Brian. Any move between accounts (the primary to an added one, work ↔ personal on a limit, a ladder move) broke the same way.

## What

- `packages/tend/src/program-accounts.ts`: a home program declares `threads`, the folders holding its conversations. They replace `sharesThreads`, which is now derived from them. Claude Code's are `projects` and `session-env`, taken out of its private list. Codex's are `sessions` and `archived_sessions`, and Pi's chatgpt home has none. `.credentials.json`, `.claude.json`, `sessions`, `todos`, `statsig` and usage stay private.
- `apps/daemon/src/conversations/agent-accounts.ts`: every launch on an added home makes each thread folder in the primary home, then links it. An account folder that held its own copy has it merged into the primary's first (`cp`, never overwriting), then it is set aside, not deleted.
- `apps/daemon/src/conversations/conversation-host.ts`: a revive whose start fails with "No conversation found with session ID" relaunches once on the same program and account. The new conversation carries the history file, as a program switch does, under the note "Claude Code couldn't reopen its earlier conversation; it continues from the history file." (`reopen` on `relaunch`, `reopened` on the handoff note). A start that fails with the same reason twice is no longer started by automatic revives (mail, boot); it rests `failed-start` with the reason. The new `startFailed` hook tells the person once. A person's own revive, a restart and a program switch still try, and a success clears the count. The count is held in memory, so a daemon restart allows one more try.
- `apps/daemon/src/sessions/start-failed-asks.ts`: `startFailed` raises one Tend question on the session (`raisedBy: tend`, purpose `start-failed`). Its context holds the reason, and answering it only closes it. The protocol's ask raiser now takes that purpose (`packages/protocol/src/session-ask.ts`), and sign-in code only reads sign-in purposes.
- sess-00fab701 is repaired on its first delivery after the install. Its transcript in `~/.claude/projects` is visible through the work account's link, so `--resume` finds it. If it did not, the fallback would start it fresh with its history.
- `docs/agents/claude-code.md`: the account section says threads are shared and names what stays private.

Tests: `agent-accounts.test.ts` covers a conversation on the primary resuming on two accounts, a private `projects` merged and linked with nothing lost, and a primary with no `projects` getting one. `claude-code-transport.test.ts` covers a resume recorded on one account launching `--resume <id>` on another and reading under that home. `conversation-host-lost-resume.test.ts` uses fake-claude's new `--forgets-conversations` and `--refuses-fresh-starts` flags; it covers the one fallback with its note and carried history, two identical failures stopping on the second launch and telling once, the person's revive still trying, a restart clearing the count, and a lost conversation whose fresh start fails not being reopened again. `sign-in-asks.test.ts` covers the start-failed question being raised once, closed on answer, and never reaching the agent.

## Comments

- Landed in the commit that carries this ticket (R-436 · UPK-317).
- Not covered: a person's successful revive leaves the start-failed question open until answered.
