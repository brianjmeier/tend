# REL-16 — Prove the follow-up fixes together without touching the daily driver

ID: REL-16
Status: ready-for-agent
Type: record
Priority: soon
Created: 2026-10-02
Project: releases
Spec: [Tend rebuild plan](../../../docs/rebuild-plan.md)

## Why

The New worker, archive, Day, model catalog and station recovery fixes landed in parallel. Their passing slices are not proof that the integrated desktop and phone work. The IO and optionality passes also exposed behavior regressions and a test-state leak. Record each finding, decision, fix and verification here; do not mark the release proved while required checks remain unrun.

## What

- Pin the commit used for every test/build and save the command, outcome and evidence path.
- Run the type, dependency/runtime, ordinary test, controller-build and acceptance gates. Account separately for failing tests, declared todo targets and unavailable manual lanes.
- Build desktop/mobile outputs inside the worktree. Run isolated preview/daemon worlds with explicit configuration, state and socket paths; never overwrite the installed app or touch `~/.config/tend/`, daily-driver app state or real station state.
- Verify the interaction on desktop and phone, including refusal recovery, not only successful screenshots.
- Keep real Pantry lease, installed Mac/dev-brian reloads and the real directory cutover explicitly pending. No test result stands in for a live check.
- Keep the MCP server, Pi codemode and Codex start/prompt PRs (#510/#511/#512) unmerged until Brian authorizes them.

## Integration checks

| Surface | Observable outcome | Evidence |
| --- | --- | --- |
| New worker | Composer opens at the press with the actual effective program/model/effort; a policy different from the latest session does not display a guess | pending |
| Worker provisioning | Claim does not wait on a fetch; background catch-up never changes committed or uncommitted Worker work | slice tests passed; integrated check pending |
| Worker archive | Parent and descendants leave every surface together; refusal restores their tree and shows the reason | slice tests passed; integrated check pending |
| Agents settings | Program selection sticks, models load at rest, names replace raw ids; an inherited model is not falsely described by the catalog's first row | pending |
| Day page | Rail includes proposed blocks, decisions are labeled once, calendar setup is findable, and there is one Talk to Day entry | prior screenshots; integrated check pending |
| Assistant reach | One consistent group count, honest mixed state, remote listing and actual grant admission | two-daemon slice passed; integrated check pending |
| Remote grants | Reading daemon admits and journals; hosting daemon enforces its access/confirmation; ungranted and invalid forwarded calls refuse | isolated acceptance slice passed |
| Station recovery | Failed running build with ready successor reloads once; failure remains visible without retry loop; stale load records do not block boot | slice tests passed |
| Pantry | One controlled lease preserves existing environment lines and releases on archive | controlled test passed; real dev-brian lease pending |
| Board ids | Distinct minted identities with the same six-character prefix create distinct boards/shapes | regression fix pending |
| Isolated phone views | Authored ages/deadlines advance with the shell clock without relaxing frame isolation | regression fix pending |
| Files | Editor versions and reveal cues survive distinct action handles and loops; state is isolated by declaration/activation; owned LSPs retire | ownership regression tests in progress |

## Findings and decisions

### Shortened identifiers lose entropy

Independent review found that `idWithPrefix` truncates a UUID-derived id to six hexadecimal characters, reducing it to 24 bits. UUIDs beginning `12345678…` and `123456ab…` both yield `s-123456`; the board owner refuses the second shape. Fix at the shared id owner by retaining minted identity, with a behavioral two-shape regression. Assigned to the packages optionality pass; not yet verified fixed.

### The isolated phone view clock freezes

Independent review found that the isolated view captures `now` during bridge paint, but the bridge does not publish minute advances. An authored rerender can continue displaying the old age. Carry the shell's required minute stamp through the existing isolated bridge and test advancement; do not bypass sandboxing or add a second unsynchronized clock. Assigned to the packages pass; not yet verified fixed.

### Files state was tied to a transient caller handle

The Files acceptance pass found that a WeakMap keyed by the Tend handle loses its backend between action calls because each action receives a fresh handle. Consequences include duplicate language servers, lost editor versions and reveal cues disappearing at the next loop. The fix gives the state a declaration/activation owner while preserving each action's current caller. See [Files keeps editor versions and reveal cues for its activation](../../desk/issues/30-files-activation-owns-state.md). Isolation and full acceptance verification remain in progress; an automated cross-context warning is being independently checked rather than blindly restoring the broken cache.

### A test wrote to real station state

During the examples IO pass, a remaining default asks path wrote three test asks into `~/.local/state/tend/asks.json`; its backup also contained test records. Prior genuine contents are unknown: a test-only backup does not prove the file was previously empty. The agent's cleanup was denied and was not routed through another agent. Brian received manual cleanup steps; completion is not assumed. Required state roots now prevent tests from silently selecting the real machine. Record the controlled regression and any remaining manual recovery under Comments.

### Background clone work outlives mutation custody

Independent behavior review found two custody races in the spare-claim change. An in-flight warm can retain its cwd after the spare is renamed and continue rewriting a checkout already handed to the Worker. Separately, an untouched check followed by `merge --ff-only` does not fence a Worker branch/edit between check and merge. Brian approved skipping the claim fetch and fetching in the background; they did not require an unsynchronized background worktree merge. The correction warms private generations, publishes only immutable ready checkouts, and fetches refs without changing a Worker-owned worktree. Failed catch-up must remain observable without making claim wait. Assigned to the resumed spare owner; regression fixes pending.

### A failed draft handoff discards the person's words

Independent review reproduced a rejected `replyToWorker` while `land` clears the pending draft, swallows the rejection and navigates to the real session. Retain draft words and handoff state until acknowledgement; preserve the composer with a reason/retry on failure. The New worker owner is adding the red/green test and fix.

### The launch face must come from policy, not history or catalog order

Independent probes showed the instant composer claiming Claude Code / Opus / medium while the spawn policy resolves Codex / a policy model / high. An empty session history leaves values blank. The Agents editor also shows an Opus-first catalog row while its resolved inherited choice is Sonnet. Resolve the launch facts once at the program/policy owner and let both surfaces render them, keeping raw overrides separate; do not duplicate resolution in the renderer or infer native defaults from catalog order. The New worker owner and packages owner are coordinating that single seam.

## Verification so far

- Resumed SSH deadline slice: 299 touched tests passed; type/dependency/runtime gates passed (`02cac1201`).
- Packages baseline reported 3,721 passing tests, zero failures and 18 declared todos. All 18 are unmet drawing-scorecard backlog targets: one arrow-label case, one incremental-rank case, eleven orthogonal-routing cases and five phone Fit-legibility cases. They are not unexplained skips and are not completed work.
- Full acceptance baseline: 71 passed, five failed. The two Files reveal fixtures now explicitly grant the agent; both targeted tests pass. Files/editor/completion and spawn-response failures are being repaired separately; the full acceptance suite has not yet been reported green.
- No install, reload, real cutover or live-state cleanup was performed by the resumed orchestration.

## Comments

2026-10-02 — Files and acceptance verification at `75537a7b1a` plus the
acceptance edits subsequently committed as `5d1f36c26` and `cc3fa4750`:

- `TEND_ACCEPTANCE=1 CLAUDECODE= /opt/homebrew/bin/bun test tests/acceptance`:
  **77 pass, zero fail, zero skips**, 816 assertions, 20 files, 89.86 seconds.
- `/opt/homebrew/bin/bun run check-types`, `check-deps`, and `check-runtime`
  all pass; dependency boundaries cover 1,097 source modules, runtime ownership
  covers 188 daemon modules.
- Red/green RPC proof: redraw lost the cue and obsolete editor version 19
  returned 200 after version 20 before the Files owner fix; both now pass.
  Two same-daemon declarations retain distinct roots and cues, reject the
  other declaration's sessions, and redraw only their own cues. Reload resets
  editor versions; every recorded old/new language-server group is gone after
  retirement drains. The grant fixtures still refuse an ungranted agent and
  admit only the explicitly minted reveal grant; no product permission change.
- The Editing fixture now owns completion by declaration and saves the version
  returned by completion, with explicit stale-version refusal. Crash recovery
  uses the existing signal adapter: Darwin's transient `EPERM` is still
  presence; only `ESRCH` proves exit. The shape fixture consumes the current
  `prompt` prefill and preserves the link through spawn and restart.
- Local logs: `.cache/files-actions-verification/{baseline,ownership-red,
  ownership-green,acceptance-green,check-types,check-deps,check-runtime}.log`
  in the followups-orchestration worktree.

The coordinator independently built desktop and mobile web outputs at
**`75537a7b1a`**, both passing with nonfatal large-chunk warnings. Evidence:
`/Users/brianmeier/.claude/projects/-Users-brianmeier-dev-tend--claude-worktrees-followups-orchestration/9478d210-8901-437c-a127-09c61be556ad/tool-results/baxectkva.txt`.
Those builds launched no runtime and added no tracked build outputs. The
stream-timer agent's builds at `de1e6645e` are a separate checkpoint, not the
same result.

These are isolated Darwin arm64 worlds using existing Node and TypeScript
language-server executables. No dependencies were skipped or installed beyond
`bun install --frozen-lockfile`. Unix-socket sidecars do not prove SSH, native
phone interaction, or the installed app. No daily-driver configuration/state,
installation, real cutover or external systems were changed. Independent
review of the cross-context hypothesis remains separate from these passing
tests.

2026-10-02 — Repeated the complete requested gates after rebasing onto
`565d03cdb`, at combined clean source head **`bdafc373f3bcecdf5eaeefa0cb6a09fea98bb14b`**.
Frozen-lockfile install changed nothing. Types, dependencies (1,099 source
modules), and explicit runtime ownership (188 daemon modules) pass. Full
acceptance again reports **77 pass, zero fail, zero skips**, 816 assertions,
20 files, 94.97 seconds; log `.cache/files-actions-verification/acceptance-rebased.log`.
The originally failing standalone remote command also passes (one test,
22 assertions), and the Files backend suite passes (five tests, 33 assertions).
The QA and Files commits were preserved through the rebase; no force push,
PR merge or live installation is part of this proof.

2026-10-02 — Independent Files security verification found **no confirmed
cross-station or cross-activation disclosure**. The backend/editor/reveal maps
are local to each `filesStation` declaration closure; activation bundle import
evaluates a fresh closure. Each invocation still supplies current caller,
session and configured-root authority, and only activation `manage` is retained
for completion lifecycle. The independent two-declaration probe found no
reveal leakage and refused a cross-session read. The reviewer checked source
at `96f43b19d`, unchanged in rebased product commit `d451d97be`. Restoring the
per-handle WeakMap would restore the demonstrated state-loss bug, not improve
isolation. This resolves the earlier automated cross-context hypothesis.

2026-10-02 — Fixture-view QA tool repair at source checkpoint **`05ccac532`**:

- Red command:
  `PATH=/opt/homebrew/bin:$PATH /opt/homebrew/bin/bun run tooling/visual/fixture-views.ts /Users/brianmeier/dev/tend/.claude/worktrees/followups-orchestration/examples/stations/brian/stations`.
  The fixed five-name inventory requested nonexistent `planner` and
  `toolwrights`, so valid views built but the command exited 1.
- The builder now discovers authored views from actual child directories of
  the explicitly supplied root. It retains linked source directories and the
  four explicit Brian harness aliases; no station controller is evaluated and
  no workflow data is inferred. The existing optional CLI setup-root default
  is unchanged; QA always names this worktree's source root.
- The same command now exits **0**, emitting exactly:
  `backlog`, `day`, `pantry`, `prs`, `retrospective`, `shells`, `tunnels`,
  `workers`, `brian-workers`, `brian-backlog`, `brian-day`,
  `brian-retrospective`.
- Builder tests: **8 pass, zero fail**, 29 assertions. They use the CLI's real
  public builder with required filesystem/compiler/output ports. The real
  filesystem/compiler case builds linked view sources without evaluating a
  throwing controller and reports a present malformed alias as failed, never
  skipped. Other coverage proves dynamic inventory, stable aliases, optional
  alias absence, and missing/blank/no-view input refusal.
- CLI failure checks independently exit **1** with `Cannot read stations
  directory ...` for a missing root, `No authored station views found ...`
  for an empty root, and `Supply a nonempty stations directory.` for an
  explicit blank argument. Available examples never mask an invalid input root.
- Harness contract checks: 61 tests passed across builder, entry URL,
  browser-safe bundle and fixture-state suites. Type and dependency/runtime
  gates pass. Disposable compiled assets remain ignored.

No browser, app, installation or listening preview server was launched. Entry
URL tests use closed middleware-only Vite transformations, not a live preview.
No live configuration/state, controller implementation or other builder slice
was changed. Browser QA follows separately.

2026-10-03 — **Local-only** mobile browser-graph correction at code checkpoint
**`20033bd5a`**, based on `d4542625c`; publishing remains paused.

- Fresh browser red at
  `http://127.0.0.1:5327/visual.html?state=day-today&layout=d1day` showed a Vite
  import-analysis overlay: unresolved `tend/kit` in Day's presentation. The
  added mobile full-graph test independently failed on that same public import
  in Workers' view; log `.cache/files-actions-verification/mobile-graph-red.log`.
  Normal mobile builds exclude `visual.html`, and the earlier entry-only
  transforms did not exercise this dependency graph.
- Mobile Vite now binds `tend/kit` at its composition root to the same physical
  `packages/kit/src/index.ts` used by desktop, preserving the existing `@ui`
  alias and shared React/kit contexts. No component imports were redirected to
  implementation paths, and no parallel alias registry was added.
- The regression starts from each actual desktop/mobile `visual.html`, follows
  its HTML-proxy and full own-module import graph (including app-relative
  modules), refuses missing entries/modules, and still rejects Node browser
  stubs. Both full-graph cases and both entry-identity cases pass:
  `CLAUDECODE= /opt/homebrew/bin/bun test tooling/visual/src/harness-browser-safe.test.ts tooling/visual/src/harness-entry.test.ts`
  — **4 pass, zero fail**, six assertions, 3.49 seconds on the final repeat.
  `check-types` and `check-deps`/runtime also pass (1,100 source, 188 daemon modules).
- Browser green in separate session `tend-mobile-graph`: the requested Day page
  renders; nearby
  `http://127.0.0.1:5327/visual.html?state=desk-workers&layout=x1workers` renders
  the Workers desk and expands its `read t1` tool body. Neither page reports
  browser errors or a Vite overlay; console contains only React DevTools info.
  Screenshots in this worktree:
  `.cache/mobile-visual-graph/day-green.png` and
  `.cache/mobile-visual-graph/workers-tool-green.png`.

The coordinator owns the existing loopback preview `b9f67imrr` and browser
`tend-followups-qa`; neither was stopped or operated by this slice. Its socket
points to a nonexistent worktree-local path. No live daemon/configuration/state,
installation, permission edits, remote Git operations or publication occurred.
This proves graph loading and the targeted sibling render, not full Day product
QA or native mobile interaction.
