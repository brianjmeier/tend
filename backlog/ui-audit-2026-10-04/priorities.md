# Current design work order

Decision: Brian, October 4, 2026. The UI/IA audit is the current design priority; Tendy is deferred. This orders the design effort, not unrelated release or backend work.

| Order | Finding(s) | Prototype / discussion | Why first |
| --- | --- | --- | --- |
| 1 | IA-01, IA-02 | Day settings as an authored destination; clear staged versus immediate persistence | Directly addresses Brian's IA example and a confusing Cancel boundary. |
| 2 | UI-01 | Goal/edit draft with explicit commit/cancel and preserved unsaved text | Makes a common action understandable with pointer and touch. |
| 3 | VIA-05, VIA-25 | Pending worker question: readable context, exact request identity and reply handoff | An agent-first decision must be readable before answering. |
| 4 | VIA-06, VIA-02 | Station health/recovery versus workflow attention | Recovery and work decisions have different owners and consequences. |
| 5 | IA-03, VIA-09 | Global configuration, effective launch values and authored station settings | Clarifies settings hierarchy across stations after the Day example. |
| 6 | IA-04–06, VIA-13–17, VIA-22 | Desk, chat, file paths, search, board regions and review evidence | Preserve resource identity, visible outcomes and usable space across work surfaces. |
| 7 | Remaining Next findings | Filters/facets, station discovery, policy sequences, credentials, Day scheduling/end status, port validation, finding navigation and Markdown | Group by actual user flow, then revisit priority with Brian. |

The report's First/Next markers are evidence-based proposals, not measured severity scores. This order is a discussion starting point. A later verified task blocker can move earlier; append the reason rather than silently re-ranking.

For every proposal keep: the exact before evidence, what the person/agent is trying to do, the information hierarchy, a working prototype, its states, the tradeoff, its architecture owner, the question being discussed, the decision and a falsifiable behavior check. The concept skills explain the reasoning; coverage records which concrete states were observed.

[Remaining flow map](report/reviews/remaining-flow-plan.json) guides evidence capture within each flow. The full remaining finding set stays in [audit.json](report/audit.json) until decisions justify individual implementation tickets.
