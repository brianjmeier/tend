Ready to implement, subject to the stated runtime proof. No remaining concrete plan blockers.

The revision resolves all three prior blockers: [one authoring owner consumed by Workers](backlog/prs-rules-engine/workflow-source-plan.md:25), [behavioral preservation or explicit refusal of non-default options](backlog/prs-rules-engine/workflow-source-plan.md:31), and [receipt-authenticated supervision retaining child handles across daemon restart](backlog/prs-rules-engine/workflow-source-plan.md:40).

Approval remains conditional on proving supervisor-crash and descendant ownership, bounded verified teardown, and failure without persisted-PID signaling. The plan explicitly requires stopping the proof if those guarantees fail. Existing same-machine/source-containment checks, exact node grants, and the prohibition on a production test adapter remain intact.

Read-only review; no files changed or runtime tests run.