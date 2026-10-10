# Rules Engine local validation

## Verified implementation — 2026-10-04

The rebased implementation and requested post-PR cleanup passed the complete final clean-source suite: **11,926 pass, 0 fail, 142 skip, 18 todo across 796 files**. Executable gates: **176 pass, 0 fail, 11 skip across 12 files**. Full types, dependency/runtime ownership, desktop and mobile renderer builds passed. Actual six-station/two-node execution, authenticated reports, restart, source-proven recovery and desktop/390px UI were executed through the real daemon and TendApp.

PR [516](https://github.com/brianjmeier/tend/pull/516) was opened before the requested pstack no-comments pass. [The final pass record](reviews/no-comments-pass-20261004.md) reports 25 removed comment nodes, all three accepted flags encoded without changing finite coverage, and complete post-cleanup verification. GitHub jobs were refused before execution due to account billing/spending; that is not a passing hosted CI run ([record](reviews/github-ci-20261004.md)).

Brian explicitly chose to retain three older failed private test owners and finish the verified PR. Their unresolved custody is tracked separately in [Safely retire retained failed private lab owners (RE-02)](issues/02-retained-private-lab-owners.md). They are not claimed cleaned; no historical forced retirement was performed. Only normal exact-head merge confirmation remains after publication of the verified follow-up.

## Run a separate setup

Use Bun 1.4.2 or newer. On this Mac the verified executable is `/opt/homebrew/bin/bun`; elsewhere use the compatible Bun already running the CLI. The launcher validates its canonical executable rather than searching PATH for a fallback.

```sh
ROOT="$PWD/.cache/rules-engine-lab/manual-01"
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts start --root "$ROOT" --port 5198
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts status --root "$ROOT"
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts exercise --root "$ROOT" --station prs --action refresh --input '{}' --await-revision yes
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts exercise --root "$ROOT" --station prs --action explain --input '{"pr":101,"hypothesis":"current"}' --await-revision no
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts restart --root "$ROOT"
/opt/homebrew/bin/bun run tooling/verification/rules-engine-lab.ts stop --root "$ROOT"
```

Choose a **new direct child** of `.cache/rules-engine-lab` and an unused loopback port. Start refuses an existing root. Open the returned URL: it is source-local TendApp, not a layout fixture. Restart keeps the copied source/state; source edits require a fresh root.

Fictional snapshots live in `$ROOT/external/github.json` and `linear.json`. Change them with `fixture --root "$ROOT" --service github|linear --file "$ROOT/path/to/snapshot.json"`, then invoke the ordinary station action. GitHub `pulls` is keyed by number. Keep inputs inside the owned root. [Lab notes](lab-notes.md) and [recovery notes](recovery-lab-notes.md) record exact fixtures, actions, report commands and source fingerprints.

## Isolation and ownership

- Configuration, state, sockets, Git origins/clones and launch namespaces belong to the private root; no installed configuration, devbox, ai-sharing mirror or live credentials are copied.
- Six actual station factories and one generated node pass exact private-machine preflight **before daemon startup**. Real policy, engine, persistence, SDK, grants, controllers and renderer run; only outside services and model programs are fictional adapters.
- PR/Backlog/Day/Workers normally use **daemon-owned conversation children**, not the terminal lease. The separate receipt-authenticated terminal owner supports only declared responsive fixtures under [the reviewed lease scope](controlled-fixture-lease-plan.md). No stock Zellij/Tmux or universal arbitrary-process cleanup is claimed.
- Session authentication stays in memory, never recorded in evidence. Stop uses exact owned handles/authenticated control; saved PIDs are observational, not signal authority.
- Readiness combines watch with bounded checks; health fetch/body is cancelled and joined. The deadline bounds cancellation, not unconditional settlement against IO that ignores abort. Private retained logs are uncapped on disk; startup diagnostics read at most a descriptor-validated 4,096-byte tail.

## Actual executed evidence

| Flow | Actual result | Private root / record |
| --- | --- | --- |
| PR base movement | Native current base tip exposed conflict; real clone/worker captured Fix | `launch-06`, `agent-proof-08` |
| PR new/mid-run/duplicate/restart | Mid-assignment thread stayed owed; delayed report could not credit newer work; granted worker explanation succeeded | `final-pr-10` |
| Large GitHub windows | Complete nested identities across two pull pages; review retained summary and both findings | `large-source-green-20` |
| Backlog durable/re-spec/delegation | Two spec generations and real Workers-owned Start; later actual unclear resumed the original spec session | `station-scenarios-09`, `recovery-source-final-32` |
| Day Night/assistant | Night starts once/restarts; authenticated assistant proposal and physical retrospective replay succeeded | `night-recovery-11`, `final-day-16` |
| Day Report Book | Two real reports finish once; duplicate press/restart produces no duplicate draft/mail | `report-settlement-18`, `lease-reportbook-final-02` |
| Workers/Pantry/Retrospective | Real monitor/tidy, one-slot queue/release/private clone configuration and restart; same-request physical run reuse | `station-scenarios-09`, `night-recovery-11`, `final-day-16` |
| PR/Backlog Verify | Real native effect persisted then reply lost; absent proof refuses; released matching native proof credits once without duplicate post | `recovery-source-final-32`, `recovery-console-final-33` |
| Actual uncertain phone controls | Both 390px notices/buttons, negative then positive Verify, width equals scroll width, zero console/page errors | `recovery-phone-final-34`, corrected metadata `recovery-checks-final-35` |
| Post-rebase integration | Six real factories, eight-file byte-matched Build/Check nodes, authenticated PR/Backlog reports, Build→Check→Workers; no duplicate stay/edge/receipt after daemon restart | `post-rebase-final-37/evidence/` |
| Post-rebase custody/stop | Six live sessions explicitly `runKind=conversation`, zero terminal registrations; authenticated stop daemon 0, null owner/drain errors, socket/lock/proxy/port gone | `post-rebase-final-37/stopped.json` and `post-rebase-conversation-custody.json` |
| Retired offline Prolog | Actual pinned SWI, safe fixed queries, bounded data/output and exact child kill/join | Historical run: 8 actual-runtime behavior tests; explainer and setup notes removed in S1 |

[PR phone](evidence/pr-verify-phone.png) and [Backlog phone](evidence/backlog-verify-phone.png) are actual private-daemon screenshots. Older desktop recovery screenshots show the then-broken fictional check-read header; the corrected phone source uses native check projection. The old clipped phone explanation image remains explicitly failed evidence, not a responsive pass.

## Final-source checks

Runtime: Bun 1.4.2; nested commands use `PATH="/opt/homebrew/bin:$PATH"`; test output uses `env -u CLAUDECODE`.

| Command / log | Result |
| --- | --- |
| `bun run test` / `.cache/rules-engine/final-clean-all-tests-13.log` | 11,926 pass; 0 fail; 142 skip; 18 todo; 796 files; 286 s |
| `bun run test:gate` / `final-clean-gates-13.log` | 176 pass; 0 fail; 11 skip; 12 files |
| `bun run check-types` | core/UI/examples passed |
| `bun run check-deps` | 1,141 source modules checked; daemon runtime ownership passed |
| `bun run build` and `bun run build:mobile` | passed; ordinary large-chunk warnings retained |
| Pure engine + actual SWI focused rerun | 23 pass; 197 assertions; no failure |
| Independent accounting re-review | 316 PR/runtime/UI + 107 Backlog/action/UI pass, plus owned-interface probes |
| Independent collector / paired-authoring review | 38 collector/actual-station + 39 authoring tests pass; no remaining confirmed scoped finding |

The 11 gate skips include Linux-only cases on macOS, disabled soak and unavailable loopback SSH on port 22. Ordinary skips include gated/native/Linux/install cases and four live Linear cases; the 18 board layout todos remain visible. None are counted as passing native, remote SSH or physical-device proof. No test was skipped or given a longer deadline to hide a failure.

## Historical failures and dispositions

Red logs remain: run 05 had seven startup/release failures; run 06 had five missing-copy failures; run 07 had four synchronization/vocabulary failures. All repaired before green run 08. Sleep-interrupted run 03 is not a passing run. Failed startup root `post-rebase-final-36` was authenticated-rolled back and retained; root37 proves the repaired path.

Passive and active OS-job cleanup failed actual execution and was removed. Its claims/plists/recovery records remain; [the old crash plan](controlled-terminal-crash-plan.md) is superseded, not a guarantee. An independently reviewed kernel-identity experiment proved only newly owned finite children; it did not authorize historical retirement. Brian's retention decision leaves three older owners untouched in RE-02. No uncertainty was erased to declare cleanup.

## Reviews and limits

[Initial Astra review](reviews/astra-plan.md), [corrected plan](reviews/astra-plan-followup.md), [accounting re-review](reviews/runtime-final-review-20261004.md), [source/authoring review](reviews/source-authoring-final-review-20261004.md), and [lease/readiness dispositions](reviews/lab-lease-final-20261004.md) retain their actual scopes and results. [Rebase mapping](reviews/integration-rebase-20261004.md) preserves original reviewed hashes and their patch-identical rebased equivalents.

The web proof does not cover native shell/chrome, sealed transport, interactive PTY attachment, remote SSH or a physical phone. Real cloud writes and database containers are absent. Finite enumeration and bounded sequence walking prove their stated bounded properties, not every possible unbounded asynchronous execution.
