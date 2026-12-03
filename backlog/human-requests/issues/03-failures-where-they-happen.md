# HR-03 — A failed station action shows where it happened

ID: HR-03
Status: ready-for-agent
Created: 2026-09-27
Type: task
Priority: high (proposed)
Spec: [Human requests](../spec.md)
Related: [HR-02 — Answer a request on every device, where it appears](02-requests-surface.md), [CFG-04 — Authored presentation facts](../../configuration/issues/04-authored-presentation-facts.md)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

When a station's action fails, the person needs to see it where they acted:
on the row, card or control that ran it. Until 2026-09-13 the daemon turned
every refused `actions.<station>.<action>` invocation into a "launch failed"
row with a blind Retry, in a central feed that mixed the failures into the
person's requests. The screen that showed that feed is gone. The daemon still
builds those rows (`failedLaunchItemsOf` in `apps/daemon/src/sessions/inbox.ts`),
and nothing shows the person a failure at the place it happened.

Brian ruled on 2026-09-23 (decisions.md, "before leaving"): **a failed
station action shows where it happened, on the row or card that ran it.**

(Rewritten 2026-09-23. This ticket was "Stop flooding the human inbox with
action failures". There is no Inbox on main, and Brian removed the concept
from the backlog. The 2026-09-09 evidence of the flooded Inbox moved to
[IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).)

## Outcome

A failure caused by a person's press appears on the surface that dispatched
it, in the words of the refusal, until the next attempt settles. A failure
from an action called by an agent or by a station's loop goes back to that
caller, and the station can put it on its own row if it chooses. Tend core
keeps no feed of failures.

## Acceptance criteria

- [ ] A press whose action is refused shows the refusal on the row, card or
  control that dispatched it, in the station's view, on desktop and phone. A
  later successful run of the same press clears it.
- [ ] An action called by an agent or a loop fails back to its caller (the
  agent's tool result, the loop's error). No row for a person appears unless
  the station draws one itself, as the prs station's `refusal` fact does.
- [ ] No rules keyed to `report`, `watch`, PR data, error text or other
  workflow semantics in Tend core. Arbitrary refusals are never labelled
  "launch failed", and there is no blind Retry of invalid or stale input.
