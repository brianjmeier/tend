# Preserved main edits: reconciliation

Audited stash `ff5e129798c4d1152a99ac57329a5d12b77de8ff` against integrated
main `8f0315fad19e89ee7c2e2a218ffe0af883fa101f`, including its untracked-file
parent. Brian requested integration now rather than deferring these edits.
An independent subagent reviewed the comparison and found no missing
substantive addition or unresolved product decision.

All paths below are relative to `examples/contexts/brian/`, except the
TypeScript configuration.

## Already identical

These fourteen files match the preserved version:

- `contexts/workers/board-guidance.ts`
- `contexts/workers/monitor-guidance.ts`
- `docs/desk-upgrade-2026-09-11.md`
- `docs/glossary.md`
- `lib/file-authoring.test.ts`
- `lib/monitor-actions.ts`
- `lib/monitor-runner.ts`
- `lib/monitor-runtime.ts`
- `lib/pr-babysitting.ts`
- `lib/search-fields.ts`
- `lib/session-continuation.ts`
- `lib/specialist-prompts.ts`
- `lib/worker-monitors.ts`
- `examples/tsconfig.json` (repository-relative)

## Additions preserved in evolved files

- `lib/github-budget.ts`: retry checks honor an existing cooldown, and a
  successful concurrent request cannot clear that cooldown.
- `lib/managed-workspaces.ts`: optional spare warming, pruning, and the
  per-root spare limit are present.
- `lib/profile-workers.ts`: monitor storage wiring is present.
- `lib/worker-roster.ts`: reusable private-list storage is present; obsolete
  wake bookkeeping remains retired because delivery now belongs to the daemon.
- `lib/desk-types.ts`, `docs/pairing-on-workers.md`, and
  `lib/worker-desk.test.tsx`: the preserved cleanup and example changes are
  reflected in the current implementation and coverage.
- `contexts/workers/README.md`, `contexts/workers/view-model-rows.ts`,
  `docs/worker-monitors.md`, and `lib/monitor-facts.ts`: monitor information is
  retained in the newer compact count/alert summary, with details in its title.
  Reapplying one chip per monitor would restore the truncation problem covered
  by the current monitor tests.
- `lib/worker-delegation.ts`: spare pruning and warming policy are present.
  Explicit continuation wakes were superseded by daemon-owned mail delivery;
  restoring them would duplicate revive/prompt work. The remaining comment
  correction, “personal context” to “authored context,” is applied here.

All eleven preserved untracked files exist on main: nine are identical and
the two evolved files use the monitor summary described above. No live user
configuration was changed. Clearing this stash after committing reconciliation
does not defer any additions.

## Verification

Focused verification passed: 61 tests, zero failures. Tests cover monitor summaries, worker lifecycle, and daemon mail
delivery, including resting-session revival, idle-session prompting, and
concurrent delivery sharing a wake. The preceding integrated main also passed
the full UI/examples suites, type checks, boundary gates, build, and browser QA
recorded in `2026-09-13-design-adoption.md`. This reconciliation changes only a
comment and this audit record, so it requires no new installation.
