# Rules audit continuation review

Worktree: `/Users/brianmeier/.codex/worktrees/21fd/tend`

Base: `0e88f4a6f`; branch: `codex/rules-audit-simplification`.

Brian assigned planning/review to the lead and implementation to Luna. One
`gpt-6-luna` worker implements successive scoped slices in this worktree. The
lead reviews source and runs independent verification before the next slice.

## Slice 1: direct station decisions

Accepted after corrections. Day no longer interprets failed generic checks as
successful done/resume outcomes; its typed decision carries the needed run or
due value internally. Workers admission, notice, and pause use direct
predicates, and the unused monitor policy wrapper is deleted. Retrospective
returns its selected run with a reuse decision and projects the existing
explanation from that decision.

Review corrections addressed: remove Day's leaked internal `due` result field,
use real narrowing instead of a due cast, remove the impossible resume-start
guard, and reuse exported diagnostic types instead of copied declarations.
Caller tests cover the public report result and Retrospective's original
branch/check explanation values.

Independent lead verification:

- Focused Day report, monitor runner, and Retrospective station: 32 pass,
  zero fail, 192 assertions.
- Differential compatibility against the handed-off source: 587 Day claim/
  resume results match exactly, including full diagnostics, books, runs,
  timing, early opening, persisted sweeps, invalid meetings, and missing runs.
- Source review confirms monitor baseline/change/alert/never and pause
  behavior is equivalent; retrospective explanation stays read-only.
- Luna's examples typecheck passes; no behavior or resource changes requested.

The first slice removes indirection, rather than producing a large net deletion.
Its production footprint is measured with the complete continuation below.

## Slice 2: captured execution admission

Accepted after corrections. The existing lane owner resolves drafted execution,
manual completion selection/effect identity, and session report lookup/admission.
PR Post and modern Post recovery use the resolved assignment/session. Backlog
stops scanning held bindings, reservations, current bindings, and assignment
generations to choose manual Spec completion. One local posted-Spec memory
update retains the distinct normal and recovered source baselines.

Review preserved an existing authority distinction: external worker reports
still use `bridge.admitReport`; the loop's identity-lane settlement path stays
unchanged. The new lookup does not require a subject where old Backlog validation
required only memories. PR still checks its subject and domain refusal locally.
Modern manual recovery compares the captured assignment id, scope, and effect
key; legacy recovery also compares its stored session. Native proof stays local.
No field was added to the retained claim or ledger schema.

Independent lead verification: 147 pass, zero fail, 734 assertions across the
lane store, PR admission/obligations/recovery, and Backlog. The source retains
write-before-effect, lost-response/restart, captured A versus newer B, held
continuations, legacy Post, and unrelated-subject progress. Luna's examples
typecheck passes. `slice-2-review-tests.log` records the independent run.

## Slice 3: resolved Pantry decisions

Accepted after corrections. Placement now owns candidate eligibility and oldest
idle selection, returning the selected instance with reuse/recycle. Pool gets
a ready database/connection, configured value, refusal, or settled configuration
result from typed decisions. Execution and explanation use the same selection;
the explanation projects only the existing evaluation shape. Resource jobs,
the serialized queue, request identities, and all resource effects stay in Pool.

Review removed a second conditional selector after evaluation and unnecessary
request payload/guards from wait/open decisions. The oldest-idle caller test
releases the second-created database first, proving selection is independent of
creation order. The Prolog caller test now supplies an actual occupied pool
snapshot rather than preselected candidate facts.

Independent lead verification: Pantry plus real offline Prolog have 28 pass,
zero fail, 108 assertions. Differential compatibility compares 27 readiness/
configuration cases with the handed-off source: evaluation, diagnostics, and
resolved outcomes agree exactly. Luna's examples typecheck passes.
`slice-3-review-tests.log` and `pantry-compatibility.ts` record the evidence.

## Size and remaining decisions

