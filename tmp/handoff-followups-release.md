# Follow-ups release handoff

## Resume here

Fix the **acceptance fixture’s editor-version overlap**, then finish source-matched checks, preserved native builds, authorized installs/emulator QA, and APK delivery. Do not restart the broad audits or merely rerun until a flaky result is green.

Workspace: `/Users/brianmeier/dev/tend/.claude/worktrees/followups-orchestration`.
Branch: `docs/day-reach-screen`.
Current HEAD: **`f8755bb01760050940f95c7d195377d64d61744b`**.
Tracked source/index were clean at handoff. This handoff file itself is newly untracked: `tmp/` is not ignored. Account for it explicitly when making the next local checkpoint; the preservation driver refuses any untracked source. Do not delete or change ignore/permission rules to bypass that guard.

Read `docs/rebuild-plan.md` before planning/implementation. It is the law. Use this worktree, never the original checkout.

## Actual authorization and boundaries

Brian’s standing request: continue until the requested work is done; they authorized merging/testing, full desktop/phone builds and installs, emulator QA, and latest APK delivery. Hosted CI is not a gate; authorized merges use `--admin`. They required rebase onto current main before the end-only Cursor no-comments procedure. Latest genuine messages were **“continue”**, then **`/handoff`**; implementation was paused to write this document.

These specific stops are still binding, not superseded by generic continuation:

- **MCP PR #511**: managed worktree entry was rejected. Do not retry entry/rebase/repair through another path, agent, tool, or copied implementation. Read-only PR-tools refresh found it still OPEN/conflicted at remote head `1c2f2257bba12494590df46efe3f17d42cf4e1c6`; that is not a fresh verified push lease. Its ordered post-rebase comment pass remains blocked. #510/#512 were merged; **#395 is excluded and untouched**.
- The daemon worker’s batch inspecting its failed `machine-wide-green.log` and trimming two provisioner fixtures was denied, expressly forbidding split commands/other tools/peers. Preserve its dirty source; do not inspect/repair those denied outcomes. Worktree: `.claude/worktrees/agent-a84ec945b856d127b`. Green source through `b374697f7` was integrated separately; dirty machine slice was NOT.
- Setup mirror copy/publication and dev-brian operations were denied. No alternate publication, user-state cleanup or real stations cutover. Real `~/.local/state/tend/asks.json` was contaminated by an earlier test; genuine prior contents/manual recovery are unknown. Do not clean it yourself.
- Never directly touch `~/.config/tend/`. Later install authorization covers the requested binary swap, not configuration, secrets, real cutover or unrelated state.
- No force push, reset-hard, rm-rf, dependency installation, permission/config changes, passwords/secrets, or denied-action laundering. Adrafinil is paused: no unpause/caffeinate/power workaround.
- PR tools first (`bash ~/.claude/hooks/pr-tools.sh …`); gh only after a stated tool limitation. Use local Conventional commits with `Co-Authored-By: Claude Code <noreply@anthropic.com>`. PR bodies end with the required Claude Code generation line. No publication is currently authorized past the binding stops.

## Current confirmed failure — next action

File: `tests/acceptance/files-actions.test.ts:110–149`.
Test: **“two real editors complete independent versions through one TypeScript owner.”**

At frozen source `f8755bb01`, ordinary/type/dependency/web checks and complete gate passed, but enabled acceptance was **77 pass / 1 fail**. The test’s `Promise.all` of versions 21/22 expected version 21 status400 and got200 (`:120–124`). **No production invalidation defect was observed.**

Independent investigation (report received, no source edits):

- Five exact acceptance repeats passed.
- Actual RPC + real language server observer reproduced **4 older-success responses among 200 parallel pairs**.
- For the same editor key, observed ordering was **v253 admitted → v253 fulfilled → v254 admitted → v254 fulfilled**. The older response was completed before supersession, legitimately200.
- Causally controlled actual-RPC probe: **v501 response held at required process IO → v502 admitted → release → v501400, v502200/version502**.
- Independent editor results, stale-v19 refusal, credential refusal, and unchanged saved text remained correct.

Useful exact artifact: **`.cache/editor-race-observer.ts`** (157 lines). Read it, especially generated process-boundary proxy and declaration wrapper (`:25–111`) and controlled sequence (`:137–150`). It runs the real server, not a fake completion backend.

Production boundary evidence:

- `examples/stations/files/tend.station.ts:29–32` dispatches the real owner’s `complete` directly.
- `examples/stations/files/backend.ts:88–119`: editor request identity/version is replaced **synchronously before the first await**, and checked again after completion (`:104–115`).
- `examples/file-authoring/typescript-completion.ts:44–59` defines required `CompletionIo` and its real adapter; `.processes.spawn` is `typeof Bun.spawn`. Real stdout/stdin and native exit custody must remain intact.

### Agreed narrow repair

**Fixture/factory only**, in `tests/acceptance/files-actions.test.ts`; production Files/backend/completion code should not change.

