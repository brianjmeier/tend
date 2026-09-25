# #313 local replay on current main

The sixteen reviewed #313 commits, including the fixture-10 repair, were cherry-picked without conflicts from `codex/board-layered-313-on-016@d564b6329` onto exact `main@3f3ad6ae5bf2eae497b0971ea80bff1d78c4c16e`. `git range-diff` reports all sixteen patches equivalent. The local branch is `codex/board313-after-384`; it is unpublished. The repeatable `fixture10-review` visual scenario and this evidence are the only new commits after the replay.

## Current-code proof

- Focused scorecard, route, flowchart, revision, layered-layout and daemon board-patch suites: **298 pass / 27 future todos / 0 fail** across seven files (`/private/tmp/tend-board313-current-focused.log`).
- Affected full core shard: **2,935 pass / 24 skip / 27 future todos / 0 fail** across 199 files (`/private/tmp/tend-board313-current-core-ui.log`).
- Full UI shard: **2,435 pass / 2 fail** across 168 files. Both failures are `apps/mobile/test/build-mobile.test.js` paired artifact publication cases. The same file on a detached exact-main worktree failed the same two cases, with its other three cases passing (`/private/tmp/tend-board313-main-mobile-build-test.log`). #313 changes no mobile build code. This is not a green UI shard.
- `bun run check-types`, `bun run check-deps`, `bun run build`, `bun run build:mobile`, and `bun run build:sidecar` passed (`/private/tmp/tend-board313-current-{types,deps,desktop-build,mobile-build,sidecar-build}.log`). A frozen offline Bun install in this isolated worktree checked 171 installs across 276 cached packages and changed no lockfile (`/private/tmp/tend-board313-current-install.log`).
- `bun run test:gate`: **62 pass / 8 host or disabled-soak skips / 0 fail** across nine files (`/private/tmp/tend-board313-current-gate-clean-discovery.log`). The first attempt exited before tests because the sidecar build had copied ignored `*.test.ts` sources into `native/tend-shell/binaries/tend-context-sources/`, and the shard scanner classified them as unclaimed. For the gate run I moved only that ignored generated directory into `.cache/` and restored it afterward. The source tree and built binaries were not edited for this workaround. The scanner issue remains outside #313.

## Fixture 10 visual proof

The production visual harness (`vite build + preview`) applied the regenerated fixture as an agent board patch and fitted the drawing. Both **desk 1440×1000** and **iPad landscape 1366×1024** passed: all seven shapes were present and the long label painted on two lines. [Desk screenshot](./10-one-long-label.after.desk.png), [iPad screenshot](./10-one-long-label.after.ipad-land.png), [agent image](./10-one-long-label.agent-image.after.png). I inspected both screenshots for readable text and connected arrows. The production capture is `/private/tmp/tend-board313-current-fixture10-prod-visual.log`; the scenario source is `tooling/visual/board-scenarios/fixture10-review.ts`. This is Chromium iPad emulation, as the ticket's visual harness specifies, not a physical Safari/Pencil run.

## Remaining scope

The BD-24 baseline decision was made after this replay: the generator criterion
uses the immediate pre-#313 helper output, with the audit-frozen boards retained
as historical evidence. [The 14-fixture comparison](./baseline-choice.md)
records the ruling and the ten causal score regressions. #313's global routing
crossing cost remains a policy change for all automatic arrows; the daemon
user-arrow regression tests the intended detour, but does not establish that
every existing user drawing improves. The full five-shard suite was not run;
the affected core and UI shards and the real gate are recorded above.

## 2026-09-25 rebase on current main

The 20 local commits, including the accepted immediate pre-#313 baseline
test, were rebased onto `main@2d17d784`; `git range-diff` reports 20/20
patch-equivalent commits. The corrected scorecard records ten regressions
against that causal baseline and assigns each to BD-28, BD-29 or BD-38.

- Seven focused scorecard, routing, flowchart, layout and daemon board-patch
  files: **299 pass / 27 future todos / 0 fail**.
- Full TypeScript types and dependency/runtime boundaries: pass.
- Local integration gate with loopback socket access: **62 pass / 8 expected
  skips / 0 fail**. Its first sandboxed attempt could not bind port 0 for the
  relay tests; the socket-enabled run passed. Main's merged #396 scanner fix
  allowed the gate to discover tests after the sidecar build without moving
  generated files.

The production visual captures and desktop, mobile and sidecar builds above
were made against the same product code. The rebase changed only the merged
test scanner beneath this slice, and the final BD-24 commit changed the
regression test and evidence.
