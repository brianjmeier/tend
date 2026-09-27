# ST-09 — Is a drawing better than typing: a benchmark for agent diagrams

ID: ST-09
Status: ready-for-agent
Type: research
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: WB-09
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Brian at 25:59: "I've iterated the prompt a ton and I'm still not satisfied
about how they do diagrams. So if it's just not useful and it's not better
than typing, I don't think it works. I feel like it works really well for
explaining things." The RLS registry drawing (26:58) was the win Tiago
noticed and asked twice whether the agent drew. The 2026-09-15 board prompting
audit has countable rules; nothing runs them.

## Outcome

A benchmark that says, per fixture, whether the drawn answer beat the typed
one, and a score the board prompt iterates against.

## Acceptance criteria

- [ ] Six to eight "explain this to me" fixtures from real sessions (the RLS
  registry among them), each run twice: drawn on the board and typed in the
  transcript, same model, same context.
- [ ] A judge scores the audit's countable rules (shape count, label length,
  arrows in, one idea per box) plus time-to-understanding by a person reading
  each; the rubric is in the ticket before the first run.
- [ ] The current prompt's score is on the ticket; one prompt revision is
  tried against it and its score recorded, win or lose.
- [ ] If drawing loses on every fixture, say so; the board's demo frame in
  ST-01 moves to a fixture where it won.

## Comments

2026-09-18 — Filed from the canvas (WB-09) into the Stations project.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#96 (P3)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Research/benchmark design with real judgment calls on rubric and fixture selection.

Definition gaps:

- 'the rubric is in the ticket before the first run' is a criterion about the ticket's own future state, not a testable behavior — no rubric is on the ticket today.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Split by the [Board project](../../board/spec.md). The deterministic machine half (crossings, shared segments, displaced labels, label px at Fit, text fill) is [BD-23](../../board/issues/23-drawing-scorecard.md), which gates the layout and routing tickets BD-24–BD-29. This ticket keeps the human half (drawn versus typed, time to understanding) and should run after [BD-36](../../board/issues/36-guidance-checks-content.md). The 2026-09-23 audit found the guidance's flagship example fails because of the helper's layout, whatever the prompt says.
