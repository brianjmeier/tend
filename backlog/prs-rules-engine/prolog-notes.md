# RE-01 optional offline Prolog explanation

This is a diagnostics CLI, not a station action, daemon procedure, SDK call, or policy engine. The station remains the only policy authority. An owner captures `evaluateSnapshot` or `evaluateObligations`, copies its own facts, applies each *actual declared station action* to the copy, then re-evaluates that copy through the same TypeScript policy. Feed those already evaluated results to the CLI; do not invent hypothetical evidence by deleting a hold or altering a serialized decision. No PR detector, mailbox, GitHub write, or memory migration is repeated here.

## Input contract

A JSON file with exactly `{ "evaluation": Evaluation, "alternatives": [{ "label": string, "evaluation": Evaluation }] }`, where `Evaluation` is the actual shared engine's `SnapshotEvaluation` **or** `ObligationEvaluation`. A snapshot has only its decision and ordered named checks (`passed`, `doesWait`, reason); its standing summaries are empty. An obligation evaluation additionally has route, scope, generation and outstanding/assigned/satisfied standings (`id`, reason, assignmentIds). Every alternative uses the same evaluation variant, check names and check order; obligation alternatives also keep the same route, scope and generation. Compute their decisions and standings *before* launching Prolog. Labels and reasons should be short, public-facing phrases without credentials or full subjects. The CLI refuses malformed/inconsistent snapshots, not unverifiable policy claims from a manually edited file.

SWI derives ordered blockers, standing summaries and the changes between a current snapshot and the station-evaluated alternatives. TypeScript supplies the decisions, checks and receipts; it never adopts a Prolog answer as a new policy result. The output shows names and reasons, never route, scope, opaque identity, assignment ID or original facts. The CLI permits only `why` and `alternatives`; neither JSON nor command-line arguments can submit a Prolog goal.

## Selection-table evidence

`selectSnapshot` returns `{ selected, branches: [{ name, evaluation }] }`; this CLI does **not** treat that table as one snapshot. When `selected` names a branch, find that exact branch, feed only its nested `.evaluation` as a snapshot, and keep its `name` as the **label alongside the CLI answer** in the station/caller's presentation. An unused branch's `decision: "refused"` says only why that *candidate branch* was ineligible; it is **not** the table's operational refusal. Do not send unused branches as current blockers. If `selected` is `null`, no branch was selected: report that separately; do not choose the first refused branch as a fallback. Re-evaluate a hypothetical through the same TypeScript table and extract its selected branch independently. If it selects a different branch, keep both names and run separate labeled `why` queries instead of putting the different check rosters into one `alternatives` comparison.

The focused test uses the real Pantry `placementOf` table: `wait` is explicitly selected with zero checks even though the earlier `reuse`, `prepare`, and `recycle` branches are refused; under the TypeScript-recomputed capacity hypothesis, `prepare` is selected instead. Both answers retain their selected labels outside the CLI JSON and have no operational blockers. Retrospective's `requestDecisionOf` has the same selection shape. The CLI accepts only the selected branch's `SnapshotEvaluation`, never the selection table or a full subject.

## Install and run

From this repository worktree (not the installed Tend configuration):

```sh
env -u CLAUDECODE /opt/homebrew/bin/bun install --cwd tooling/verification/rules-engine-prolog/runtime --frozen-lockfile
env -u CLAUDECODE /opt/homebrew/bin/bun tooling/verification/rules-engine-prolog.ts --input /absolute/path/to/captured-evidence.json --query why
env -u CLAUDECODE /opt/homebrew/bin/bun tooling/verification/rules-engine-prolog.ts --input /absolute/path/to/captured-evidence.json --query alternatives
env -u CLAUDECODE /opt/homebrew/bin/bun test tooling/verification/rules-engine-prolog/index.test.ts
```

The existing experiment C installation at `/private/tmp/re-01-states/node_modules/swipl-wasm` was reused read-only through the trusted runner seam for the proof below; the public CLI does not accept a user-chosen runtime/code path. The reproducible local install is pinned to `swipl-wasm@8.2.0` in this tool's own manifest/lock; its unpacked package is about **13 MB**, not a 13 MB download. The root manifest and lock are unchanged. Its ignored `runtime/node_modules` may be deleted independently; neither installation touches `~/.config/tend/`.

The focused tests construct PR facts, snapshot checks, assignments and receipts through the **actual PR station policy and shared TypeScript engine**, then run the actual SWI adapter, including hostile quote/backslash/newline/control/Unicode strings, missing runtime, and a clock-controlled kill/join of the exact diagnostic child. Eight tests passed with no failures. Separately, the existing candidate C package was reused by pointing the trusted runner at that package; the package entry's SHA-256 was unchanged before/after. The captured CLI proof used `.cache/rules-engine-prolog/example-evidence.json` generated from the PR station's `standingOf` over its declared fix checks, then ran both commands above with that path. Results: `why` listed the fixing switch as the blocker and the base conflict plus failing CI as owed; `alternatives` showed the switch-on scenario clearing that blocker and the CI-recovery scenario removing the CI obligation. A second captured file, `.cache/rules-engine-prolog/snapshot-evidence.json`, exercised the CLI with `evaluateSnapshot` from those same real PR checks and returned the cleared blocker with empty standings. The captured obligation JSON's SHA-256 stayed unchanged. No private PR title, route/head or opaque ID appeared in output.

## Bounds and limits

Input is at most 65,536 UTF-8 bytes; each text field at most 256 UTF-16 units; at most 64 checks, 128 total standings and 8 alternatives; output at most 16,384 bytes. The worker holds no cache. All data atoms are UTF-8/base64url quoted before being put in fixed Prolog terms. The parent enforces a 10-second diagnostic budget by killing and joining **its own child**; synchronous `SWI.query.once()` is not interrupted inside the worker. Failure to install/load SWI, invalid or oversize evidence, worker failure, and timeout refuse this optional diagnostic without changing the captured inputs or station execution.

The CLI cannot authenticate an arbitrary manually authored JSON snapshot. The source of trustworthy what-if evidence remains the station owner's copy-and-re-evaluate action. This offline tool does not add an agent-facing station action or a live UI; those owners must decide and expose their own safe snapshot/action surface separately. One CLI invocation launches one child and finishes it; there is no process per Tend SDK call.
