# LD-04 — Remove personal vocabulary and stale versions from core and docs

ID: LD-04
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)

## Problem

"devbox" appears in user-facing error strings
(`machines/remote-maintenance-bootstrap-ssh.ts:105,114,268,327,337,366`,
`machines/remote-user-service-upgrade.ts:92,101,111,166`), reading as the name
of Brian's machine rather than "the remote machine". Comments attribute
decisions to Brian in `packages/protocol/src/wire-vocabulary.ts:116`,
`conversations/conversation-state.ts:442`, `sessions/composer-recents.ts:2`,
`transport/procedures.ts:557`, `machines/provision-transaction-recovery.ts:286`.
`AGENTS.md:66` still says the installed 0.1.8 app is out of bounds. The ADR
`2026-09-07-explicit-diagnostic-context.md` says pending though `658d6d37`
implemented it; no ADR covers the `2b3ff6ae` conversation paging change.
`sessions/session-host.ts` has no header comment naming its role.

## Outcome

Nothing a stranger reads in the app or the repo names Brian's machines or a
build that no longer exists, and the ADR set matches the code.

## Acceptance criteria

- [ ] User-facing strings say "remote machine"; the Brian-attributed comments
  become dated decision references or move to ADRs.
- [ ] `AGENTS.md` and `README.md` version references match `TEND_BUILD_ID`.
- [ ] ADR status lines are current; a short ADR records the paging and stream
  bound decision.
- [ ] `session-host.ts` gets the same header docstring the other big modules
  carry.

## Open questions / prerequisites

The bundle id `dev.michiadas.tend` anchors remote state paths; renaming it is
a migration and is not in this ticket. Say here if it should stay.

## Comments

2026-09-09 — Opened from the core stability audit.

2026-09-10 — **Read [What is Tend's, and what is yours](../../concepts.md) before this ticket.**
Brian's clarification that day: decoupling Tend from his workflow conventions is not an argument
against Tend having concepts of its own. A worker and a context are Tend's — that is why the SDK can
move a worker between contexts — and so are the conversation, the composer and the board. What this
ticket removes is a *convention*, never the concept underneath it.
