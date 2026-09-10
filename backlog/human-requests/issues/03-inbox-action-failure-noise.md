# HR-03 — Stop flooding the human inbox with action failures

ID: HR-03
Status: needs-triage
Type: task
Priority: high (proposed)
Spec: [Human requests](../spec.md)
Related: [HR-02 — Requests surface](02-requests-surface.md), [CFG-04 — Authored presentation facts](../../configuration/issues/04-authored-presentation-facts.md)

## Problem

The human attention surface currently doubles as an action-error log. The
installed desktop Inbox has **37 rows under Today**, while its header says
**0 unread · 0 need you**. Most visible entries are repeated `report` validation
failures from Pull Requests. Examples include “The fix runtime is invalid,”
summary length validation, and invalid `ciStatus` values. A `watch` rate-limit
failure appears too. Every visible error is prefixed “launch failed,” although
the displayed operation is reporting or watching, not necessarily launching.

This makes it hard to find human requests or useful history. Reading everything
only mutes the list; it does not clean it up. The counters are internally
consistent: this is primarily a feed-admission and presentation problem, not
evidence that the unread count is broken.

## Current-run evidence — 2026-09-09

1. **All — poor signal.** Open the existing Inbox tab in desktop Tend. All is
   selected, Today shows 37, and the viewport is filled with repetitive errors.
   Long messages truncate and the rows usually identify only `report` and
   Pull Requests, giving little help locating the originating work.
   ![All: repetitive action failures](../evidence/2026-09-09-inbox/01-all.png)
2. **Needs you — working.** Select Needs you. The same header counts remain and
   the page correctly says “Nothing needs you.” This filter gives a clear empty
   state, but the component defaults to All on mount. Restored All afterward.
   ![Needs you: empty attention queue](../evidence/2026-09-09-inbox/02-needs-you.png)

Screenshots were captured from the running app, saved, and inspected. No Retry,
Mark read, dispatch, or installed configuration changes were performed. The
installed build was not matched to the checkout; source findings below are
confirmed in the current repository and explain the observed pattern, not a
claim of live invocation provenance. The originating caller of each live error
was not inspected.

Accessibility risk: the dense, muted single-line errors and truncation make
scanning difficult at the captured window size. Contrast ratios, screen-reader
behavior, keyboard traversal, dark mode, and mobile were not tested. The native
accessibility tree initially omitted visible inbox content, so screenshots were
used to inspect it; that alone does not establish an application accessibility bug.

## Confirmed mechanism

- `apps/daemon/src/sessions/inbox.ts`, `failedLaunchItemsOf`: every stored failed
  `actions.<context>.<action>` invocation with failure metadata and an existing
  context becomes a row, apart from the special exclusion for matching authored
  Reply dispatches. It does not establish that the action launched anything or
  needs human intervention. Identity is `failed:<invocationId>`, so separate
  attempts create separate rows. Each is declared resolved/non-attention.
- The same function hardcodes `launch failed:`, targets the context page, and
  attaches Retry with the original action/input. It does not connect a later
  corrected success to the earlier error.
- `packages/renderer/src/shell/Shell.tsx`, Inbox `onRetry`: dispatches that
  original input again and marks the old row read. For a malformed report this
  repeats the bad input; it also executes via the user's client. This behavior
  was inspected, not exercised against live work.
- `projectInbox`/`reconcileInbox`: read rows backed by live sources remain. The
  seven-day pruning rule applies after the source leaves, not as an unconditional
  expiry for failure rows. As long as the failed invocation remains in the
  document, it continues to project. Actual invocation-store lifetime needs to
  be traced before choosing retention changes.
- `packages/renderer/src/shell/InboxPage.tsx` initializes the filter to `all`.
  `inbox-model.ts` correctly keeps read and unresolved independent.
- `apps/daemon/src/sessions/inbox.test.ts` explicitly tests that a refused action
  from any caller becomes a failed row with Retry. Existing green tests therefore
  preserve the behavior causing this clutter.

## Desired outcome and acceptance criteria

- [ ] Keep routine action validation failures in caller feedback/diagnostics;
  they must not automatically become human inbox items. Preserve failure
  visibility and genuine requests for intervention.
- [ ] Use explicit generic provenance or authored inbox projection to determine
  human-facing content. No rules keyed to `report`, `watch`, PR data, error text,
  or other workflow semantics in Tend core.
- [ ] Do not label arbitrary action refusals as launch failures. Show useful
  authored origin and destination for failures that legitimately reach Inbox.
- [ ] Do not offer blind retries of invalid/stale input or reinterpret an agent
  operation as a user request without a deliberate generic contract. Preserve
  the original caller's error and existing invocation replay guarantees.
- [ ] Define bounded visibility/cleanup for historical failures independently
  of durable replay records. Prove repeated attempts and a corrected success do
  not leave an ever-growing list of equivalent failures. Do not delete replay
  receipts merely to tidy the UI.
- [ ] Choose and document the initial attention/history view. Preserve read vs
  resolution and access to intentional history; switching to Needs you alone
  does not fix the admission problem.
- [ ] Add behavior-first coverage for repeated agent validation failures, a
  legitimate user-facing failure, a corrected success, read/resolution, restart,
  remote merge, retention, and authored Reply failure exclusion.
- [ ] Recheck the two captured states with a dense fixture, keyboard/touch and
  narrow layout; coordinate visual changes with HR-02.

## Open decisions

Choose whether arbitrary failed invocations leave Inbox entirely in favor of
caller diagnostics and authored projection, or whether a narrow explicit generic
failure-admission contract is needed. Decide history retention and the initial
filter. These choices are why this ticket is needs-triage rather than a claim
that implementation is fully specified.

## Verification

`bun test apps/daemon/src/sessions/inbox.test.ts packages/renderer/src/shell/inbox-model.test.ts packages/renderer/src/shell/InboxPage.test.tsx`

Result: **46 pass, 0 fail**, 197 assertions. This establishes the current
behavior; no fix or new tests were implemented while filing this ticket.

## Comments

2026-09-09 — Filed after Brian reported that the inbox was a mess and requested
an investigation and ticket. Uses the active `backlog/` location documented in
its README, alongside HR-01/02; the older issue-tracker guide still names `.scratch/`.