Production: +297 / -201, net +96 lines. Caller tests: +47 / -9, net +38.
These counts exclude this plan/review and ignored verification files. The
change removes caller reconstruction and puts typed boundaries around existing
decisions; it does not deliver a large net production deletion. It adds no
durable state or daemon workflow policy. The library remains local authoring
code. Public `tend/rules` packaging and unified workflow transitions remain
future decisions. The retained private lab cleanup issue is unchanged.

## Closing verification

All ordinary targets have clean results on the final source. The successful
UI retry is combined with the four other successful shards below:

| Target | Pass | Fail | Skip | Todo |
| --- | ---: | ---: | ---: | ---: |
| Core | 3,728 | 0 | 41 | 18 |
| Stations | 798 | 0 | 0 | 0 |
| Machines | 866 | 0 | 96 | 0 |
| UI (retry) | 2,955 | 0 | 0 | 0 |
| Examples | 3,581 | 0 | 5 | 0 |
| Total | **11,928** | **0** | **142** | **18** |

`bun run check-types` passes core, UI, and examples. `bun run check-deps` passes
architecture boundaries across 1,140 source modules and runtime ownership
across 188 daemon modules. `git diff --check` is clean.

Executed with `/opt/homebrew/bin/bun` 1.4.2 and pinned nested PATH, removing
`CLAUDECODE`, `TEND_SOCKET`, and `TEND_SESSION_TOKEN`. The permitted ordinary
shards also remove `TEND_ACCEPTANCE`, point `TEND_CHROMIUM` at the existing
Chrome executable, disable Wrangler metrics, and keep Wrangler logs in
`.cache/rules-audit-continuation/wrangler-logs`.

Failures retained, without source changes to conceal them:

- Initial plain `bun test` under the filesystem/network sandbox: 11,577 pass,
  360 fail, two errors, 141 skips, 18 todos. Unix/TCP listener creation was
  refused (`EPERM`), and Wrangler's default log write was outside the writable
  tree. This is not a green full-suite result.
- Permitted `bun run test`: 11,927 pass, one fail, 142 skips, 18 todos, no
  errors. The unchanged UI timing sampler at `tooling/visual/board-proof.test.ts`
  failed its per-frame sample-count assertion under parallel load. It had
  passed the initial serial run. A subsequent permitted `bun run test:ui`
  passes all 2,955 tests without any source change; the table uses this result.

Logs: `final-bun-test.log`, `final-test-shards.log`, `final-ui-rerun.log`,
`final-types.log`, and `final-boundaries.log` in the ignored evidence directory.
The explicit real-resource gates, a new six-station lab, renderer/native builds,
and hosted CI were not rerun for this authored-policy refactor. No push,
publication, merge, dependency installation, or installed Tend change occurred.

## Changed paths

Production under `examples/stations/brian/`:

- `lib/lanes/store.ts`
- `stations/backlog/store.ts`
- `stations/day/report.ts`
- `stations/pantry/lease-policy.ts` and `stations/pantry/pool.ts`
- `stations/prs/store.ts`
- `stations/retrospective/request-policy.ts` and `stations/retrospective/station.ts`
- `stations/workers/monitors/monitor-runner.ts`; `monitor-policy.ts` deleted

Caller tests: Day `report.test.ts`, Pantry `pool.test.ts`, Retrospective
`tend.station.test.ts`, and
`tooling/verification/rules-engine-prolog/index.test.ts`.

Documentation: `backlog/prs-rules-engine/audit-continuation-plan.md` and this
review. Changes remain local and uncommitted on the continuation branch.

## Verification evidence

Local ignored evidence lives in `.cache/rules-audit-continuation/`:
`admission-pantry-baseline.log`, `slice-1-review-tests.log`, and
`day-compatibility.ts`. The focused admission/Pantry baseline had 166 pass,
zero fail. No historical private lab cleanup or installed app was exercised.

## Subsequent rebase and publication — 2026-10-06

The review above records the source and local status before Brian's later
instruction to rebase and push. The three slices were checkpointed, replayed
onto current main, and integrated with its explicit caller ports. The newer
[`rebase-20261006.md`](rebase-20261006.md) records the final source, additional
transfer regression, verification, and publication outcome. The retained lab
cleanup limitation and future library-packaging decisions remain unchanged.
