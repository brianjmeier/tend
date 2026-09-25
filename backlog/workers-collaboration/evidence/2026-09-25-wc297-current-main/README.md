# #297 current-main review, WC-05/07/08 closing gaps

The five commits of open #297 (`claude/close-gaps-workers-linear@755d82c9b`) were cherry-picked without conflicts onto exact `main@204a529c898bcf2dff55fcd30fc79b7f0d472edf` after #388. The local, unpublished branch is `codex/wc297-after-388`. `git range-diff` shows the first three patches equivalent; the last two differ only in context around main's intervening PR desk and visual fixture changes. One follow-up fixes the new WC-08 test fixture for current `ActionProps` by supplying its required empty `requests` and `asked` fields. No product behavior was changed in that follow-up.

## Review

- WC-05's Ready row is an authored PRs projection of a landed self-review at the current head. A higher-priority Auto merge press still wins. The desk lets the kept review card show its verdict and body once. The ticket retains Brian's superseded-Post note and its live acceptance checkpoint.
- WC-07 adds a relay test: a completed receipt carries a small change entry whole; an oversized entry is dropped so the bounded settlement can still complete. Publication behavior is unchanged by #297. The literal live Workers landing and the real-ledger question remain human checkpoints in the ticket.
- WC-08 passes the daemon's optional `latestChange` through the authored `contextSource` action with its source digest. The guidance explains absence and hosting-sync lag; the digest remains the replacement authority. The external ai-sharing commit procedure remains WC-15's human decision.

The rebuild contract keeps workflow-specific PR and Worker state in authored context code, with core carrying generic source, mail and history facts. This diff follows that boundary. #296 shares only `tooling/visual/src/visual.tsx` and had no cherry-pick conflict. #299 shares no changed path; its WC-13 source-layout fix is a prerequisite for rerunning the *literal* hosted Workers case in WC-07, not for this closing-gap code to compile.

## Current-head local proof

- Focused PRs and Workers tests: **127 pass / 0 fail** across three files; publication relay: **14 pass / 0 fail** (`/private/tmp/tend-wc297-{examples,relay}-focused.log`).
- Full affected examples shard: **2,026 pass / 5 skip / 0 fail** across 143 files; machines shard: **777 pass / 91 platform skips / 0 fail** across 48 files (`/private/tmp/tend-wc297-examples-machines.log`).
- `bun run check-types`, `bun run check-deps`, desktop/mobile/sidecar builds, and `git diff --check` passed (`/private/tmp/tend-wc297-{types-fixed,deps,desktop-build,mobile-build,sidecar-build}.log`). The initial type pass found the new test fixture missing `requests` and `asked`; the follow-up fixed that and the final type pass is green.
- `bun run test:gate`: **62 pass / 8 host or disabled-soak skips / 0 fail** (`/private/tmp/tend-wc297-gate.log`). The later sidecar build copied ignored test sources under `native/tend-shell/binaries/tend-context-sources/`; those generated copies were moved into `.cache` during shard discovery and restored after the examples/machines run. No tracked source was changed for that workaround.

The three PNGs here were recaptured from the production visual harness at 1440×900, with PRs' view bundled from this checkout's example source. The [light page](./wc05-ready-page-1440.png) and [dark page](./wc05-ready-dark-page-1440.png) show #5212 under Landed with `Ready · Approved · clean and small`. The [desk](./wc05-ready-desk-1440.png) shows Ready in its header and one kept Self-review card with the body and Send to worker. Each route returned HTTP 200, contained the expected text, and had no page error (`/private/tmp/tend-wc297-visual.log`). I inspected all three captures.

Open checkpoints stay open: Brian's WC-05 AC5 acceptance of the live replacement evidence; WC-07's literal hosted Workers case and real-ledger choice; WC-08's external WC-15 procedure decision and the running ai-sharing context snapshot. The full five-shard suite was not run; the changed feature shards, static/build checks and real gate are above.
