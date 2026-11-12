# UPK-441 — Fixers takes a PR out of draft on its own only when self-review passed, required CI is green and no blocker is open

ID: UPK-441
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-609 (report 288). #4451 was taken out of draft overnight by Fixers' own self-review settlement (APPROVE, `land: true`) while it still had open decisions, under Brian's GitHub identity, and no session could say who did it.

- `readied()` (`lib/pr-station/lanes.ts`) undrafted when the PR was not stacked, its base was main, it was a draft and it had no gates. It never checked CI, and it undrafted even when the approval was of an older head.
- Nothing let the Lead, the Worker or Brian mark a PR as blocked: gates (`lib/pr-leases.ts`) waited only on a file or a check.
- `SELF_REVIEW_LANDING` (`lib/pr-station/briefs.ts`) said an approval always undrafts.
- Fixers' feed recorded a station undraft as `fixers`, with no causing session or reason.

Brian's rule (12 Nov, relayed by the Lead): Fixers may undraft by itself once its self-review passes and required CI is green, unless the PR carries an open blocker. Tend records blockers; Fixers never reads PR bodies for them.

## What

- A blocker is a gate kind on the PR's lease: `until: { kind: "blocker", reason, waitsOn: { kind: "decision" | "ask", id } | null, setByName }`, with `setBy` and `at`. The lease book holds it.
- `actions.fixers.block({ pr, reason, decision? | ask? })` and `actions.fixers.unblock({ pr, id })`. The Lead (a lead session), the Worker that owns the PR (its lease holder, or the Worker on its branch) and Brian may call them; any other session is refused. Workers and the Workers Lead are granted both. The PR's lease line on the Fixers page shows each open blocker with an Unblock press.
- A blocker that waits on an ask or decision clears itself once that question has an answer on any board, and Fixers mails whoever set it. Unblocking someone else's blocker mails its setter.
- Each pass keeps a `tend:blocked` label on the PR while a blocker is open and removes it once none is. The label is only a mirror: the lease book decides.
- `readied()` now undrafts only when the self-review approved the current head, CI is green at that head, and no blocker or gate is open. Otherwise the PR stays a draft. The settlement's flag (the PR's line) and the Fixers feed (which the Lead reads) say what held it, e.g. `held: blocker 'waits on Brian's GC naming decision' set by sandy-bear`. A held approval is retried every pass: when CI turns green or the last blocker clears on the approved head, Fixers undrafts with no new self-review. The Worker's answer to self-review findings still stands for the current head, held by the same CI and blocker conditions.
- `setDraft(false)` and auto-merge on by the station or an agent are refused while a blocker is open, naming it. Brian's own press is not refused. `actions.fixers.merge` and `actions.fixers.edit({ draft: false })` are refused through the same gate check.
- Each Fixers draft, ready or auto-merge write, label change, merge and agent `edit` draft change goes into the Fixers feed with `cause: { session, reason }`. A self-review undraft names the self-review session and `self-review approved head <sha>`.
- `SELF_REVIEW_LANDING` says Fixers itself undrafts only when required CI is green at the approved head and no blocker is open, and that the reviewer never marks it ready. The Workers PR guidance and the Lead skill say: "If a PR must not leave draft, call actions.fixers.block with the reason (and the decision it waits on)."

Behaviour changed on purpose: an approval of an older head no longer undrafts a PR whose head moved during or after the review. The PR stays a draft and its new head gets its own self-review.

## Comments

- Station code only (size `reload`). Tests: `lib/pr-station/blockers.test.ts` (readied with pending or failing CI, an open blocker, all three conditions met, last blocker clearing, verbs by role, ask answered, label sync, refusals, feed cause); the brief test in `briefs.test.ts`; the Unblock press in `tend.view.test.tsx`; and the head-moved cases in `ticks.test.ts`, updated to the new rule.
- Shortcut: the held approval Fixers retries is kept in station memory, so it is lost on a station reload. After a reload, the ladder's "Mark it ready" rung undrafts a stalled draft under the same CI and gate checks.
- Not fed: station progress comments and review comments. They are not undraft, merge or label writes.
- Landed in the commit that carries this ticket (R-609 · UPK-441).
