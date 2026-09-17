# WC-05 — A Worker's PR is self-reviewed before it is undrafted

ID: WC-05
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Today a Worker opens its PR as a draft, calls `babysit`, and the session moves
into PRs, which watches CI, reviews and merges. Nothing reviews the PR before
the world sees it: the first review a Worker's PR gets is the reviewer lane's
(or a person's), on a PR that is already out of draft.

Brian asked for this on 2026-09-16 in a Worker's own chat — "let's edit the
workers <> prs contexts integration on Tend to allow self review before
undrafting a PR" — and the Worker could not change the context it was running
in. That failure motivated the agent-context-replacement flow
(`docs/adr/2026-09-16-agent-context-replacement.md`) and the session-owned
workflows (`docs/adr/2026-09-17-session-owned-contexts.md`). The change itself
is still owed.

## Outcome

A Worker's finished PR stays a draft until it has been reviewed by a session
that did not write it and that review lands clean. The self-review's findings
come back to the authoring Worker as mail; it fixes and pushes; the review runs
again at the new head. Only when the review lands with no blocking finding does
PRs undraft the PR (`setDraft(number, false)`, `contexts/prs/lanes.ts`) and
begin the ordinary babysit. Brian sees the state on the PR's row (`self-review`
· `fixing` · `ready`) and can read each review.

## Shape

Two ways to build it; the first ticket picks one and says why:

1. **In PRs' lanes.** A `self-review` lane before `babysit`: on handoff of a
   draft PR, PRs delegates a background reviewer (a session that never saw the
   builder's reasoning) with `reviewBrief`; `reviewed { land: false }` on a
   draft means "findings back to the author"; PRs mails the author, waits for a
   new head, re-runs; `reviewed` clean → `setDraft(false)` → babysit. Uses the
   existing `rereviewBrief` head-moved rule.
2. **As a workflow the Worker owns.** `build → self-review → undraft` as nodes
   (session-owned contexts): the Worker enters `build`, hands the diff to a
   spawned reviewer in `self-review` (`via: spawn`, handoff `diff`, inject
   workspace), the reviewer's outcome flows back; `undraft` is the step that
   calls PRs' `setDraft`. Promotable once it proves generic.

Either way the review must be a different session on a model Brian chooses,
and the undraft must be gated on the review's own landing judgment, never on
the author saying it is fine.

## Acceptance criteria

- [ ] A PR opened as a draft and handed to PRs is not undrafted until a review
  session that is not its author files `reviewed` with `land: true` at the
  PR's current head.
- [ ] Blocking findings reach the authoring Worker as mail naming the PR and
  the head; a new head restarts the review; the row says `self-review` while
  it runs and `fixing` while the author works.
- [ ] Brian can read each self-review on the PR's desk and post one himself
  (the held draft path already exists).
- [ ] The reviewer's model and effort are the parent's to set (decision J on
  the launch page).
- [ ] The change is made through the replacement flow (`contextSource` →
  edit → `replaceContext` → Brian's press → `landReplacement`) by a Worker —
  the first live use of that flow, recorded as evidence here.

## Open questions / prerequisites

- The replacement flow needs the layout change first (every live context is
  a symlinked tree the daemon refuses; `.scratch/context-replace-layout.sh`).
- Whether a self-review that only finds nits should still block the undraft,
  or land with a comment — the landing judgment vocabulary (`land`/`hold`,
  `lib/landing-judgment.ts`) already distinguishes them.

## Comments

2026-09-17 — Opened so the change that started the agent-context-replacement
and session-owned-workflows work is not lost behind them.
