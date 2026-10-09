# Independent accounting re-review — 2026-10-04

The lead preserved this report from the separate read-only reviewer. The historical request-changes review remains unchanged.

**Disposition: scoped approval of Rules Engine, lane runtime, PRs and Backlog accounting repairs.** This is not approval of remaining lab or branch-wide gates.

## Closed findings

- Report admission rejects wrong-lane kinds and prevents an old held assignment from publishing, including after head movement. Held revision can update its draft; explicit moved-head Post captures a fresh publishable assignment.
- Delivery to a completed retained fixer captures new self-review debt before dispatch. Mail to an active batch does not replace its assignment.
- An uncertain PR 9 no longer prevents PR 10's new fix work. PRs/Backlog expose source-verified recovery through normal actions and desk controls.
- Modern/migrated Posts preclaim the effect and settle credit plus draft removal together across failed writes/restart. An older review without the assignment-specific marker cannot verify a newer Post.
- Backlog Start persists its assignment before changing Linear. Lost responses are source-verified before delegation. Successful update followed by failed catch-up recovers the original assignment on restart without repeating the update.
- Nested GitHub connections are paginated before facts publication. A 143-comment/137-request-event PR retained all 280 ask IDs while another PR's red CI started fixing. A cyclic cursor refused the incomplete read and a valid read recovered.
- Held A superseded by landed B leaves A outstanding, not orphan-reserved, when the source returns to A, including after restart.

## Actual verification and limits

Independent owned-interface probes covered these sequences. Bun 1.4.2 suites: **316/316** PR/runtime/UI and **107/107** Backlog/action/UI tests passed; examples types passed. React `act(...)` warnings appeared without failures.

The successful Start update / failed source read / restart sequence was verified through an injected source interface. The owner subsequently added the missing regression in `backlog.test.ts`; the lead reran 15 Start/source tests (81 assertions, zero failures) and committed it as `70de10e80`. This later regression does not change production accounting. The reviewer did not run the whole repository suite or fresh daemon/UI lab.

No accounting source changed after `7561f150e` in this review. The reviewer inspected its equivalent `withSubjectMemory` extraction; later commits concern workflow authoring and validation. The pending latest-main conversation rebase is outside this disposition.

Verdict: **comment-only scoped accounting approval**, not branch-wide merge approval.