1. Inject a response barrier through the already-required **real process IO** (`CompletionIo.processes.spawn`) in the generated private fixture root. Run the actual language server and preserve byte streams, native methods, PID/exit/reaping/environment.
2. Start v21 and await custody of its response.
3. Start v22 and observe its actual admission through the existing declaration action boundary (the real handler must run; do not mock it).
4. Release v21 in a `finally`-safe flow; retain the original stale400/fresh200/version22 assertions and every surrounding auth/independence/TSX/save/reload/LSP-retirement assertion.
5. No sleeps, retries, larger bounds, new production test hooks, global/module patches, or relaxing the 400 to200.

Prefer a small fixture-owned barrier, not copying the observer’s entire trace/parser machinery blindly. Existing proxy probe is evidence/reference, not permission to assert internal calls or fake owned code. A real output barrier and public action readiness can establish overlap without changing the production seam. Ensure teardown/cancellation releases held reads.

`tdd-bug-fix` was just loaded for this invariant. Its red phase is already concrete: `.cache/refrozen-acceptance-20261004.log` and the 200-pair causal observer. Brian said continue after the proposed fixture-only direction. **No fixture repair has yet been implemented.**

## Completed source/checkpoints

Do not cherry-pick/reimplement them again. Details, decisions, red/green evidence and source hashes are already in the repository QA ledger:

- `backlog/releases/issues/16-followups-integration-qa.md` — chronological authoritative evidence; older failures/pending statements are dated history, superseded by later receipts.
- `backlog/code-quality/issues/01-remove-optionality-and-defaults.md` and `02-inject-io-interfaces.md` — remain OPEN/incomplete, with final owner inventory and excluded-gate gaps.
- `.cache/session-goals-20261003.md` — G1–G6 checklist; update rather than inventing a new program.

Implemented/integrated: effective launch preview and accepted account/admission; retained New worker words/drafts; archive subtree; Day rail/settings/reach; Files declaration-owned state; private immutable spare warm + refs-only catch-up; retirement compensation/narrow bad-cache fallback; full IDs; canonical required Clock/TestClock; prepared Pi discovery leases and frozen discovery environment; required station/channel/file/phone/grant/hosted IDs and clocks; explicit monitor/database/namespace/authority choices; frame posting and null-window refusal; relative fixture dates; React-owned Desk focus; drag clock-handoff fences; completion IO/native platform facts.

Independent review approved the corrected drag pair, spare correction, and completion checkpoint. Broader audit closure is NOT implied.

### Last necessary readiness fix is complete

Frozen source `8d56a18dc` had one ordinary timeout in the child SIGKILL escalation test. It reproduced on repeat9 before assertions. Observer found TERM file already `received`, child alive, clock0, pending `[2000]`, and **no fs.watch wake for30s**.

- `8383dffab`: lifecycle fixture emits TERM acknowledgement on existing NDJSON after marker write; test uses ping/pong initialization and replaying frames, then direct marker reads.
- `bbdabc01a`: one `readyFrames` factory for TERM + group-retirement callers, removes dead `waitFile`/watch/dirname.
- `f8755bb01`: QA record only.

Production `child.ts`, process-group retirement, kernel/manual-timers,2,000ms escalation and all original assertions/bounds unchanged. Before/after adjacent suites: **66 pass,264 assertions**; full types/deps pass. Independent exact TERM **40/40**, then paired TERM+group **30 each /60 passes /330 assertions**, no dangling processes. Incremental Comment Sicko pass found **zero lexical comments/suppressions**, previous13 contract comments unchanged. Do not reopen this diagnosis.

## Fresh main and no-comments status

`git fetch origin main` was permitted and completed. Main tip: **`093d33f43`**; two new main continuation commits were preserved through a **conflict-free 100-commit rebase**. No push/merge/update of MCP occurred.

Cursor role source: `.cache/no-comments-final-rebase-agent.md`.
Supplied rebased scope: `.cache/no-comments-final-rebase-scope.diff` (`093d33f43..4a937616e`). Native Comment Sicko agent type unavailable; a general-purpose adapter loaded the exact instructions, disclosed to Brian.

Broad final pass: **0 deletions/restorations/reruns/edits**, **13 public-API-contract comments in6 files retained with symbol/test evidence**, no suppressions/MUST KILL/architect/encoding work. Only actual added/changed lexical comments inspected; main’s cleaned comments, docs, prompts and runtime/generated-source strings excluded. Incremental two-file readiness fix pass: **0 new comments/suppressions**, no action. Future fixture fix must get the same final incremental scope check after any rebase, not blanket rescanning main. #511’s ordered pass cannot be called done.

## Matched verification at current SHA

**Current `f8755bb01760050940f95c7d195377d64d61744b`:**

