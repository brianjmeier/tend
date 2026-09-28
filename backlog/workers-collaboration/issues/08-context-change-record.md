# WC-08 — Every in-place context change carries a commit message and leaves a git-styled record

ID: WC-08
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-18
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

A context is replaced in place (`contexts.load` with `operation.kind:
"replace"`, ADR 2026-09-16) and the daemon keeps only what the operation
needed: a request id, two digests, an activation. The Worker's one-sentence
`summary` lives in the ask Brian answered, and answered asks leave the Workers
board. What the change was, who made it and why is therefore reconstructed
after the fact — from a Worker's transcript, from `git diff` on the owner's
checkout, from memory. The first two live runs (WC-05 on 2026-09-17; the PRs
review-retry safeguard on 2026-09-18) both needed that reconstruction, and the
review procedure written for them (`tend-replacement-review`, ai-sharing
`brian-setup/tend/scripts/replacements.ts`) spends most of its steps recovering
intent the agent had in hand when it pressed.

Brian, 2026-09-18: "every time a context is changed in place, we should have a
record of the change git styled, and we should demand a commit message from the
agent that uses the tool."

## Outcome

1. **A commit message is demanded from the agent.** `replaceContext` takes a
   `message` — a subject line (imperative, ≤ 72 characters) and a body that
   says what changed and why — in place of the bare `summary`. The daemon's
   `ContextLoadInput` carries it as `change: { subject, body, author }` and a
   `replace` without a subject is refused with the reason. The ask Brian
   presses shows the subject; the body is one click away.
2. **The daemon keeps a git-styled log per context.** Every in-place change —
   an agent's `landReplacement`, a user's Reload, a `host.reload` — appends one
   entry: when, `from → to` digest, the files added/changed/removed (from the
   two manifests), who (`{ kind: "session", id, machine }` or `{ kind: "user" }`),
   subject and body (a user's reload records `Reloaded from disk` and the file
   delta; no message is demanded from a person). `contexts.history { contextId }`
   answers it newest first; the app shows it under the context's menu as
   *History*, one row per change like `git log --stat`.
3. **The record is the review's input.** `contexts.source` answers the latest
   entry beside the digest, so a Worker drafting sees what last changed;
   `tend-replacement-review` takes its commit subject and body from the entry
   verbatim and adds a reviewer trailer, so the ai-sharing history and the
   daemon's history say the same thing about the same change.

## Shape

- `packages/tend/src/index.ts`: `ContextLoadInput.change`, `ContextChange`
  (the log entry), `contexts.history`; `ContextLoadReceipt` returns the entry
  it wrote.
- Daemon: the change log is a durable per-context file beside the ownership
  ledger (`context-changes/<contextId>.jsonl`, bounded — keep the last N and
  the first), written inside the same commit as the activation so a log entry
  never names a generation that did not activate. A hosting daemon receives
  the entry with `host.sync` so `contexts.history` answers on a devbox too.
- Userland (`lib/context-replacement.ts`): `replaceContextInput.message`
  replaces `summary`; `StagedReplacement` records it; the skill
  `brian-worker-tend-changes` tells the Worker to write it as it would a
  commit message — subject in the imperative, body with the why and what it
  tested. The Workers board shows the subject on the ask row.
- App: a *History* entry in the context menu; rows `date · author · subject ·
  +a ~c −r`; a row opens the body and the file list.

## Acceptance criteria

- [ ] `replaceContext` without a message, or with an empty subject, is refused
  with the reason; a valid one shows the subject in Brian's ask.
- [ ] After a landing, `contexts.history { contextId }` answers an entry with
  the session, machine, digests, file delta, subject and body; after a Reload
  from the app it answers an entry authored by the user with the file delta.
- [ ] The entry is visible in the app under the context's History.
- [ ] `tend-replacement-review` commits with the entry's subject and body; the
  ai-sharing commit and the daemon's entry name the same digests.
- [ ] A hosting daemon answers the same history for a context it hosts.

## Open questions

