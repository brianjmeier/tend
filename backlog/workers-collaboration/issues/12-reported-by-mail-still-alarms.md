# WC-12 — A background Worker that reported by queue mail still triggers "came to rest without reporting"

ID: WC-12
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

A background Worker finishes, sends its deliverable to the supervisor through
`actions.workers.message { to: <supervisor>, delivery: "queue", body }`, and rests. About a
minute later the supervisor also receives `Worker lane … came to rest without reporting.
Completion claim <ts>` with `result.status: "unknown"` and the recovery line "Inspect the
result before retrying" — indistinguishable from a real silent rest, and pointing the
supervisor at `actions.workers.retry` for work that already landed. 3 of 4 background Workers
in one fan-out round (2026-09-21, supervisor `sess-e1904640-263b`: report mail at 15:27:52Z,
false alarm at 15:28:56Z; two more at 15:39:02Z and 15:44:37Z). 100% reproducible for this
pattern.

## Root cause

`lib/supervisor-mail.ts` `scanRests` decides "reported" by reading the supervisor's mailbox
after the rest cycle's watermark and looking for a message whose author is
`{ kind: "agent", sessionId: <the worker> }`. A queue message goes through the station's
`actions.workers.message` → `tend.sessions.send`, and the daemon authors every message a
station's handle sends as `{ kind: "context", contextId }`
(`apps/daemon/src/sessions/session-host.ts` `verbsFor`). The worker's report never carries the
worker's own author, so the scan never sees it.

## Outcome

A Worker that queue-mailed its supervisor since its rest cycle began counts as reported: the
completion mail is the success envelope ("Worker reported and returned."), never the
without-reporting alarm, and the recovery line for a genuine silent rest stays as it is.

## Acceptance criteria

- [ ] `actions.workers.message` with `delivery: "queue"` from a background Worker to its own
  supervisor stamps the roster entry (`reportedToSupervisorAt`), cleared with the rest cycle
  like the other cycle fields (`withoutRestCycle`).
- [ ] `scanRests` counts the entry reported when the stamp stands or when the mailbox holds
  the agent-authored message (the old rule stays for a Worker that mails the daemon directly).
- [ ] A test: a background Worker messages its supervisor by queue, rests; the supervisor
  receives one completion mail and it says "reported and returned"; the same Worker resting
  with no message still receives "came to rest without reporting".
- [ ] Follow-up noted, not done here: the daemon could author a handle send made inside an
  agent-called action as that agent (`from: { kind: "agent", sessionId }`), which would make
  the mailbox rule enough on its own.

## Comments

- 2026-09-21 — Filed from Brian's report; fixed on `claude/wc-12-reported-by-mail` off #270.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: XS · Haiku 4.5 · low effort — Closing pass plus adding the missing README row (see index mismatch) — implementation and tests are already merged.

Out of date:

- File's Status is in-progress, but the fix is merged to main: commit 7c99d00a/192b7914 'fix(brian/workers): a background Worker that queue-mails its own supervisor counts as reported (WC-12)', folded into the alpha.43 and alpha.44 changelog commits (224b672e, bddb6308). All three named acceptance criteria (roster stamp, scanRests reading it, and the two-case test) are implemented per the commit message; the fourth is explicitly deferred as a noted follow-up, matching the ticket's own text.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **No code branch.** All behaviour was already done.
- **Moved:** AC4, the daemon authoring an in-action send as the calling agent →
  [WC-19](19-in-action-send-authored-as-the-agent.md) (`needs-triage`). It conflicts with
  rebuild-plan §5, so Brian decides.
- **Closable now.** The only open item was a note with no other home. **Needs Brian:** only WC-19's
  decision.

### Historical planning branch comments retained at reconciliation

- **No code branch.** All behaviour was already done.
- **Moved:** AC4, the daemon authoring an in-action send as the calling agent →
  [WC-19 (filed then as WC-14)](19-in-action-send-authored-as-the-agent.md) (`needs-triage`). It conflicts with
  rebuild-plan §5, so Brian decides.
- **Closable now.** The only open item was a note with no other home. **Needs Brian:** only WC-19's (filed then as WC-14)
  decision.

2026-10-01 — closed by the one-send-path build ([design](../messaging-design.md),
ADR `docs/adr/2026-10-01-mail-metadata.md`). The daemon signs a send made inside
an agent-invoked action as that agent (WC-19), so `scanRests` counts a report from
the supervisor's mailbox alone; the `reportedToSupervisorAt` stamp and Workers'
`message` action are gone (the roster decoder accepts and drops an old stamp, and
`message` refuses for one alpha). A report is any mail a background Worker sends
its supervisor with `sessions.send`.