- Types and dependency/runtime pass (1,103 source modules,188 daemon modules; pending runtime/allowance inventory is not closed).
- Full ordinary: **11,715 pass,0 failures/errors,141 guarded skips,18 drawing todos**,11,874 cases,768 files,246.2s. `.cache/refrozen-ordinary-20261004.log`.
- Desktop/mobile web builds pass (only nonfatal >500kB chunk warnings). `.cache/refrozen-web-{desktop,mobile}-20261004.log`.
- Complete gate: **174 pass,0 failures/errors,11 guarded skips**,185 cases,12 files,297.8s. `.cache/refrozen-gates-20261004.log`.
- Enabled acceptance: **77 pass,1 fail**,78 cases,20 files,122.31s — editor fixture failure above. `.cache/refrozen-acceptance-20261004.log`.

These are not final green release receipts. A source fix requires a new commit/freeze and matched checks; never relabel this failure passed.

Skip/todo classification is already exact in REL-16. Preserve all18 drawing backlog todos; Linux/tool/loopback-SSH/soak/external-Linear/live-model guards are not completed work.

## Native state — prepared only, NO builds/install/device QA

Installed bundle inspected read-only at `/Applications/Tend.app`: identifier `dev.michiadas.tend`, version **alpha.66**. Candidate config is **alpha.67**, mobile counter **1109**, desktop signing `-`. Existing adb37.0.1 and AVDs `tend-phone`/`tend-tablet` verified by version/list only; no device launched.

Preservation driver +14 guard tests:

- `.cache/release-preflight/preservation-driver.ts`
- `.cache/release-preflight/preservation-driver.test.ts`

Two immutable prepared runs, both **NOT BUILT**, keep both:

1. `.../.cache/release-preflight/alpha67-final-8d56a18dc` — failed ordinary source8d; archive `579716ec8946d7c1264b6de96fa14a371f48e6874f18beb99b7887f933c9513d`.
2. `.../.cache/release-preflight/alpha67-final-f8755bb01` — current acceptance-failed source; archive `f2fac31248870e78a66cf1bf533890250fa66222a908bd9f2d119a7ef7e56711`.

Each holds5,970 frozen source files, separate Cargo/Gradle/Android/app state/cache/temp roots, and one barcode-scanner `.tauri` API generation preserved by checked rename. Their `prepared.json` proves SHA/source inventory. Do not copy changed files into them or rewrite receipts. Future corrected source uses **another fresh direct-child run**.

Driver preparation/build calls require full SHA + `--frozen`, source-clean/owned directories, unchanged HOME and actual XDG_CONFIG_HOME, no Java user.home redirect. It preserves generated API/project state, requires ad-hoc desktop signing, proves/pins a **fresh scratch** Android debug keystore before signing, never reads/copies user keystores, and does **no install/QA** automatically. Read before executing. No native artifact/APK currently exists from this session; do not claim one.

After all final green checks: full preserved desktop and Android builds, signature/version/source-provenance checks, authorized backed-up desktop swap, owned disposable emulator only. Actual QA: effective defaults/account/draft refusal/reopen; archive subtree/refusal restoration; Day/calendar/reach; phone enrollment/board/durable requests/composer/IME/restart/orientation/light-dark. Deliver the APK and truthful report. Real stations cutover/Pantry/devbox/setup remain separate or blocked.

## Broad audits remain incomplete

CQ records contain the precise measured snapshot (not approved debt):180 defaults/95 files;13 all-optional candidates/8 files; date/wait/patch inventory. Owner’s preserved worktree `.claude/worktrees/agent-aa21cf22caa2b5933/.cache/g2/` holds exact JSONs and logs. Untracked `tooling/check-clock.ts` +test there are **NOT INTEGRATED**: six scanner tests pass but seven proven alias/property/patch/sleep misses, startsAt false positive, no approved manifest/wiring. Do not auto-baseline/allow or include them in native source.

Original daemon52-site table:38 verified migrated,14 remain; nine have denied/unproved dirty implementations and five untouched. See REL-16. No denied peer execution.

## Tools/skills/next-session notes

- `/opt/homebrew/bin/bun` **1.4.2**; prepend `/opt/homebrew/bin` to PATH for `bun run …` child commands. `~/.bun/bin/bun` is1.3.2 and rejected by shard guard.
- `CLAUDECODE=` gives visible Bun pass lines; never `--pass-with-no-tests`.
- Complete gate needs the existing executable:
  `/Users/brianmeier/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`.
- Suggested ongoing skills: test-writing, inject-io-interfaces, tdd-bug-fix; controlled-refactor only if the narrow fixture fix exposes real sibling duplication. Module-design/deep-restructure principles apply; their real installed skill files were read when the resolver lacked them. Browser work: agent-browser / agent-browser-smoke-test; native browser fallback only within permissions.
- Do not execute Theo prototype/workflow tools for Tend. No automatic user-home/config/permission edits. Max3 agents.
- Prior agents/reviewers completed; **none appeared in current ListAgents** at handoff. Do not invent pending results or rely on old agent IDs. Relevant evidence is in artifacts/reports above; spawn focused replacements only as needed.
- Main transcript context: `/Users/brianmeier/.claude/projects/-Users-brianmeier-dev-tend/9478d210-8901-437c-a127-09c61be556ad.jsonl` for historical approvals/tool boundaries if exact details are needed, not for bulk rereading.