- Whether a `create` also demands a message (a Worker cannot create a context
  today; the user's create could record `Created from <directory>`).
- Whether the owner, when its contexts root is a checkout, should commit the
  change itself with that message — the ADR keeps the commit outside the
  daemon; this ticket keeps that and makes the review's commit mechanical.

## Comments

2026-09-18 — Opened from Brian's ask after the second live replacement. The
review procedure and the `replacements.ts` reader exist and work without this;
they are what the record makes unnecessary.

2026-09-18 — Built end to end on `feat/wc08-context-change-record`. SDK:
`ContextLoadInput.change { subject, body? }` (required for a replace, refused
on a create; the decoder is the daemon's refusal), `ContextChange`,
`contexts.history`, `ContextLoadReceipt.change`,
`ContextSourceReceipt.latestChange`. Daemon: `context-change-log.ts` — one
bounded private file per context (`context-changes/<id>.json`, first + last
200; entries bound subject 72 chars, body 4 KB, 128 listed paths per list
with an `omitted` count), written by `installPreparedReplacement` at each
activating return (the recovery path answering the retained receipt records
the same entry, so a log write lost after activation is repaired on the
retry), and by `reload` for the user's Reload / `host.reload` with the delta
against the tree the log last saw. The author is stamped where the daemon
knows the caller: `invokeAction` hands the action a handle bound to its
caller (`handleFor`), so a Worker's `landReplacement` records
`{ kind: "session", id, machine }`; a user over the socket records
`{ kind: "user" }`; a load from a context's loop records
`{ kind: "context", id }` (an author kind the ticket did not name — the daemon
records what it knows rather than refusing loop-initiated loads). A devbox
Worker's publication carries the stamped change inside `PublicationInput`
and its digest. The owner ships the log beside every `host.sync` (`history`,
decoded and bounded on the wire, landing in the hosting daemon's own log —
never in the manifest and its size cap; pinned against the 200-file
shipped-size tree). Userland: `replaceContext { contextId, message }`
replaces `summary`; the ask reads `Replace context <id>: <subject>?` with
the body under it; the skill tells the Worker to write it as a commit
message. App: *History* under the context page's ⋯ opens a list in the model
menu's clothes — `date · author · subject · +a ~c −r`, a row opens to the
body and files (`context-history-menu.tsx`). Open: a remote replacement's own
entry reaches its devbox with the *next* sync, since the entry is written
only once the generation activates and the sync precedes that; the
`tend-replacement-review` procedure (criterion 4) is in ai-sharing and is not
touched here — it can now take the subject and body from
`contexts.history` verbatim.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: XS · Haiku 4.5 · low effort — Purely a closing pass — implementation, tests and UI are all present and merged; only the Status line and README row need updating.

Out of date:

- File's Status is ready-for-agent but the comment trail says 'Built end to end' and the code confirms it: apps/daemon/src/contexts/context-change-log.ts + context-change-log.test.ts implement the bounded per-context log, packages/renderer/src/shell/context-history-menu.tsx implements the app History UI, and packages/tend/src/index.ts/index.test.ts carry `ContextChange`/`contexts.history`. Follow-on commits (7d8ea689, a56261df) show it was reviewed and refactored post-merge, well past 'ready-for-agent'.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-workers`** (not merged yet): Outcome 3b. The Worker's `contextSource` answers
  `latestChange`. The field is absent when the daemon has no record, and can lag on a hosting
  machine; the skill and the action's description say so (8be94c18, 4d838f0c).
- **Moved:**
  - AC4, `tend-replacement-review` commits from the entry → [WC-20](20-review-commits-from-the-change-entry.md).
    The procedure lives in ai-sharing.
  - The known lag, where a remote replacement's own entry reaches the devbox only on the next sync
    → [WC-16](16-remote-history-entry-lags-a-sync.md).
- **Needs Brian:** WC-20's call, to make the change in ai-sharing or waive AC4. `latestChange`
  reaches his running Workers only once it is ported to ai-sharing or landed through the
  replacement flow.
- **Closes when `claude/close-gaps-workers` merges** (WC-20 carries AC4).

### Historical planning branch comments retained at reconciliation

- **Closed on `claude/close-gaps-workers`** (not merged yet): Outcome 3b. The Worker's `contextSource` answers
  `latestChange`. The field is absent when the daemon has no record, and can lag on a hosting
  machine; the skill and the action's description say so (8be94c18, 4d838f0c).
- **Moved:**
  - AC4, `tend-replacement-review` commits from the entry → [WC-20 (filed then as WC-15)](20-review-commits-from-the-change-entry.md).
    The procedure lives in ai-sharing.
  - The known lag, where a remote replacement's own entry reaches the devbox only on the next sync
    → [WC-16](16-remote-history-entry-lags-a-sync.md).
- **Needs Brian:** WC-20's call (filed then as WC-15), to make the change in ai-sharing or waive AC4. `latestChange`
  reaches his running Workers only once it is ported to ai-sharing or landed through the
  replacement flow.
- **Closes when `claude/close-gaps-workers` merges** (WC-20, filed then as WC-15, carries AC4).
