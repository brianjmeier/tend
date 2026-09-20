# ST-09 — Is a drawing better than typing: a benchmark for agent diagrams

ID: ST-09
Status: ready-for-agent
Type: research
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: WB-09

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
