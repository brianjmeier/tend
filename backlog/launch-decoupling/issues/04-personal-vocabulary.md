# LD-04 — Remove personal vocabulary and stale versions from core and docs

ID: LD-04
Status: ready-for-agent
Type: task
Created: 2026-09-09
Project: [Stations](../../stations/spec.md)
Spec: [Launch decoupling](../spec.md)
Difficulty: XS
Model: Opus 5.5
Effort: low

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
  become dated decision references or move to ADRs (`b8921e6` moved the daemon's; the rest are listed below).
- [ ] `AGENTS.md` and `README.md` version references match `TEND_BUILD_ID`.
- [x] ADR status lines are current; a short ADR records the paging and stream
  bound decision (`b8921e6`, 2026-09-14).
- [x] `session-host.ts` gets the same header docstring the other big modules
  carry (present on `main`: the §5 sessions header).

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

2026-09-16 — Backlog sweep, what is left (no code changed). Thirteen "devbox" error strings remain in `machines/remote-maintenance-bootstrap-ssh.ts` (108, 117, 129, 267, 393, 398, 403, 432) and `machines/remote-user-service-upgrade.ts` (92, 101, 111, 166), plus four comments (`machine-endpoint-credential.ts:1`, `machine-endpoint-ledger.ts:1`, `pi-rpc-client.ts:35`, `App.tsx:519`); no test pins the strings, so this is a sed-sized slice. `AGENTS.md:66` still names the 0.1.8 app; `README.md:16` says alpha.2 against `TEND_BUILD_ID` alpha.31. `b8921e6` (2026-09-14) did the ADR work and moved the daemon's Brian-attributed comments; remaining comment references are `packages/protocol/src/wire-vocabulary.ts:117` ("Brian, notes 3"), `packages/renderer/src/shell/history.ts:2` ("Brian's ruling A") and `packages/renderer/src/boards/workspace-layout.ts:507` ("Brian's freebies"), which want a date or an ADR pointer; `keys.ts:23`, `kit/src/edit-menu.ts:2` and `apps/mobile/web/src/native-edit-menu.ts:16` already carry a date or ledger id. `session-host.ts` already carries its §5 header. Estimated one short agent slice; ranked in [launch priorities](../../launch-priorities.md).

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent (small remainder)** (launch-critical).
Ranked **#8 (P0)** in the 2026-09-22 prioritization.
Assignment: XS · Haiku 4.5 · low effort — Two one-line comment edits; purely mechanical, no design judgment needed.

Out of date:

- The thirteen "devbox" user-facing error strings the ticket names in remote-maintenance-bootstrap-ssh.ts and remote-user-service-upgrade.ts are gone — grep finds zero "devbox" hits in either file now. AGENTS.md no longer mentions 0.1.8 (its §1 line about the installed app names no version). README.md's alpha reference is now generic (v0.0.1-alpha.N), not the stale "alpha.2" the ticket cited. The paging/stream-bound ADR exists at docs/adr/2026-09-14-conversation-paging-and-stream-bounds.md, matching the ticket's already-checked box. Confirmed via commit 8b9fc717 (PR #228, "nothing they read names a devbox (LD-02, LD-04)") and b8921e62 ("reconcile core comments and runtime decisions").

Definition gaps:

- Two of the three comments the ticket's own 2026-09-16 sweep note called out as needing a date/ADR pointer are still bare: packages/protocol/src/wire-vocabulary.ts:126 ("Brian, notes 3") and packages/renderer/src/shell/history.ts:2 ("Brian's ruling A") carry no date or ADR link. The third, packages/renderer/src/boards/workspace-layout.ts:507, already has one ("Brian's freebies, 2026-09-11").

Proposed acceptance criteria:

- [ ] wire-vocabulary.ts:126 and history.ts:2 each carry a date or an ADR link the way workspace-layout.ts:507 now does.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.
