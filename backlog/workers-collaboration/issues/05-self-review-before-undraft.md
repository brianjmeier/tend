# WC-05 — A Worker's PR is self-reviewed before it is undrafted

ID: WC-05
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: low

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
  (the held draft path already exists). *Superseded by Brian's ruling of
  2026-09-22 (#286, `contexts/prs/README.md`): a self-review never reaches
  GitHub but for the undraft, so Post is refused on it and **Send to worker**
  takes its place.*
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

2026-09-17 — First live run (Kimi K3 on dev-brian at xhigh, session
`sess-72a5981c-73f4`). Shape 1 built: a `self-review` lane before babysit,
`selfReview: { model, thinkingLevel }` setting, hold → findings mailed to the
author (`fixing`), new head → re-review (`self-review`), `land: true` at the
head → post + `setDraft(false)`; `keepDraft` on the shared lane memory. The
flow reached `contextSource` in one move (no repository hunt), staged as ask
`b6b9c930` (154 files, `324a530bae3e → e798c542280f`), Brian pressed Allow
in the app; `landReplacement` was refused by the source publication
authority — WC-07. Two gaps surfaced: WC-06 (the draft's tests cannot run on
a devbox; the Worker reached for an SDK shim and was redirected) and WC-07.
Run on the owner's machine, the draft's suite is green except one assertion
(`row(tend, 9)` expecting `isDraft: false`, a field the page row does not
carry; `draftsFlipped` beside it already pins the undraft). The landing goes
through the owner's checkout; the last acceptance criterion stays open until
WC-07 lets a devbox Worker land.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Only a closing pass is needed now: verify the merged self-review lane against the five acceptance boxes and flip Status to done with the commit shas as evidence — no remaining design or code work.

Out of date:

- File's Status line still reads ready-for-agent, but the self-review lane is built and merged: commit 5e355683/a0d856c6 'feat(workers): one `message` verb... a Worker's PR is opened and handed to babysit as a DRAFT that PRs' self-review marks ready (WC-05)'.
- The ticket's own comments record the first live use of the replacement flow succeeding end to end (2026-09-19 01:35Z, per WC-07's log) and note 'the acceptance criterion on WC-05 ... is met once the Worker hears the receipt' — which WC-11 confirms happened for the landing itself (only the tool-call notification was separately lost, tracked as its own bug).
- Later commits (87802df7 'the self-review of your drafts is 100% internal', 930caad6 'a self-review never waits for a click') show WC-05's mechanism has since been refined further on main, well past 'ready-for-agent'.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — live check: **criterion 5 (a Worker lands a change through the replacement flow)
PASS locally** on the real app (main 615df5b3, alpha.46).

- **Setup.** A local Worker ("WC-05: land a change to Shells", `sess-eed84201-10cb`) ran on the
  scripted fake pi, which cannot call tools. Its tool calls were therefore made through the same
  `tend` CLI with that Worker's own session credential. The daemon scoped them exactly as it scopes
  the agent's calls, and history names the session as the author.
- **The flow.** `contextSource` → the button label edited to "Open shell · landed by a Worker" →
  `replaceContext` (ask `98bb6bde`, `875512e8 → 5ca2bce2`) → Brian's real **Yes** on the Worker's row.
- **The receipt.** `landReplacement` returned it **3.75 s** after the press: activation revision
  66, `viewStatus: built`, `change.author = {session sess-eed84201-10cb, machine local}`, with the
  subject and body. A second identical call returned the same receipt.
- **The record.** `contexts.history(shells)` holds the entry, and the Shells header button reads
  "Open shell · landed by a Worker".
- **Before the press,** `landReplacement` answered "Ask … is still open: the person has not
  pressed" every time, as it should.

The self-review change itself landed from the owner's checkout on 2026-09-17 (above). This run
proves the flow the criterion names, not that particular change.

Evidence ([workers-collaboration/evidence/2026-09-23-live/](../evidence/2026-09-23-live/)):
[ask on the row](../evidence/2026-09-23-live/wc-05-a-02-ask-on-worker-row.png),
[after Yes](../evidence/2026-09-23-live/wc-05-b-02-after-press-yes.png),
["landed by a Worker"](../evidence/2026-09-23-live/wc-05-b-03-shells-after-landing.png),
the calls and receipt wc-05-land-receipt.log (`../evidence/2026-09-23-live/wc-05-land-receipt.log`; historical local artifact not committed),
and the video [wc-05-local-press-and-land.webm](../evidence/2026-09-23-live/wc-05-local-press-and-land.webm).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-workers`** (not merged yet):
  - Outcome row 6: a landed self-review reads `Ready · <verdict> · <why>` on the PR's row until the
    head moves, and Auto merge still outranks it (ce700c6b).
  - The review fix (4d838f0c) says the verdict once on the desk.
  - A note on AC3 ("post one himself", superseded by the 2026-09-22 ruling) was added on the branch.
- **Needs Brian:**
  - (a) AC5: accept the 2026-09-23 local live check above as AC5. A Worker's own credential went
    through `contextSource` → `replaceContext` → his Yes → `landReplacement`, and the receipt came
    back in 3.75 s. That proves the flow, not the WC-05 change itself. Or accept the devbox landings
    recorded in WC-07, or waive AC5.
  - (b) #1: say why Shape 1 was chosen, or accept that no reason is recorded.
  - (c) The Ready row reaches his running `prs` context only once it is ported to ai-sharing or
    landed through the replacement flow.
- **Closes when `claude/close-gaps-workers` merges and he accepts AC5.**

### Historical planning branch comments retained at reconciliation

Evidence ([workers-collaboration/evidence/2026-09-23-live/](../evidence/2026-09-23-live/)):
[ask on the row](../evidence/2026-09-23-live/wc-05-a-02-ask-on-worker-row.png),
[after Yes](../evidence/2026-09-23-live/wc-05-b-02-after-press-yes.png),
["landed by a Worker"](../evidence/2026-09-23-live/wc-05-b-03-shells-after-landing.png),
the calls and receipt wc-05-land-receipt.log (`../evidence/2026-09-23-live/wc-05-land-receipt.log`; historical local artifact not committed),
and the video [wc-05-local-press-and-land.webm](../evidence/2026-09-23-live/wc-05-local-press-and-land.webm).
