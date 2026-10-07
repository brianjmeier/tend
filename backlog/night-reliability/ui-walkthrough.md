# How to check what Night did

Captured in the installed Tend app on 7 October, 07:54–08:00
America/Buenos_Aires. These are real screenshots from this audit, not
mockups. The goal is to find results and decisions without mistaking an idle
chat for completed work. No questions, toggles, merges or worker actions were
submitted.

## 1. Day → Reviews → Last night — summary is present, results are blocked

Open Day in the sidebar, then Reviews. Last night says 00:19–07:00 and
15 started. This proves starts were recorded, not that fifteen workers are
currently running or fifteen tasks succeeded. Open last night is disabled:
its tooltip says no morning report reads this night yet. The capture is
before the scheduled 08:00 narrative sweep, so this does not prove a failed
sweep. It is a usability gap when the person wants results at 07:00.

![Day Reviews and the disabled Last night entry](evidence/2026-10-07/ui/01-day-reviews.jpg)

The two disabled Talk to the worker controls are another limit: the workers
exist, but Day's feed read fails. The monitor therefore used actual session
transcripts and independent PR reads instead of trusting these labels.

## 2. Workers → the Night worker → its final report — readable, status misleading

Open Workers. At capture the Done group contained 41 mixed workers, with no
Night-specific result grouping. Open Harden Bound Impersonation Session
Replacement (THE-4792) and read the final message. It says WAIT and lists four
questions with recommendations, despite the settled badge and Done grouping.
The four waiting roots are THE-4792, THE-4560, THE-4769 and THE-4822.

![A settled worker whose report asks Brian four decisions](evidence/2026-10-07/ui/02-worker-decision.jpg)

Use the final report to distinguish an explicit WAIT from success. Do not
answer it as an approval merely because a recommended answer is present.
The screenshot also contains parent-reported child failures; those claims
must be checked against the [individual launch evidence](evidence/2026-10-07/worker-launches.md).
One Pi fallback actually completed and reported after an early rest notice.

## 3. Open a completed worker report — draft link and evidence are available

End Bound Impersonation Auth Flows (THE-4562) has a final report stating build,
linking draft PR #3818, and listing test evidence and residual gaps. The link
and report are useful; the test results are the worker's reported evidence,
not independently rerun by this audit. One earlier loading screenshot was
rejected and is not part of this walkthrough.

![The completed report linking draft PR 3818](evidence/2026-10-07/ui/03-worker-draft.jpg)

## 4. Pull Requests → Filters → PR number — search works, naming adds friction

Open Pull Requests and Filters. Type 3818, select the matching PR/filter
result, then Show matching PRs if the picker remains open. This is how to
find the output without searching the full 76-PR list. The control is named
Filters even though it is also the search/jump entry.

![Searching for the Night PR number](evidence/2026-10-07/ui/04-find-pr.jpg)

No Review/Fix/Draft action was changed. The temporary PR filter was cleared
after the audit.

## 5. Your drafts → check the actual PR state — readable and independently confirmed

The filtered result places #3818 under Your drafts and explicitly says draft.
The Draft switch is an action; reading its current value is sufficient for
this check. Independent GitHub reads during the monitor confirmed the ten
Night PRs were open, draft, unmerged and had no auto-merge.

![The Night PR visible under Your drafts](evidence/2026-10-07/ui/05-pr-draft-status.jpg)

The app was left on Day Reviews beside THE-4792's pending decisions. No
worker was prompted or steered.

## Improvements tied to the evidence

| Priority | Change | Evidence / ticket |
| --- | --- | --- |
| First | One openable Last night ledger: ten drafts, four decisions, one program request, double coverage and last-read time | Steps 1–3; [NIGHT-08](issues/08-open-last-night-results-before-morning-report.md) |
| First | Fix the unreadable worker feed; show a failed/stale read and preserve direct worker links | Steps 1–2; [NIGHT-04](issues/04-bound-worker-feed-and-show-read-failure.md) |
| High | Separate Inactive, Awaiting your decision, Draft reported and Returned; do not use Done for every resting chat | Steps 1–3; [NIGHT-09](issues/09-separate-inactive-from-completed-work.md) |
| High | Bring WAIT questions and recommendations into the Night result view, with their actual authority/owner | Step 2; [NIGHT-06](issues/06-make-wait-decisions-visible-and-structured.md) |
| High | Show why no double acted for each opportunity, instead of a reassuring AFK flag with zero unexplained counters | Step 1 and durable audit; [NIGHT-05](issues/05-explain-double-dispatch-per-opportunity.md) |

A calm result view should lead with those outcomes and the next required
decision, then let Brian open the evidence. Old goals, retrospective findings,
unrelated proposals and the full daily timeline should not compete for its
first screen. NIGHT-08 owns that authored Day composition; no additional
generic dashboard is proposed.

## Accessibility and evidence limits

Visible labels make worker/PR search usable, but long clipped titles and
green settled dots do not communicate outcome reliably. The Night and worker
links should have full accessible names and visible status words. Disabled
actions need their reason available without hover and a working alternative.
The PR search was driven through its accessible combobox and list entries.

This is a desktop light-mode audit at the user's current split-pane size.
Phone layout, dark mode, contrast ratios, keyboard-only traversal and a
screen-reader pass were not tested; no WCAG compliance claim is made.
Screenshots prove visible state and navigation. They do not prove code
correctness, every model invocation, the original MCP exit cause or a hidden
double decision.
