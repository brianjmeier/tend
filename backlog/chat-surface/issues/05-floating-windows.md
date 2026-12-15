# CH-05 — Floating chat windows

ID: CH-05
Status: wontfix
Type: task
Created: 2026-09-09
Project: chat-surface
Spec: [Chat surface](../spec.md)
Difficulty: XS
Model: Brian (human)
Effort: low

## Problem

D7 deferred floating chat windows. The desk redesign (DK-01…06) reshapes how
regions are sized and tucked, which may make a detached window unnecessary or
may make it the natural way to keep a conversation beside another app.

## Outcome

Decide after DK-01 whether a conversation can detach into its own window, and
if so ship it on the detached-window mechanism `desktop/mod.rs` already has.

## Acceptance criteria

- [x] Triage against the desk redesign; record the decision here.

## Comments

2026-09-09 — Opened from LD-06 (D7).

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#107 (P3)** in the 2026-09-22 prioritization.
Assignment: XS · Brian (human) · low effort — Product decision gated on DK-01's outcome; nothing for an agent to build until that lands.

Definition gaps:

- The ticket explicitly cannot be triaged until DK-01 lands; DK-01's Status: line is still ready-for-agent (not done) in backlog/README.md, so this ticket is correctly un-actionable right now, but nothing tracks that dependency as a formal blocker

Proposed acceptance criteria:

- [ ] Record the triage decision here once DK-01 closes, referencing its final region model

Needs Brian:

- Whether a detached conversation window is still wanted once DK-01's peer-region desk ships

Still waits on: DK-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

15 December 2026 — Folded into [OVR-05 — Any Tendy can be brought out of the window](../../tendy-overlay/issues/05-any-tendy-comes-out-of-the-window.md). On desktop, “Open in its own window” already moves the garden board with its conversation into a separate window (a76612f5a, 45491977d). Keeping a conversation above other apps is different: Home has that panel on the Mac (d1f37b859). OVR-05 tracks bringing other Tendies out and what those panels should show. No separate chat window to build here.