- [ ] The daemon's failed-invocation projection is removed along with the
  rest of the Inbox residue (see IR-01's code inventory). The durable
  invocation replay receipts and their guarantees are kept.
- [ ] Behavior-first tests: a refused press shows on its row; repeated agent
  validation failures leave no human-facing row; a corrected success clears
  the shown failure; restart and remote merge keep none of the old rows.
- [ ] Visual proof per the 2026-09-23 rules: the refused press on a row, on
  desktop and phone, in both appearances.

## Defaults taken

- The failure stays on the pressing surface until the next attempt settles or
  the view is reloaded. It is not persisted as its own record, because the
  invocation store already holds the outcome. This is easy to change.

## Comments

2026-09-09 — Filed after Brian reported that the inbox was a mess and requested
an investigation and ticket. Uses the active `backlog/` location documented in
its README, alongside HR-01/02; the older issue-tracker guide still names `.scratch/`.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **needs-triage** (launch-critical).
Ranked **#17 (P0)** in the 2026-09-22 prioritization.
Assignment: M · Brian (human) · high effort — Blocked on two explicit Brian decisions named in the ticket; an agent can prepare the re-capture, the coalescing-mitigation writeup, and a draft generic-provenance contract proposal for Brian to rule on, but cannot close the ticket alone.

Out of date:

- The concrete repro number ('37 rows under Today') and the described flat, uncoalesced list no longer match the current mechanism: apps/daemon/src/sessions/inbox.ts's `failedLaunchItemsOf` (lines 343-374) now groups by `(context, action, class-of-message)` and shows a single row with a `×N` count instead of one row per attempt — this is new since the ticket was filed and substantially mitigates (but does not resolve) the 'ever-growing list' complaint. The hardcoded `launch failed:` prefix regardless of the actual verb (report/watch/etc.) that the ticket calls out is, however, still present verbatim at line 368 (`what: \`launch failed: ${message}\``), so that specific complaint is still accurate.
- The ticket cites `bun test apps/daemon/src/sessions/inbox.test.ts ...` passing '46 pass, 0 fail' as establishing current behavior; that test file and its assertions have likely changed alongside the coalescing logic above, so the cited count should be re-run rather than trusted as still-current.

Definition gaps:

- The ticket's 'Open decisions' section is exactly the blocker (whether failed invocations should leave Inbox entirely vs. a narrow admission contract, plus retention and initial-filter choice) and is correctly why it's needs-triage — but no owner or date is attached to getting Brian's ruling, so it can sit indefinitely.
- The captured evidence (37 rows, screenshots from 2026-09-09) is 13 days stale relative to this review (2026-09-22) and the code has since changed (see Outdated) — a re-capture is needed before any fix is verified against current behavior.

Proposed acceptance criteria:

- [ ] Re-run the cited test command and re-capture the two screenshots against current main before triage, since both are now stale.
- [ ] Brian rules on the 'Open decisions' question (arbitrary failures stay out of Inbox entirely, vs. a narrow generic admission contract) — record the ruling verbatim in Comments before assigning implementation.

Needs Brian:

- Whether failed action invocations should be removed from Inbox admission entirely (caller-diagnostics only) or governed by a new narrow generic failure-admission contract — a product-shape decision the ticket says only Brian can make.
- History retention window and the Inbox's initial default filter (All vs. Needs you) — both named as open decisions Brian must set.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, before leaving).

2026-09-23 — Rewritten without the Inbox; the ID is kept. The sections the
ticket had before (Problem, "Current-run evidence — 2026-09-09" with two
screenshots, "Confirmed mechanism", the Inbox-specific criteria and "Open
decisions") described the Inbox feed. They are summarised in
[IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md), and the
screenshots moved there (`inbox-revisit/evidence/2026-09-09-inbox/`). The full
text is in git history before this commit. Brian's ruling answered the old
open decision: failures leave the human-facing surface for caller feedback and
are shown where they happened. The "7-day history" and "default filter Needs
you" halves of that ruling applied to the Inbox and are void.

### Historical HR-03 Inbox/action-failure scope carried during backlog reconciliation (2026-09-27)

The earlier ticket is retained below as history; its old status and wording do not replace this ticket.

> # HR-03 — Stop flooding the human inbox with action failures
>
> ID: HR-03
> Status: needs-triage
> Type: task
> Priority: high (proposed)
> Spec: [Human requests](../spec.md)
> Related: [HR-02 — Requests surface](02-requests-surface.md), [CFG-04 — Authored presentation facts](../../configuration/issues/04-authored-presentation-facts.md)
>
> ## Problem
>
> The human attention surface currently doubles as an action-error log. The
> installed desktop Inbox has **37 rows under Today**, while its header says
> **0 unread · 0 need you**. Most visible entries are repeated `report` validation
> failures from Pull Requests. Examples include “The fix runtime is invalid,”
> summary length validation, and invalid `ciStatus` values. A `watch` rate-limit
> failure appears too. Every visible error is prefixed “launch failed,” although
> the displayed operation is reporting or watching, not necessarily launching.
>
> This makes it hard to find human requests or useful history. Reading everything
> only mutes the list; it does not clean it up. The counters are internally
> consistent: this is primarily a feed-admission and presentation problem, not
> evidence that the unread count is broken.
>
> ## Current-run evidence — 2026-09-09
>
> 1. **All — poor signal.** Open the existing Inbox tab in desktop Tend. All is
>    selected, Today shows 37, and the viewport is filled with repetitive errors.
>    Long messages truncate and the rows usually identify only `report` and
>    Pull Requests, giving little help locating the originating work.
>    All: repetitive action failures (`../evidence/2026-09-09-inbox/01-all.png`; historical local artifact not committed)
> 2. **Needs you — working.** Select Needs you. The same header counts remain and
>    the page correctly says “Nothing needs you.” This filter gives a clear empty
>    state, but the component defaults to All on mount. Restored All afterward.
>    Needs you: empty attention queue (`../evidence/2026-09-09-inbox/02-needs-you.png`; historical local artifact not committed)
>
> Screenshots were captured from the running app, saved, and inspected. No Retry,
> Mark read, dispatch, or installed configuration changes were performed. The
> installed build was not matched to the checkout; source findings below are
> confirmed in the current repository and explain the observed pattern, not a
> claim of live invocation provenance. The originating caller of each live error
> was not inspected.
>
> Accessibility risk: the dense, muted single-line errors and truncation make
> scanning difficult at the captured window size. Contrast ratios, screen-reader
> behavior, keyboard traversal, dark mode, and mobile were not tested. The native
> accessibility tree initially omitted visible inbox content, so screenshots were
> used to inspect it; that alone does not establish an application accessibility bug.
>
> ## Confirmed mechanism
>
> - `apps/daemon/src/sessions/inbox.ts`, `failedLaunchItemsOf`: every stored failed
>   `actions.<context>.<action>` invocation with failure metadata and an existing
>   context becomes a row, apart from the special exclusion for matching authored
>   Reply dispatches. It does not establish that the action launched anything or
>   needs human intervention. Identity is `failed:<invocationId>`, so separate
>   attempts create separate rows. Each is declared resolved/non-attention.
> - The same function hardcodes `launch failed:`, targets the context page, and
>   attaches Retry with the original action/input. It does not connect a later
>   corrected success to the earlier error.
> - `packages/renderer/src/shell/Shell.tsx`, Inbox `onRetry`: dispatches that
>   original input again and marks the old row read. For a malformed report this
>   repeats the bad input; it also executes via the user's client. This behavior
>   was inspected, not exercised against live work.
> - `projectInbox`/`reconcileInbox`: read rows backed by live sources remain. The
>   seven-day pruning rule applies after the source leaves, not as an unconditional
>   expiry for failure rows. As long as the failed invocation remains in the
>   document, it continues to project. Actual invocation-store lifetime needs to
>   be traced before choosing retention changes.
> - `packages/renderer/src/shell/InboxPage.tsx` initializes the filter to `all`.
>   `inbox-model.ts` correctly keeps read and unresolved independent.
> - `apps/daemon/src/sessions/inbox.test.ts` explicitly tests that a refused action
>   from any caller becomes a failed row with Retry. Existing green tests therefore
>   preserve the behavior causing this clutter.
>
> ## Desired outcome and acceptance criteria
>
> - [ ] Keep routine action validation failures in caller feedback/diagnostics;
>   they must not automatically become human inbox items. Preserve failure
>   visibility and genuine requests for intervention.
> - [ ] Use explicit generic provenance or authored inbox projection to determine
>   human-facing content. No rules keyed to `report`, `watch`, PR data, error text,
>   or other workflow semantics in Tend core.
> - [ ] Do not label arbitrary action refusals as launch failures. Show useful
>   authored origin and destination for failures that legitimately reach Inbox.
> - [ ] Do not offer blind retries of invalid/stale input or reinterpret an agent
>   operation as a user request without a deliberate generic contract. Preserve
>   the original caller's error and existing invocation replay guarantees.
> - [ ] Define bounded visibility/cleanup for historical failures independently
>   of durable replay records. Prove repeated attempts and a corrected success do
>   not leave an ever-growing list of equivalent failures. Do not delete replay
>   receipts merely to tidy the UI.
> - [ ] Choose and document the initial attention/history view. Preserve read vs
>   resolution and access to intentional history; switching to Needs you alone
>   does not fix the admission problem.
> - [ ] Add behavior-first coverage for repeated agent validation failures, a
>   legitimate user-facing failure, a corrected success, read/resolution, restart,
>   remote merge, retention, and authored Reply failure exclusion.
> - [ ] Recheck the two captured states with a dense fixture, keyboard/touch and
>   narrow layout; coordinate visual changes with HR-02.
>
> ## Open decisions
>
> Choose whether arbitrary failed invocations leave Inbox entirely in favor of
> caller diagnostics and authored projection, or whether a narrow explicit generic
> failure-admission contract is needed. Decide history retention and the initial
> filter. These choices are why this ticket is needs-triage rather than a claim
> that implementation is fully specified.
>
> ## Verification
>
> `bun test apps/daemon/src/sessions/inbox.test.ts packages/renderer/src/shell/inbox-model.test.ts packages/renderer/src/shell/InboxPage.test.tsx`
>
> Result: **46 pass, 0 fail**, 197 assertions. This establishes the current
> behavior; no fix or new tests were implemented while filing this ticket.
>
> ## Comments
>
> 2026-09-09 — Filed after Brian reported that the inbox was a mess and requested
> an investigation and ticket. Uses the active `backlog/` location documented in
> its README, alongside HR-01/02; the older issue-tracker guide still names `.scratch/`.
