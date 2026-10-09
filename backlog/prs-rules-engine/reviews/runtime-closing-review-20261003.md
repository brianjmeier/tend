# Independent accounting review — 2026-10-03

Reviewer: separate read-only Opus agent. Verdict: request changes. The review covered the pure ledger, shared lane runtime and PR/Backlog execution paths against the recorded plan. These findings are repair requirements; this file does not claim they are closed.

## Findings

| Priority | Counterexample | Required outcome | Owner |
| --- | --- | --- | --- |
| P1 | A modern Fix assignment reports `reviewed` and invokes GitHub post because admission checks identity/session but not lane/report semantics. A held review continuation with `land: true` can likewise publish without Post. | Station-owned report-kind/phase admission precedes effects; held revisions update draft, explicit Post publishes. | PR policy + work runtime |
| P1 | Self-review debt is mailed directly to a completed retained fixer; `self-review:3` remains outstanding after its report and draft checks prevent automatic recovery. | New work is captured and persisted before dispatch, even on a retained session. | PR policy |
| P1 | Lost undraft settlement on PR 9 leaves a durable uncertain claim; the next tick throws before PR 10's newly red CI can start, with no accessible recovery surface. | Hold only the uncertain subject; other subjects continue; reconciliation uses verified source evidence through a station action. | Work runtime + station policy |
| P1 | Manual Post publishes before `core.complete`, then clears draft in a second write. A failed write can duplicate publication or leave a credited draft stranded. | Durable pre-effect claim and one atomic captured-credit/draft-clear settlement, retaining ambiguity on lost results. | PR policy + work runtime |
| P2 | Backlog Start updates Linear before press can commit an assignment. A refused write leaves the ticket moved with no captured Start or builder. | Admit/persist Start before outside state change and delegation. | Backlog policy |

Anchors at review time: `lib/lanes/bridge.ts:25–40`, `prs/lanes.ts:239–249`, `prs/store.ts:493–502,585–601`, `lib/lanes/store.ts:328–330,366–386,689–697`, `backlog/store.ts:175–181`. Paths are under `examples/stations/brian/`; line numbers may move during repairs.

## Reported verification

The reviewer ran owned-interface probes reproducing the cases above, 150 focused lane/PR/Backlog tests, a further 251 PR/Backlog/mailbox tests, and examples types under Bun 1.4.2. The first invocation accidentally selected Bun 1.3.2 during an in-progress edit; the pinned-runtime rerun passed. They did not run the full repository suite or isolated daemon/UI proof.

The original probes were in-memory; no probe files were written. Public regression insertion points: `prs/obligations.test.ts` for kind/identity and retained-fixer work, `prs/presses.test.ts` for held revision and write failures, `prs/ticks.test.ts` for uncertainty isolation, and `backlog/backlog.test.ts` for source-update ordering. Fixture write controls belong in their existing file adapters.

## Follow-up findings and controls

- **Verified P1: incomplete nested identity windows freeze refresh.** The query takes the last 100 comments/review-request events, and existing pagination covers PRs only. A valid partial connection repeatedly rejects the whole refresh and prevents another PR's fresh CI from being observed. Preserve completeness by fetching the missing native identities at the source reader.
- **Verified P1: old held continuation can publish at a moved head.** The in-progress phase check refused only a same-head held report. A held assignment A could report continuation/land at B without Post. Control: explicit moved-head Post captures fresh B and its initial report can publish. Both paths need regression coverage.
- **Not a finding: superseded held reservation.** Hold A, explicitly Post at B, land B, return to A, refresh/restart: A's old assignment is abandoned, admission stale and A's debt outstanding rather than reserved. History retention does not preserve an orphan reservation in that sequence.
- **Not a finding: confirmed Start followed by failed source catch-up.** After the source update succeeded but the next read failed, restart recovered the same Start assignment, delegated once and completed without repeating the Linear update.

Owners have added red/green tests and shared claims for modern/legacy Post, admitted Start and per-subject uncertainty. Explicit safe Backlog recovery, large-window pagination, moved-head continuation admission, fresh actual execution and final independent re-review remain required. Passing targeted counts are not a final approval.

## Architecture impact

No second scheduler or completion book is warranted. Station policy owns admissible report semantics and outside-state reconciliation; the common runtime owns durable transitions and per-subject execution isolation. The pure engine remains independent of sessions, GitHub, Linear and IO. This aligns with `docs/rebuild-plan.md` and the existing action/mail ADRs.
