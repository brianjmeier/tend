# Tend interface and information architecture audit

Created: 2026-10-04
Priority: P0 — current design focus, ahead of Tendy
State: Working audit; proposal discussion and prototypes next

Brian's decision on October 4: prioritize this audit and start here with prototypes of the proposals and discussion of the issues. Tendy is a separate deferred idea.

## Preserved report

- [HTML report](report/index.html): findings, proposals, information architecture, skill lenses, screenshots and flow coverage.
- [Agent-readable findings](report/audit.json), [captures](report/captures.json), [coverage](report/flow-coverage.json), [remaining flow plan](report/reviews/remaining-flow-plan.json).
- [Build provenance](report/build-provenance.json), [source links](report/source-links.json), [validation](report/validation.json), [independent IA review](report/reviews/astra-ia.json).
- [Design Fieldnotes concept library](design-fieldnotes/index.html) and its [concept skills](design-fieldnotes/skills/index/SKILL.md). Treat these as reasoning lenses, not a checklist of cosmetic fixes.
- [Archive manifest](archive-manifest.json) records the exact source-task artifacts and hashes.

The snapshot contains 151 current captures, 32 findings, 29 concept lenses and 143 source snapshots. It was audited against alpha.67 source `4c95ba1a47f6cd7d73864cbe64d9f3ea74f5ee47`; the checkout receiving this backlog commit is a different revision. The stored build/source comparison remains evidence, not a claim that the app running later still matches.

Coverage is incomplete. The saved progress records native unlock/browser access interruptions and pending explicit mobile enrollment approval. Recheck current access before resuming; preserve source-only, observed and task-verified confidence distinctions. Chat, board, files, settings, all station menus and mobile/native states stay in scope.

## How we work through it

1. Start with [Day settings destination and persistence](issues/01-day-settings-prototype.md), covering IA-01 and IA-02. Bring before screenshots, a working prototype, ownership reasoning and the questions Brian needs to decide.
2. Work through the rest of the [ordered proposal queue](priorities.md) one coherent flow at a time. Each prototype cites finding IDs, screenshots, concept skills and exact source anchors. Discuss the issue and the tradeoffs before promoting the agreed proposal to an implementation ticket.
3. Complete [remaining coverage](issues/02-complete-flow-evidence.md) alongside the relevant prototype work. Keep uncovered branches explicit; static source and responsive browser screenshots do not prove native outcomes.
4. Record Brian's decisions in the issue Comments and proposal record. Test a change against its actual task and architecture owner. Separate station-authored behavior from generic kit/renderer behavior.

The preserved report is a baseline. Reconcile against the latest build when a flow is revisited and replace stale current evidence deliberately. Existing September UX/Board/Day tickets retain their history; map overlap before creating duplicate implementation work.

## Boundaries

This filing does not implement or approve any proposal. There is no new Day/Tendy core route or workflow interpretation. Respect the current SDK and `docs/architecture.md`: station semantics stay authored; Tend exposes generic navigation, sessions, requests, grants and the catalogued SDK. Real state-changing QA needs owned disposable fixtures or the specific authorization required for the action.

## Tickets

- [UIA-01 — Prototype and discuss Day's settings destination and persistence](issues/01-day-settings-prototype.md)
- [UIA-02 — Complete and refresh the remaining flow evidence](issues/02-complete-flow-evidence.md)
- [UIA-03 — Discuss the remaining proposals through concrete prototypes](issues/03-prototype-remaining-proposals.md)

## Comments

### 2026-10-04 — Brian's priority decision

“for the audit prioritize it and we are going to start there with prototypes for the proposals and discussing the issues.” Tendy is kept in the backlog with its prototype for a later return.
