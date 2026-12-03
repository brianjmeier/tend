# SDK-14 — Clean up the records a provider keeps after Tend is done with them

ID: SDK-14
Status: needs-triage
Created: 2026-09-24
Type: task
Priority: deferred improvement (Brian, 2026-09-21, #231/#242 c5758975533)
Blocked by: a provider that offers a safe delete
Spec: [SDK generality](../spec.md)

## Problem

Tend removes everything it owns when a conversation ends: its processes
(reaped through the shared drain), its state directory's files, and since
PR #282 the folders a program switch leaves behind (`retired`, removed at
kill and at an archived delete). Records a *provider* keeps in its own home
are a different matter. Tend leaves them behind, inactive:

- **OpenCode probe rows.** The spawn probe is `initialize` then
  `session/new`, so a first spawn creates a `New session - <time>` row in
  OpenCode's database before the child is trusted. A spawn refused after the
  handshake leaves that row behind, and the lost-session fallback mints a
  second one (`docs/agents/opencode.md`, *The probe writes*; design §9.59).
- **Sessions after a switch.** Switching a conversation from one program to
  another retires the old child, but the old program's own session stays in
  its home: a Claude Code transcript under `<config>/projects/…`, a Codex
  rollout under `sessions/`, an OpenCode session row.
- **Sessions of killed or deleted conversations.** The same records, for a
  conversation that no longer exists in Tend.

No running process and no pending work is ever left behind; those are
bugs, not this ticket. Only inactive records in the provider's own store
remain.

## Why there is no safe delete today

- ACP (OpenCode) has no delete. `session/close` stops the program's
  runtime work for a session but is not proven to delete it, so it is not
  used as clean-up.
- Claude Code and Codex keep plain files in the person's own home. Tend
  holds a read grant on those subtrees, not a write grant, and the homes
  are the person's (C3: Tend never writes into a provider's setup). Deleting
  a file there by path would be Tend changing the person's setup.

## Outcome

When a provider offers a supported, documented way to delete one of its
own sessions, Tend uses it for the sessions it created and no longer needs,
and never touches anything else.

## Acceptance criteria

- [ ] Only the provider's own API or CLI deletes anything; Tend never
  removes a file or database row in a provider's home by itself.
- [ ] Only records Tend itself created (named by the conversation's own
  `resume`, or recorded as a probe's) are deleted, and only after the
  conversation that needed them is killed, deleted or switched away.
- [ ] A delete that fails is surfaced on the conversation or in the log in
  one sentence, and never blocks the kill, delete or switch that caused it.
- [ ] A test proves a record the person made outside Tend, beside Tend's,
  survives.
- [ ] Each provider page says which records it cleans up and which it
  cannot.

## Comments

2026-09-23 — Filed from PR #282 (A17). Brian ruled on 2026-09-21
(c5758975533) that inactive provider-owned records are acceptable when the
provider has no safe delete, and that the clean-up is tracked as a deferred
improvement, not a blocker. `docs/agents/opencode.md` linked this ticket as
`10-provider-record-cleanup.md`, which never existed (SDK-10 is
[core not user config](10-core-not-user-config.md); 11–13 are taken on
`claude/sdk-10-core-not-config`); the link now points here.
