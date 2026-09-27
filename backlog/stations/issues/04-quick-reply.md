# ST-04 — Answer a worker where you are: the quick reply

ID: ST-04
Status: ready-for-agent
Type: task
Created: 2026-09-18
Blocked by: [HR-01](../../human-requests/issues/01-authored-request-reply.md)
Spec: [Stations](../spec.md)
Was: HR-04
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

A question from a worker is a red mark on a row, and answering it means
leaving your desk to open that worker. Brian at 33:23: "I even thought about
getting like a small pop up here, like a mini chat interface. If someone has a
question and then I answer right away and then I come back to what I'm
supposed to doing." This is frame 0:00 of the demo (ST-01) and the first
beyond-chat thing a stranger should feel.

## Outcome

From any screen a question is answered in two presses without navigating; the
reply travels through HR-01's authored request; the desk behind it never
changes.

## Acceptance criteria

- [ ] A pop-over opens from the mark, anchored to the row (Quick reply
  artboard): the ask in ink, its age, a composer, `Reply` as the lead press
  with a glyph, `Open its desk` as the quiet door. On send the mark clears and
  the desk behind it is untouched.
- [ ] The reply is the authored request's reply (HR-01), not a new
  conversation turn; a stale or already-answered request is refused with the
  reason, never re-asked.
- [ ] The same card is the pop-over from the sidebar mark and the phone's
  notification (HR-02's surface); drafts survive a reconnect.
- [ ] Keyboard: the composer takes focus on open, ⌘↵ sends, Esc closes without
  sending.
- [ ] Verified with the desk open on another worker: the reply lands on the
  asking worker, the open desk did not move.

## Comments

2026-09-18 — Filed from the canvas (HR-04, Quick reply artboard) into the
Stations project.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent (blocked, unchanged)** (launch-critical).
Ranked **#33 (P1)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend interaction UI (renderer pop-over plus phone parity) is Fable's domain per repo convention.

Definition gaps:

- Blocked-by HR-01 is itself unbuilt (no durable authored-request/reply mechanism found in code) — this ticket cannot truly start until HR-01 lands.
- The 'desk did not move' verification criterion names no test file.

Proposed acceptance criteria:

- [ ] Name the regression test explicitly, e.g. a `quick-reply.test.tsx` asserting the open desk's worker is unchanged after a reply.

Still waits on: HR-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
