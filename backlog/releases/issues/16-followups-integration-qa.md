# REL-16 — Prove the integrated follow-ups on desktop and phone

ID: REL-16
Status: ready-for-agent
Type: record
Priority: soon
Created: 2026-10-02
Project: releases
Spec: [Tend architecture](../../../docs/architecture.md)

## Why

The New worker, archive, Day, model catalog and station recovery fixes landed in parallel. Their passing slices are not proof that the integrated desktop and phone work. The IO and optionality passes also exposed behavior regressions and a test-state leak. Record each finding, decision, fix and verification here; do not mark the release proved while required checks remain unrun.

## What

- Pin the commit used for every test/build and save the command, outcome and evidence path.
- Run the type, dependency/runtime, ordinary test, controller-build and acceptance gates. Account separately for failing tests, declared todo targets and unavailable manual lanes.
- Build desktop/mobile outputs inside the worktree. Test in isolated preview/daemon worlds with explicit configuration, state and sockets. Brian authorized full desktop/phone builds and installation of the final verified candidate; preserve and verify bundles before the authorized swap. Direct edits to `~/.config/tend/`, live-state cleanup and the real stations cutover remain out of bounds.
- Verify the interaction on desktop and phone, including refusal recovery, not only successful screenshots.
- Keep real Pantry lease, installed Mac/dev-brian reloads and the real directory cutover explicitly pending. No test result stands in for a live check.
- Brian authorized merging the MCP, Pi codemode and Codex start/prompt PRs with `--admin`, ignoring hosted CI. #510/#512 are merged; #511 remains unmerged at the binding worktree-entry rejection recorded below. #395 stays untouched.

## Integration checks

| Surface | Observable outcome | Evidence |
| --- | --- | --- |
| New worker | Composer opens at the press with the actual effective program/model/effort; a policy different from the latest session does not display a guess | pending |
| Worker provisioning | Claim does not wait on a fetch; background catch-up never changes Worker HEAD, branch, index or files | custody/reaping/outcome regressions passed at `7db9c99e8`; integrated/live check pending |
| Worker archive | Parent and descendants leave every surface together; refusal restores their tree and shows the reason | slice tests passed; integrated check pending |
| Agents settings | Program selection sticks, models load at rest, names replace raw ids; an inherited model is not falsely described by the catalog's first row | local consumer test: 23 pass at `93052eb3e`; integrated desktop/phone check pending |
| Day page | Rail includes proposed blocks, decisions are labeled once, calendar setup is findable, and there is one Talk to Day entry | prior screenshots; integrated check pending |
| Assistant reach | One consistent group count, honest mixed state, remote listing and actual grant admission | two-daemon slice passed; integrated check pending |
| Remote grants | Reading daemon admits and journals; hosting daemon enforces its access/confirmation; ungranted and invalid forwarded calls refuse | isolated acceptance slice passed |
| Station recovery | Failed running build with ready successor reloads once; failure remains visible without retry loop; stale load records do not block boot | slice tests passed |
| Pantry | One controlled lease preserves existing environment lines and releases on archive | controlled test passed; real dev-brian lease pending |
| Board ids | Distinct minted identities with the same six-character prefix create distinct boards/shapes | fixed in `9b65c2a42`; public collision regression passed |
| Isolated phone views | Authored ages/deadlines advance with the shell clock without relaxing frame isolation | fixed in `34189c62a`; actual iframe/browser gates passed |
| Files | Editor versions and reveal cues survive distinct action handles and loops; state is isolated by declaration/activation; owned LSPs retire | verified in isolated RPC and full 77-test acceptance runs; installed/native use unproved |

## Findings and decisions

### Shortened identifiers lose entropy

Independent review found that `idWithPrefix` truncated a UUID-derived id to six hexadecimal characters, reducing it to 24 bits. UUIDs beginning `12345678…` and `123456ab…` both yielded `s-123456`; the board owner refused the second shape. Fixed in the packages pass by retaining the complete minted identity. A red/green public drawing test sends both shapes through `applyBoardPatch` and asserts both remain on the board (`9b65c2a42`). Board and group ids use that same formatter; the integrated app check remains pending.

### The isolated phone view clock freezes

Independent review found that the isolated view captured `now` during bridge paint, but the bridge did not publish minute advances. Fixed in `34189c62a`: the shell publishes a finite required stamp on the existing bounded channel every minute; the sandboxed frame uses it instead of reading its own wall clock. A real Chromium iframe advances a controlled parent clock and proves the authored `useNow` value changes, its draft survives, and parent DOM access still fails with `SecurityError`. The integrated phone app check remains pending.

### Files state was tied to a transient caller handle

The Files acceptance pass found that a WeakMap keyed by the Tend handle loses its backend between action calls because each action receives a fresh handle. Consequences include duplicate language servers, lost editor versions and reveal cues disappearing at the next loop. The fix gives the state a declaration/activation owner while preserving each action's current caller. See [Files keeps editor versions and reveal cues for its activation](../../desk/issues/30-files-activation-owns-state.md). Isolation and full acceptance verification remain in progress; an automated cross-context warning is being independently checked rather than blindly restoring the broken cache.

### A test wrote to real station state

During the examples IO pass, a remaining default asks path wrote three test asks into `~/.local/state/tend/asks.json`; its backup also contained test records. Prior genuine contents are unknown: a test-only backup does not prove the file was previously empty. The agent's cleanup was denied and was not routed through another agent. Brian received manual cleanup steps; completion is not assumed. Required state roots now prevent tests from silently selecting the real machine. Record the controlled regression and any remaining manual recovery under Comments.

### Background clone work outlives mutation custody

Independent behavior review found two custody races in the spare-claim change. An in-flight warm can retain its cwd after the spare is renamed and continue rewriting a checkout already handed to the Worker. Separately, an untouched check followed by `merge --ff-only` does not fence a Worker branch/edit between check and merge. Brian approved skipping the claim fetch and fetching in the background; they did not require an unsynchronized background worktree merge. The correction warms private generations, publishes only immutable ready checkouts, and fetches refs without changing a Worker-owned worktree. Failed catch-up must remain observable without making claim wait. Corrected in `7db9c99e8`; controlled custody/reaping/outcome regressions pass. The original race findings were source-traced, not executed old-code mutation probes; the new test evidence and remaining live scope are recorded below.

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

2026-10-03 — Coordinator's measured browser pass at shared local source
`6cae3f2d7` (includes mobile alias correction, not the pending layout/preview
candidates):

- Fixture-only server: `127.0.0.1:5327`, explicit nonexistent worktree-local
  `TEND_LIVE_SOCKET`; no installed daemon or real station state was contacted.
- Measured the current document with the browser geometry API before labeling
  evidence: desktop **1440 × 900**, phone viewport **390 × 844**. Earlier
  unmeasured `day-desktop.png` was only 1280 × 577 and is not the promised
  desktop acceptance evidence.
- The Day menu exposes one **Talk to Day**, no separate Plan with Day; Settings
  reaches the calendar list/account form and grouped assistant permissions.
  The partial group says **4 of 7 on** once and its actual `aria-checked` is
  **mixed** (the browser snapshot's boolean display is not the ARIA value).
- Correctly measured evidence:
  `.cache/followups-qa/day-desktop-1440.png`, `day-phone-390.png` and
  `day-settings-desktop-1440.png`. These are browser viewport checks, not a
  physical Android/native-shell run. Calendar and permission writes did not
  persist in this static fixture; no product persistence pass is claimed.
- **Fail found:** the third Later row was below the desktop fold; phone rail
  titles were squeezed by inline controls/status. A focused local correction
  `327a96a28` starts exactly at now, preserves whole-hour ticks/quarter-hour
  snapping and stacks phone actions under full titles. Its owner measured the
  third Later row ending at y=856, with full phone titles after scrolling,
  and ran 97 focused plus 2,960 example tests, zero failures. Evidence is in
  that Day worktree's `.cache/day-rail-gap/`. This correction is not yet
  integrated into the coordinator's candidate or published.

2026-10-03 — Coordinator independently inspected the saved custody owner and
ran its two real public suites at implementation/test source `983890512`:
`workspace-spares.test.ts` plus `managed-workspaces.test.ts`, **16 pass,
zero fail**, 41 assertions, 5.62 seconds. Test temporary paths stayed under
this worktree's `.cache/review-custody`. The source joins reaping before ready
publication, never merges/resets a claimed worktree, and reports background
outcomes through the required owner port. The separate custody checkpoint is
`fab278602`; its full examples result is 2,974 pass and four explicit manual
Linear skips. All corrective custody commits remain local; published
`0266d4b2f`/setup `4a7c9caa1` must not be deployed alone as the corrected build.

2026-10-03 — Default-choice integration is not proved by a projection alone.
The local owner preview `b8647c35d` renders policy/configured program facts
instead of session history, but actual Workers prestart was synthesizing its
profile program/model as an explicit spawn override. The local correction
`dfbf22cce` captures the hosting daemon's required tagged action choice, stores
it before provisioning and passes it to the actual spawn. The real
prestart → recipe → session regression now observes policy Codex/model/high
instead of declared Claude; explicit picker, station override and unsupported
global fallback are covered. This follows the accepted agent-policy ADR,
not a new precedence ruling. Native fact fidelity still needs correction:
[Codex App Server documentation](https://learn.chatgpt.com/docs/app-server)
says `model/list.isDefault` is the recommended default and
`defaultReasoningEffort` is suggested for clients, not effective native
configuration. Native launch facts must use effective adapter configuration
or remain unknown; catalog recommendations cannot stand in for them. Claude
native effort is honestly unknown when it is not reported.

2026-10-03 — Three independent safety stops remain binding:

1. The setup mirror's push plus dev-brian pull was denied as Data Exfiltration;
   local setup commit `fd904fba0` remains unpublished.
2. A further Tend verify/commit/push batch was denied as External System Writes;
   all our remote publication/pulls are paused. Local source/test checkpoints
   are retained separately; no peer or alternate tool is publishing them.
3. Applying the source-only required-IO mirror into ai-sharing was also denied
   as Data Exfiltration. Its verified eight-controller/source/type candidate
   remains in the examples worktree's `.cache/cq02-mirror/candidate`;
   it was not copied into the shared setup. All further writes to that shared
   checkout are paused. No permission/config changes or retry variants were
   used, and a generic request to continue does not erase these stops.

Adrafinil is paused; an attempted awake hold was unavailable and was not
replaced by a power-setting workaround. Recorded clamshell suspension of
588 seconds matched the red daemon test's 586-second stall. The unchanged
local daemon candidate reran while awake: **3,712 pass, 96 explicit
Linux-tool/platform skips, zero fail**; isolated base/current activation runs
also passed. Original failure and late ECONNRESET remain evidence rather than
being hidden by a widened timeout or a skip. The Linux contracts, live Pantry
lease, dev-brian deployment, real cutover and installed/native interaction
remain unrun. No complete CQ-02/CQ-01 or integrated release claim is made.

2026-10-03 — Daemon/CLI IO checkpoint **`5819c1290e5b63b25e76e6e324aff05102d04154`**
(local only; last actually published IO head is `5477f3fc9`):

- `CLAUDECODE= /opt/homebrew/bin/bun test apps/daemon apps/cli` initially
  reported **3,711 pass, 96 skip, one failure and one between-test error**.
  `phone-home-sidecar.test.ts`'s selected fake-devbox case was suspended during
  `host.activate`, then reported a **586,188.80 ms** duration against its
  unchanged 20-second watchdog and a late socket `ECONNRESET` during teardown.
- Read-only power evidence shows clamshell sleep from **00:21:50 to 00:31:38
  (-0300)**, **588 seconds**, matching that stall. Adrafinil reported paused;
  no power settings or holds were changed. This run is retained as red, not
  relabeled passed or dismissed as preexisting.
- The same real sidecar/relay readiness suite passed **15/15 isolated runs**
  (45 tests). A read-only local export of `5819c1290^` also passed its three
  sidecar tests, including the activation in 428.91 ms. Current source passed
  the isolated failing case in 433.86 ms. No mocked globals, timer patch,
  activation-code change, skip or timeout inflation was used.
- The complete **unchanged-source** rerun while the machine was active reports
  **3,712 pass, 96 skip, zero failures**, 24,622 assertions, 183 files,
  **301.70 seconds**. These are separate bounded red/green observations; no
  application activation or TestClock-starvation defect was reproduced.
- All 96 skips are real platform/tool contract guards, not todos or work
  completed here: transaction recovery 9, lock-command/flock 1,
  systemd-user-unit validation 1, provisioner adversarial Linux/flock 7,
  maintenance commands 2, transition/seal runner 12, offline-upgrade filesystem
  2, activation filesystem 17, persistent bootstrap 6, gate-seal 36, and
  state-authority 3. Their enabling conditions are Linux, `flock`, and, for
  the unit validator, `systemd-analyze`; these Linux lanes remain unrun here.
- Local evidence in the IO worktree:
  `.cache/cq02-daemon/{full-final,full-awake-rerun,phone-base,phone-repro,
  phone-repro-1…15,hold-slice}.log`. The direct IO inventory is also retained
  there; remaining owner seams are not declared complete. Types, dependency
  boundaries and explicit runtime ownership pass for the local timer slice.

No remote publication or pulls occurred after the External System Writes
permission denial. Pending code and this record remain local. No daily-driver
configuration, app state, installation or actual devbox was touched.

2026-10-03 — Shared-package and resolved-preview local QA checkpoint (published package head `f34c84798`, unpublished combined candidate `93052eb3e`):

- Required renderer IO providers exposed a missed `renderToStaticMarkup(Toast)` root in `toast-wrap.gate.ts`; it threw without `TimersContext.Provider`. The gate now supplies protocol `TestClock` explicitly. All **11** real Chromium toast measurements pass.
- The isolated-view Chromium gate builds the actual mobile isolated entry and `RegionView`: authenticated parent minute `137000 → 197000` crosses the existing channel; an unsent draft and the iframe-owned ID persist; the frame retains `sandbox="allow-scripts"`, and parent DOM access raises `SecurityError`. Paired with the toast gate: **12 pass, 0 fail**. No real phone/runtime was used.
- Agents settings: the editor consumes the daemon-projected `defaultPreview` and station `launchPreview` union while writes retain raw overrides. **23 settings tests pass**, including effort-only Sonnet inheritance, unknown native facts and an opaque alias. The preview owner corrected native observations by account/cwd, and the Worker owner corrected the actual prestart admission path separately in local commits; a display-only test does not prove live spawn. Integrate both before marking New worker done.
- `/opt/homebrew/bin/bun run check-types` and `check-deps` pass (1,101 modules; 188 daemon ownership modules). `CLAUDECODE= /opt/homebrew/bin/bun test packages`: **3,737 pass, 18 todo, 0 fail**; all todos are the drawing-scorecard BD-27 (1), BD-38 (1), BD-29 (11), BD-33 (5) cases, not skipped work. The prior full examples/mobile/phone and walking-skeleton run had 3,452 pass, 5 explicit skips, 0 fail: one Darwin-supported-platform negative test and four disabled external Linear smoke tests (three reads, one write). These counts are not a later combined acceptance run.
- `/opt/homebrew/bin/bun run build` and `build:mobile` both succeed at `93052eb3e` with nonfatal >500 kB chunk warnings. They write only ignored worktree build output and install nothing. Worker policy, station hosting and the Brian Workers view/station targeted suites pass **364 tests, 0 fail** (four files); a live New worker launch and desktop/phone interaction still need controlled integrated QA.
- External publication was denied after `f34c84798`; unpublished ID, phone, presence, session-clock, board-name and resolved-launch consumer changes remain local. No push, pull, force, daily-driver install/state change or test cleanup in live locations occurred after the denial.

2026-10-02 — Worker spare custody verification at **`7db9c99e8`**:

- Nine `workspace-spares.test.ts` behavioral regressions pass through the
  public `ManagedWorkspaces.prepare` interface. Private repositories and
  injected storage/process/lifecycle/outcome ports keep every operation out
  of user checkouts, daily-driver configuration and real station state.
  There are no sleeps, ambient test clocks or prohibited reset commands.
- The late-write fixture starts a harmless private subprocess, waits for its
  cwd-acquired signal, and holds its reaping after the command result has
  settled. Claim returns the previous standing generation immediately; the
  Worker's new branch and draft remain unchanged throughout and afterwards.
  The private generation does not become claimable until actual reaping.
- Ref-only catch-up preserves Worker HEAD, branch, index and files, including
  a branch switch while fetch is held and a pristine checkout. Failed fetch
  is an owner-visible outcome while claim succeeds. Failed private warm
  preserves the prior ready spare. Retirement joins reaping and prevents
  late publication; primary, reaping and cleanup failures remain visible
  in order. A queued warm replenishes the ready spare; concurrent claims
  deliver distinct checkouts.
- Executed red/green evidence: the pre-fix failure-outcome test failed because
  claim succeeded but no owner outcome arrived. Removing the reaping join
  made the initial cwd-held generation test fail on premature publication.
  Adding a background merge made the switched-branch test fail on Worker HEAD advance.
  Both deliberate mutations were restored. The independent review's original
  warm/merge races were source findings, not executed destructive probes.
- Frozen-lockfile install changed nothing. `check-types:examples`, `check-deps`
  and `check-runtime` pass (1,100 source modules and 188 daemon modules).
  Touched tests: **37 pass, zero fail**, 107 assertions, four files.
- `cd examples && CLAUDECODE= /opt/homebrew/bin/bun test stations/brian`:
  **2,973 pass, four declared manual Linear skips, zero fail**, 11,604
  assertions, 720 files, 43.32 seconds. Evidence:
  `.cache/spare-custody-qa/examples-rebased.log` in the spare owner worktree.
- New custody-safe claims against three isolated GitHub clones on the Mac
  took **27 / 27 / 26 ms**; the previously measured restart-case baseline
  was **2321 / 2329 / 2282 ms**. These are claim measurements, not New worker
  UI timings. The earlier dev-brian monorepo trace was about 9.5 s; post-fix
  dev-brian timing remains unmeasured.

This proves the custody slice, not integrated desktop/phone behavior. Setup
mirror preparation is local only: all Tend/ai-sharing publication and dev-brian
pulls are stopped after the coordinator's safety denials. The corrected source
is not published or claimed as running on dev-brian; no install or reload was
performed. Local mirror integration waits for the examples owner's compatible
required-IO baseline; the old setup profile/runner/shell APIs must not be
silently overwritten with an incompatible custody-only subset.

2026-10-03 — Final local custody checkpoint at **`983890512`**, atop
`7db9c99e8`, with diff base **`adc891b161fe3f6b2328f284c22ea6929fb80908`**:

- Ten custody regressions pass; all touched suites total **38 pass, zero
  fail**, 108 assertions. The strengthened two-prepare test failed under the
  deliberate no-reaping mutation because the released writer's sentinel
  appeared in the second delivered Worker checkout. With the join restored,
  both Worker's files remain untouched. Different repository/branch warms
  report `skipped`, not a false ready generation.
- One final local gate after the watchdog interruption completed normally:
  `check-types:examples` and `check-deps` (including runtime ownership) pass;
  `cd examples && CLAUDECODE= /opt/homebrew/bin/bun test stations/brian`
  reports **2974 pass, four declared manual Linear skips, zero fail**,
  11,604 assertions, 720 files, 38.63 seconds. Log:
  `.cache/spare-custody-qa/examples-final.log` in the spare owner worktree.
- Saved-head and process inspection found no owned test, benchmark or
  late-writer subprocess still running before this final gate. No test was
  duplicated or left running; no further runtime stall occurred.
- Both corrective commits remain local, not published. Last published
  custody implementation is the original `0266d4b2f` / setup `4a7c9caa1`.
  No remote operation, install, reload, live-state mutation or extra mirror
  wave was performed after the safety stop. The setup was left untouched:
  81 local mirror candidates exposed 53 conflicts against old profile,
  runner and shell APIs. The examples owner is establishing their compatible
  required-IO baseline before custody files can be applied across all copies.
  Integrated desktop/phone QA, local mirror validation, publication and
  dev-brian timing remain pending.

2026-10-03 — Local release integration after main's comment cleanup.
The 20 saved QA commits were rebased onto **`0c74dfc89`**, preserving main's
removed comments and the local clock, ID, custody, Day and browser-graph fixes.
The seven saved defaults/consumer commits and every requested bounded daemon
code slice are integrated. The saved daemon, package and custody evidence was
appended without replacing the current Files/browser/safety record. Main's
already-merged #510/#512 changes, Codex history/CLI recall fixes and shared
instruction/program adapters remain. #511 is still unmerged and its denied
managed-worktree/branch-history outcome was not inspected or pursued.

The coordinated local version commit **`d04a6b3e1`** sets desktop, Cargo,
Cargo.lock and `TEND_BUILD_ID` to **`0.0.1-alpha.67`**, and Android/iOS counters
to **1109**, keeping both mobile marketing versions at `0.0.1`. Canonical
`release.ts check v0.0.1-alpha.67` and `validateMobileVersions` pass. No tag,
publication, dependency install, native build or app install was performed.

#### Integration failures fixed, not skipped

- The first full ordinary run at `d04a6b3e1` had **11,640 pass, six failures,
  141 skips and 18 todos**. Both complete browser graphs reached `node:path`
  because the new SDK account export made Agent Settings' value import of the
  daemon SDK barrel browser-unsafe. `f4f1bad67` depends on the existing pure
  model/handoff owners instead. The unchanged full-graph regressions plus
  Settings tests now report **25 pass**; no builtin exclusion was weakened.
- The copied Station builder test imported its controlled clock by a
  repository-relative path. `89e086997` uses the existing public
  `tend/testing` clock export. The real copied-source red failed; the same
  template build and adjacent builder/publication suites now report
  **38 pass**. Tests remain in the copied source inventory.
- Two real lifecycle fixture cases timed out because their generated private
  station root still called the command runner without its required process
  IO. `c86eadcb7` binds that adapter explicitly in the fixture's composition
  root; **eight lifecycle cases pass**, with no timeout change or added skip.
  The live temp-directory/process contract lane retains its real adapter.
- The vocabulary ratchet rejected a new private `LaunchPreviewContext` name.
  `5c6739d98` names it `LaunchPreviewScope`, keeping station vocabulary and
  account/cwd fidelity intact. Vocabulary/policy checks report **36 pass**;
  no ratchet exemption was added.
- The first whole gate had **169 pass, two failures and 11 skips**. One fake
  adapter wire fixture extracted source after a deleted comment sentinel.
  `314d9451b` bundles the existing public fake-adapter module instead of
  restoring the comment or writing another adapter. Its exact wire case
  passed **before** the subsequent acceptance permission stop.
- The other gate failure was a measurement defect, not a product-palette
  defect: it treated the Venn path's `fill-opacity: 0.1` as opaque black.
  Fresh DOM/screenshot evidence has Viable ink `rgb(74,74,79)`, actual backing
  `#e6e6e6`, and AA contrast **7.0591**, not the false **2.3836**. Product
  diagram paint, geometry, palette, labels and fixtures are unchanged.
  `3673e977c` measures fill/element/ancestor opacity and document order, using
  the existing contrast/compositing math. A new transparent-paint regression
  failed red; an opaque low-contrast control stayed below AA. Both now agree
  with independently rasterized browser pixels. All **11** measured
  light/dark diagram/stroke cases pass with the same **4.5** text and **3:1**
  stroke thresholds.

#### Checks actually completed

At ordinary source checkpoint **`c86eadcb7`**, the full sharded
`/opt/homebrew/bin/bun run test` reports **11,646 pass, zero failures/errors,
141 declared skips and 18 todos**, 11,805 cases across 768 files, 244.1 seconds
wall time. Later source commits change only the two gate files above.
The final type, dependency and explicit runtime checks pass (1,102 source
modules; 188 daemon modules). Every saved dependency slice was checked with
its touched caller tests before the next code slice was added.

Ordinary skip guards are separate from passing evidence:

- Machines: **96** Linux/tool contracts require Linux, `flock`, and for the
  unit validator `systemd-analyze`; the earlier exact breakdown is retained.
- Core: **13** disabled acceptance entry points require `TEND_ACCEPTANCE=1`;
  **11** offline Linux update contracts require Linux; **nine** relay cases
  declare transport capabilities absent from those adapters; **six** optional
  browser proofs require their `TEND_*_BROWSER_PROOF=1` guards; **one** live
  model decision is disabled and was not enabled.
- Examples: **four** external Linear smoke cases require `BACKLOG_SMOKE` and
  were not enabled; **one** unsupported-platform negative case is inapplicable
  on supported Darwin arm64.
- All **18 todos** remain unmet drawing-scorecard targets: BD-27 label
  placement (one), BD-38 ranking (one), BD-29 routing (11), BD-33 phone Fit
  legibility (five). They are not completed work.

After the acceptance stop, only the **10 non-acceptance gate files** were
rerun at **`3673e977c`**: **161 pass, zero failures, eight skips**, 169 cases,
250.24 seconds. The explicit file fence excludes both
`tests/acceptance/*.gate.ts` entries. Skips are the unavailable loopback
OpenSSH listener (`127.0.0.1:22`, connection refused) and disabled soak work
(`TEND_FAULT_HARNESS_SOAK_MINUTES=0`). No remote host was used. This is a
limited gate result, never a passing whole-gate result.

Desktop and mobile web builds pass at `c86eadcb7`, with only nonfatal
large-chunk warnings. The explicit eight-station/four-alias authored-view
inventory builds without evaluating controllers. The maintained
`verify-tend` request recipe also passed before the stop at that source and
alpha.67: real renderer, production HTTP client, private daemon/socket/state,
CLI station action, receiver/requester headers, user-stamped refusal and an
independent durable-state read. It recorded no browser errors or external
requests; scratch and socket cleanup passed. Evidence:
`.cache/verification/tend/run-iya7iryv/`. This is a request-flow browser proof,
not native windows, providers, phone pairing, physical input or SSH proof.

#### New binding acceptance stop

The requested enabled full isolated acceptance command,
`TEND_ACCEPTANCE=1 /opt/homebrew/bin/bun test ./tests/acceptance`, was
**DENIED — External System Writes**, and **did not execute**. Its outcome
was not retried, split, rerouted through another tool/flag/host, or delegated.
The complete gate was not rerun after this stop because it includes
acceptance paths. Prior targeted/baseline acceptance receipts remain dated
historical evidence, not a current complete acceptance pass. Brian's
permission decision is required before that blocked outcome can proceed.

Local logs, including both red runs and the separately named green/limited
runs, are in `.cache/release-integration/`; DOM and light/dark Venn screenshots
are there too. No remote Git operation, setup/configuration write, test mutation
of a real user repository, external API lane, power hold or Adrafinil workaround
occurred. The installed app and `~/.config/tend/` were untouched. The end-only
fresh scoped comment review is still a separate checkpoint. Complete release
proof remains blocked by enabled acceptance, the unmerged denied #511,
denied setup copy/publication, incomplete CQ audits, native/device/real SSH
and Pantry/cutover evidence. Local source integration is not those outcomes.

2026-10-03 — Renewed explicit merge/test authorization allowed enabled acceptance
at source `10217e7b3`. The first executed run failed **20 tests** with
`undefined is not an object (evaluating 'io.spawn')`: two generated private
station roots in `tests/acceptance/world.ts` still called `createCommandRunner`
without its required process IO. The earlier lifecycle-root repair did not
cover these sources. Both roots now bind timers, `Bun.spawn` and `process.kill`
explicitly; runner behavior, assertions, deadlines and skip guards are unchanged.

The complete rerun,
`TEND_ACCEPTANCE=1 CLAUDECODE= /opt/homebrew/bin/bun test tests/acceptance`,
reports **77 pass, zero fail, zero skips**, **816 assertions**, **20 files**,
**90.45 seconds**. Log: `.cache/acceptance-command-io-20261003.log`.
This supersedes the acceptance-only permission blocker above, not unrelated
setup/publication stops. It proves isolated Darwin socket/process worlds,
including Worker clones, archive/revive, remote grants, Files and phone audience
binding; it does not prove native desktop or emulator interaction. #511 repair,
remaining audits, final rebased comment/gate checks and native/device QA are
still in progress. No installation or real configuration edit occurred.

2026-10-03 — Pi discovery ownership repair in **`43bfa653b`**:

- The final comment review correctly identified that authored Pi extensions
  disabled resting inventory merely because only launches prepared files.
  Inventory now receives required prepared paths from the existing private
  file owner. Probe identities are not sessions; no session record or second
  source-materialization pipeline is created.
- Files remain leased through child/exchange reaping. Failed or unjoined
  cleanup prevents publishing success, retains files when custody is unknown,
  and reports the failure. Command refusal and cancellation retire admitted
  files; primary and retirement failures remain visible together. Retirement
  has the unchanged three-second foreign-work bound.
- The authored Pi wrapper validates the same source hash and captured public
  catalog-cache path for launch and discovery. Its missing discovery cache
  environment was independently red before the owner correction. No prompt,
  saved Pi session, provider call or real account/configuration was exercised.
- Full core/UI/examples types, dependency/runtime boundaries pass. The exact
  adapter/discovery/file-owner/shell-wrapper suites report **78 pass, zero
  fail**, four files; the actual hosting warm-inventory case adds **one pass**.
  Logs: `.cache/pi-discovery-{types,deps,runtime,file-lease-green,hosting-green}.log`.
- Further red/green **`c840cd05d`** freezes inventory environment before async
  file preparation: a controlled config change while preparation is held no
  longer changes either the child's environment or its observed native choice.
  Canonical-clock plus discovery tests: **44 pass, zero fail**; types and
  dependency/runtime boundaries pass. Log:
  `.cache/discovery-captured-environment-green.log`.

2026-10-03 — Identity and canonical Clock/TestClock integration through
**`85dd38926`**, followed by fixture-root correction **`02f2646d7`**:

- Required grant/journal/pager/transfer identities, bounded foreign timers and
  child/driver clocks were integrated from verified bounded commits. One
  canonical flat Clock and controlled TestClock kernel replace the separate
  timer implementations; each controlled clock requires its starting instant.
  Parent combines its prepared-file regressions with explicit starts. Type,
  dependency/runtime and focused integration checks pass. This is a checkpoint,
  not closure of the remaining machine/phone/station or date/default audits.
- Enabled acceptance at `85dd38926` was **68 pass, nine fail**. Restarted worlds
  recreated deterministic grant/journal IDs, causing `Invocation id must be
  fresh`; the identity source now belongs to the world and survives daemon
  reboot. A public action/restart regression exercises this, not generator
  internals. Generated publication-daemon clocks also retained the old nested
  shape; they now bind the canonical flat clock.
- The ninth failure exposed a readiness race: the fixture publishes its roster
  session ID before its station card paint completes. The accepted-Worker
  helper now waits for the actual station card as well as identity; the A4
  card assertion and bounds are unchanged. No production spawn behavior or
  grants were changed to mask it.
- Complete enabled acceptance on the corrected source: **78 pass, zero fail,
  zero skips**, **817 assertions**, **20 files**, **96.33 seconds**. Log:
  `.cache/acceptance-clock-roots-green-20261003.log`.
- The first complete clock-integration gate was **62 pass, three fail, 11
  skips**. Two dynamic roots escaped the type scan: the iframe's generated
  source still used `testClock({now})`, and the resource-publication driver
  still supplied nested timers. Both now bind the required interfaces. The
  third failure was an omitted required `TEND_CHROMIUM` binding; the existing
  Playwright Chromium was verified and supplied, without installation or skip.
- The first narrowed command selected only the resource `.test.ts` file:
  **five pass**, not three gate files. Rerunning all three with explicit `./`
  paths reports **115 pass, zero fail**, **1,604 assertions**, **69.25 seconds**,
  covering actual opaque iframe/draft/clock behavior, resource retirement and
  diagram contracts. Log: `.cache/gates-clock-roots-exact-20261003.log`.
  This remains a focused result; the complete gate will be repeated after
  remaining owner integrations.
- The earlier intermediate ordinary run, before final pinned-wrapper/clock
  integration, reported **11,651 pass, zero fail/error, 141 guarded skips,
  18 drawing todos**, 768 files. Log:
  `.cache/ordinary-pi-discovery-20261003.log`. It is not the final frozen-source
  ordinary receipt; all guard/todo distinctions above still apply.

No native build/install, emulator launch, setup publication, real configuration
edit, real stations cutover or power-setting workaround is part of these checks.

2026-10-03 — Phone/launch identity integration in **`3002e62b2`** and
**`dde2c34cb`**, with phone fixture correction **`501447026`**:

- Pairing/gateway/relay/sealed-line clocks and entropy/device identity sources
  are required. Native program incarnations use the host's required identity
  source; a resume retains its recorded identity. No public cookie/proof schema
  or agent-policy precedence changes. Combined types/dependency/runtime checks
  pass; six focused suites report **146 pass, zero fail**.
- Complete local gate at `dde2c34cb`, with the existing Chromium explicitly
  bound: **173 pass, zero fail/error, 11 guarded skips**, 184 cases, 12 files,
  **294.8 seconds**. The skips are unavailable loopback OpenSSH, disabled soak,
  and three Linux remote-update contracts; none is completed work. Log:
  `.cache/gates-phone-launch-identity-20261003.log`.
- Enabled acceptance initially had **75 pass, three fail**. Gateways used a
  controlled epoch while the phone signer still used the wall clock; valid
  route-bound signatures correctly refused as timestamp-invalid. The fixture
  now shares one controlled clock across signer, all gateways/relay lines,
  persisted pairing timestamps and legacy proof timestamps. Validation and
  cross-route/outdated refusal assertions are unchanged. Targeted **eight
  cases pass**; full rerun at corrected source reports **78 pass, zero fail,
  zero skips**, 20 files, **92.27 seconds**. Logs:
  `.cache/phone-audience-clock-green-20261003.log` and
  `.cache/acceptance-phone-shared-clock-green-20261003.log`.
- Full ordinary run at `501447026`: **11,662 pass, zero fail/error, 141 guarded
  skips, 18 drawing todos**, 11,821 cases, 768 files, **252.6 seconds**. Log:
  `.cache/ordinary-phone-launch-identity-20261003.log`. All earlier guard/todo
  distinctions remain; this is not native/device/real SSH evidence.

2026-10-03 — Bounded seven-path test-date slice **`04bed4175`**:

- Sidebar/palette age inputs, Day feed freshness and Worker lifecycle timestamps
  derive from the canonical clock at their existing fixture owners. Delegation
  shares its fixture clock, identity and policy inputs; no production source,
  kernel/gate, outcome assertion, refusal, bounds or external state changed.
- Unchanged baseline and final suites each report **181 pass, zero fail**,
  **474 assertions**, six behavioral files. All core/UI/examples types and
  dependency/runtime gates pass. Logs: `.cache/controlled-dates-{baseline,
  green,types,deps}.log`.
- The only retained ISO literals in the seven paths are explicit
  `testClock.startsAt` anchors in sidebar-model.test-support,
  profile-visibility.test and view-model-rows.test. Day feed's numeric anchor is
  also an explicit controlled start. There are no unanchored age/retry dates,
  wall-clock reads, global patches or new clock implementations in this slice.
  Existing unrelated owned-code fakes/casts are unchanged, not blessed by this
  date-only migration. Whole-tree date/default enforcement remains open.

2026-10-03 — Frame transport integration **`84f4adb49`** plus corrective
**`24d72b532`**, and second controlled-date slice **`631f67db9`**:

- The present `client.isolatedViews` capability owns the required frame-post
  adapter; platform roots choose that capability or explicit absence. No new
  prop/context or application import was introduced. All four frame spies were
  removed. A throwing handoff retires both ports and shows fallback; source
  review additionally found the real adapter silently accepting a missing
  receiving window. It now refuses, proved through a real detached DOM iframe
  and actual MessageChannel, without casts/spies.
- Parent verification: **98 frame/client unit tests pass**, plus the actual
  opaque iframe minute/draft/sandbox browser proof **one pass**. Core/UI/examples
  types and dependency/runtime gates pass. Logs:
  `.cache/frame-owner-integration-{unit,browser}.log`.
- The second date slice changes only eight named fixture/test paths. Cache
  fixtures require their world clock; one clock owns renewal, timers and waits.
  Three real-time polling loops/manual timer schemes were replaced with the
  canonical wait/readiness surface. The conversation minute test also reads
  and advances its single clock; a 20 ms refusal sleep uses the existing event
  turn instead. Baseline and final each report **208 pass, zero fail**. Final
  **1,276 assertions** versus baseline **1,280** removes four internal polling
  predicate guards, not observable behavior assertions. Types/dependencies and
  runtime ownership pass; logs `.cache/controlled-dates-second-{baseline,
  final,types,deps}.log`.
- Retained timestamps are classified, not waived wholesale: three device
  credential ISO values exercise successful-answer ISO→epoch decoding; three
  catalog timestamps exercise display/explicit stale/selectable facts without
  calculating age. Two dated `describe` names record an ADR/ruling, not test
  instants. Other retained literals occur only inside explicit clock anchors.
  No production source/kernel/gate or permission/custody behavior changed.

2026-10-03 — MCP repair did not make progress while its worktree-entry tool
call was pending. A bounded inspection of its latest recorded activity showed
an `EnterWorktree` call at **16:45:31 UTC** with no return, not a completed
rebase or a merge. The coordinator stopped that stalled task, preserving the
managed PR source/rebase state, and resumed it for a **report-only checkpoint**:
actual edits, conflicts, tests and the exact tool/capability blocker. No entry
retry, alternate target, permission change or branch-history update was
performed. #511 remains unmerged; the other local proofs are not a substitute.

The report-only MCP handback confirms **worktree entry was rejected** with
`The user doesn't want to proceed with this tool use ... STOP ... wait for
the user to tell you how to proceed.` That rejection is binding; no retry or
alternate entry/update path will be used. The worker made **no source edits,
staging, commits, tests, fetches, history updates, remote writes or merges**.
Its last read-only inspection had detached head `a6182b9a2` and the same six
unresolved CLI/program/guidance/docs/Codex-test conflicts. No current lease or
corrected MCP head exists. This is a permission/capability stop, not verified
MCP compatibility or an active repair. All unrelated local tasks remain within
their existing authorization.

2026-10-03 — Explicit station, persistence and authority integration through
**`77c2c2a7a`**:

- Required station/load timers and publication identities, captured preflight
  environment, selected delivery persistence, Day-double clock fixtures and Day
  private namespaces were integrated as bounded checkpoints. Profile Workers
  namespace, retirement requestedBy and PR fix/push caller inputs are explicit.
  Backlog cleanup retains its existing trusted owner-service policy; this is not
  authenticated human intent or a new agent-to-person authority conversion.
- Acceptance exposed eight failures when live fixture station roots inherited
  a frozen timer driver or omitted the new host/load dependencies. `7abbcf5de`
  binds real timers at these live composition roots and the World-lifetime ID
  owner; it does not change loop behavior, assertions or timeouts. The complete
  corrected run passed **78 tests**, zero failures, in **94.96 seconds**.
- Delivery's selected adapter adds another intentionally out-of-station import.
  The strict transfer test initially failed because the first diagnostic now
  names `../delivery-workflow/state`, not `../delivery-workflow/station`.
  `77c2c2a7a` pins that exact actionable refusal; frame and absent-declaration
  assertions are unchanged. Full enabled acceptance reports **78 pass, zero
  fail, zero skips**, **817 assertions**, **20 files**, **98.92 seconds**;
  `.cache/acceptance-explicit-owners-20261003.log`. The focused owner run is
  **63 pass, zero fail**, nine files; `.cache/explicit-owners-focused.log`.
- Day-double baseline/final both report **52 pass**, zero failures and **190
  assertions** across eight files. The existing Europe/Madrid calendar behavior
  remains; fixtures derive relationship instants from their controlled clock.
  These are source checkpoints, not native or emulator QA.

2026-10-03 — File/channel/monitor integration at **`a1eda3c35`**:

- File stores require their clock, timers and identity source; channel clients
  require their clock/timers. Folder and monitor IDs use the profile's existing
  identity owner. Monitor timeout/notification choices are required, and both
  runner/action use the real compiler rather than test-only compiler overrides.
- Full core/UI/examples types and dependency/runtime checks pass: **1,103 source
  modules**, **188 daemon modules**. The first focused command selected only
  **three tests in one file**, not the requested owners. The corrected explicit
  file command reports **96 pass, zero fail**, **441 assertions**, four files;
  `.cache/tests-monitor-owners-exact-20261003.log`.
- Complete acceptance is initially **76 pass, two fail**, **78 cases**, **20
  files**, **67.86 seconds**; `.cache/acceptance-monitor-owners-20261003.log`.
  One generated publication-daemon root omitted channel timers/now and exited
  with `timers.setTimeout` undefined. Its explicit root binding is corrected;
  the real publication/restart suite reports **two pass, zero fail**, **70
  assertions**, **30.80 seconds**; `.cache/publication-channel-clock-green-20261003.log`.
  The other failure is A10's
  supervisor credential refusing dismiss and is under independent diagnosis.
  This run remains red until both are proved together; no acceptance skip,
  time-bound relaxation or permission change is used.

2026-10-03 — Additional daemon-audit permission stop:

The daemon worker retained verified checkpoints through **`b374697f7`**
(hosted/ownership identities), with **14** of its original 52-site inventory
remaining at that committed head. Its uncommitted machine slice is not green:
its widened run exited 1. A batch reading that failed run's log and stripping
trailing whitespace from two machine fixtures was rejected as **Irreversible
Local Destruction**, expressly prohibiting the outcome through split commands,
other interpreters, tools or peers. A subsequent report-message attempt was
also rejected. No denied operation was retried. The dirty source and failed
run are preserved in that worker's worktree, not promoted into this candidate.
A later coordinated removal-only runtime-allowance ratchet on a distinct path
passed normally: machine-ssh Effect.promise **4→3**, Effect.async **2→1**;
**25 enforcement tests** and runtime ownership pass, with **43 carried sites
in 28 allowances**. This does not prove the unfinished machine source or
replace the failed wider run; post-ratchet full dependencies were not rerun.
CQ-01/CQ-02 remain open; this stop does not authorize another agent to finish
the denied operation. Native builds/install/emulator QA have not started.

2026-10-03 — Supervisor readiness and current combined verification:

- Independent diagnosis reproduced A10's exact 400 with the current token,
  supervisor `alive:false`, no token rotation and no revive. It is not stale
  credentials: the daemon correctly refuses a resting agent's declared
  capabilities. The fixture's once-only rest notice can be claimed before the
  supervisor exits, so a later inspect is not a guaranteed wake.
- `8dfc2373d` supplies explicit public fixture readiness: await the person's
  `sessions.rest`, then `sessions.revive`, take the committed token and confirm
  the authenticated `tools` read before the unchanged delegated dismiss. This
  avoids revive's alive no-op racing the first child's exit. No grant/live
  authority policy, rest choice, time bound or outcome assertion changed.
  Adjacent collaboration tests report **four pass**, zero failures, **33
  assertions**, **6.07 seconds**; full core/UI/examples types pass.
- Complete enabled acceptance on the paired channel/readiness fixes is **78
  pass, zero fail, zero skips**, **817 assertions**, **20 files**, **92.50
  seconds**; `.cache/acceptance-supervisor-ready-20261003.log`. This proves
  these isolated worlds, not native/device behavior or final source freeze.
- The ordinary shard command first stopped before testing because its child
  found Bun1.3.2. The corrected PATH consistently uses Bun1.4.2. All five shards
  finished: **11,666 pass, one failure, 141 guarded skips, 18 drawing todos**,
  **11,826 cases**, **768 files**. The one failure is `retired expiry from loop
  preserves the successor's unrelated request`, stalled at the unchanged
  **30-second** ordinary bound. It is under diagnosis, not skipped or called
  preexisting. `.cache/ordinary-channel-monitor-owners-bun142-20261003.log`.
- The historical Toast fixture finding remains applicable: its SSR props were
  null, omitting required `standsMs` and creating a meaningless countdown.
  The real-browser no-countdown assertion failed red (**one rendered
  countdown**, expected zero). `9cd1fac31` binds `{ children, standsMs:null }`
  honestly, without a cast. The full actual Chromium gate reports **12 pass,
  zero fail**, **52 assertions**, **2.17 seconds**; UI types pass. The first
  attempted nonnull prop object omitted `children` and failed type checking;
  that failure is repaired, not suppressed. No product Toast logic changed.
- Preserved-build QA metadata no longer claims enabled acceptance never ran.
  It still requires a receipt for the future frozen SHA and does not execute
  acceptance from archive/build steps. All **14 scratch guard tests pass**;
  `.cache/release-preflight/qa-metadata-green.log`. HOME, XDG_CONFIG_HOME,
  keystore ownership, output isolation and no-install guards are unchanged.

Independent review also found a provider-handoff regression in the saved drag
slice: suppression clears but its active dragging candidate survives, so a
release click can open the session. `71eeba761` remains excluded pending its
owner's repair and observable provider-change coverage. The generated
publication coordinator must additionally bind the identity source when
`b374697f7` lands. Historical spare-publication retirement and corrupt-spare
fallback findings are being rechecked against current source before closure;
passing prior custody tests alone do not dispose of those hypotheses.

2026-10-03 — Ordinary stall repaired at **`5df084475`**, independently verified:

- The expiry loop never started. `bootTestHosting` hid a frozen scheduler;
  deferred activation armed a zero-time callback but this fixture advanced only
  its authored clock file. After reload the request was still pending and its
  barrier still armed; the public result action immediately claimed the same
  barrier and expired the request. This rules out the proposed early-expiry race.
- The fixture now owns the canonical scheduler, injects it at hosting, fires
  due-zero activation/reload work, and waits for the initial loop's next-hour
  schedule before returning from boot. Reload deliberately does not await a
  loop held at the commit barrier. No fixture, activation/loop kernel, expiry
  values, RPC cap, assertion or stall bound changed.
- Parent settlement suite: **17 pass, zero fail**, **176 assertions**, **5.67
  seconds**. Independent exact loop test: **10 consecutive passes** under the
  unchanged **30-second** ordinary cap; full **17/17** suite passed twice,
  **176 assertions** each. Entered/drained markers still fence a real retired
  writer while its successor commits the unrelated request before release.
- All core/UI/examples types, dependencies (**1,103 source modules**) and
  runtime ownership (**188 daemon modules**) pass. Complete ordinary rerun:
  **11,667 pass, zero failures/errors, 141 guarded skips, 18 drawing todos**,
  **11,826 cases**, **768 files**, **244.6 seconds**. Log:
  `.cache/ordinary-owned-scheduler-20261003.log`. Prior guard/todo classifications
  remain unchanged; this is a green source checkpoint, not native/device QA.
- Independent repaired A10 repeat: **20 exact passes**, all **12 original
  assertions** per run. A separate ten-run public-API probe also preserved
  resting/stale credential refusals while the revived supervisor dismissed with
  its fresh credential. No authority files changed.

Subsequent reviewed source checkpoints are local:

- **`bca787b7b`**, explicit database mode/adapters/wait/report: full types and
  dependency/runtime checks pass; **101 tests**, **512 assertions**, four
  existing fixture families, **1.64 seconds**.
- **`529a2264d`**, source staging uses existing owner IDs; its observable builder
  assertion compares the drawn request ID with the returned receipt rather than
  an incidental counter ordinal. Example types pass; the three station families
  report **125 pass, zero fail**, **837 assertions**, eight files, **3.85 seconds**.
- Hosted/ownership identity checkpoint **`2d5eabe0e`** is integrated with the
  generated coordinator's explicit ID binding. Its focused and full acceptance
  verification is running; the earlier publication pass does not prove this
  new required dependency.

The two spare hypotheses are independently confirmed against current source:
retirement during publication leaves the new spare standing and removes the
previous one; a safely owned wrong-origin spare refuses the first prepare,
then identical retry clones after cleanup. Their existing **16 tests** still
pass, proving a coverage gap rather than a stale finding. A dedicated bounded
fix has red regressions for publication compensation and safe-cache fallback;
ownership, cancellation, reaping and cleanup failures must remain fatal.
No native build/install/emulator activity or denied-operation retry occurred.

2026-10-03 — Hosted identity and renderer checkpoints through **`d007b4339`**:

- **`2d5eabe0e`** plus generated-root correction **`84d0b3ad8`**: full types and
  dependency/runtime gates pass; hosted/ledger/routing/hosting suites report
  **446 pass, zero fail**, **2,107 assertions**, eight files, **78.72 seconds**.
  Complete enabled acceptance: **78 pass, zero fail, zero skips**, **817
  assertions**, 20 files, **94.63 seconds**. Logs:
  `.cache/hosted-owner-ids-tests-20261003.log` and
  `.cache/acceptance-hosted-owner-ids-20261003.log`.
- **`f6b70faf6`**, Desk focus: React fulfills Compose focus after the chat stands
  in committed arrangement; first Find uses existing autofocus and repeat Find
  synchronously focuses/selects. No native timer or new clock seam. Parent Desk
  and Worker-view suites report **185 pass, zero fail**, **1,380 assertions**,
  two files, **8.05 seconds**; example types pass.
- **`46c907514`**, **`75606f2e8`**, **`204c7c311`**: the rail requires its first
  whole-hour instant; handoff/replacement IDs use profile identity; draft IDs use
  the existing renderer provider and launches join admitted managed work. The
  saved canonical Clock addition was already identical and added no second
  clock module. Combined five suites: **172 pass, zero fail**, **917 assertions**,
  **3.51 seconds**; full types/dependency/runtime checks pass.
- **`d007b4339`** removes owned elapsed-wall-time brackets from renderer tests
  and waits on the actual client's published snapshot instead of sleep-polling.
  Existing composer/download limits and the separate performance-benchmark lane
  remain; its targeted verification passed. The complete local gate is now
  running at this source checkpoint, not yet a final release receipt.

The spare owner's **`5cb3a803d`** has **38 exact passes**, **22 new regression
cases**, full examples **3,404 pass/five guards**, and type/dependency/runtime
checks green in its isolated worktree. It has not been integrated or independently
approved yet. The corrected drag pair **`71eeba761` + `d7ff9a5e2`** is likewise
awaiting independent review/integration. Unfinished completion/AST audit work,
MCP entry rejection, machine-audit denial and all native/device steps remain
separate; no broad audit or release closure is claimed.

2026-10-03 — Complete checkpoint gate and approved corrections integrated:

- Complete gate at **`d007b4339`**: **174 pass, zero failures/errors**, **11
  guarded skips**, **185 cases**, **12 files**, **291.7 seconds**;
  `.cache/gates-required-owners-checkpoint-20261003.log`. The guards remain
  unavailable loopback OpenSSH, disabled soak and three Linux remote-update
  contracts. This is not a native/device/real-devbox result.
- Observable-renderer tests at that checkpoint: **49 pass, zero fail**, **133
  assertions**, three files, **1.158 seconds**; UI types pass.
- Independent review approved the corrected drag pair, now **`c53f5fec1` +
  `3eca3d8a5`**. Active/released click fences survive timer-provider handoff,
  released records re-arm on the new clock, old timers are cancelled and stale
  callbacks cannot clear newer records. App and pane drag retain instance state
  until unmount. The five new cases use actual authored-view/sidebar callers;
  no test hook, new prop/context or styling change. Real-browser click ordering
  was not independently exercised.
- Independent saved-source probes approved spare correction **`31ecc3a1e`**:
  cancellation at a held publication restores old/absence; successor inode
  substitution is preserved and uncertain compensation is fenced; safely owned
  wrong-origin/missing-Git candidates fall back within the same prepare;
  held cleanup delays both settlement and skip reporting. Combined content,
  reaping and cleanup errors remain fatal in that order, as does unrecognized
  Git128. The adapter sets `LC_ALL=C`; actual other locales/Git versions and
  restart recovery of retained compensation directories remain unexercised.
  The compensation fence is owner-local, not a proved durable recovery feature.
- Parent combined caller suites at **`31ecc3a1e`**: **229 pass, zero fail**, **980
  assertions**, five files, **17.54 seconds**. Full core/UI/examples types and
  dependency/runtime gates pass. Full enabled acceptance: **78 pass, zero fail,
  zero skips**, **818 assertions**, 20 files, **92.29 seconds**;
  `.cache/acceptance-drag-spare-corrections-20261003.log`. Ordinary shards and both
  web builds are running on this combined source; final freeze checks remain.
- Read-only PR-tools refresh confirms **Serve Tend's catalogue as an MCP server
  for each agent session (#511)** is still open with conflicts. Hosted CI is
  ignored under Brian's instruction. No rejected worktree entry, alternative
  conflict-repair route, push or merge was attempted.

Completion IO/process-fact source is still being finished separately; unfinished
AST/default inventories remain open. No native build/install/emulator run,
real configuration or user-state cleanup is part of these receipts.

2026-10-03 — G2 shared/example continuation, isolated local base `10217e7b3`,
source checkpoint **`fa6b4d403`**. The source checkpoints below are bounded
proof, **not complete CQ-01/CQ-02 or integrated release closure**.

| Source checkpoint | Proof actually run in G2 |
| --- | --- |
| `4e75729ca` required DeliveryFiles owner/callers | 28 ordinary tests pass; six generated delivery roots parse/transpile; all types/dependencies/runtime pass. Acceptance was not executed here. |
| `de6910c11` explicit station/action authority | 145 Worker/PR tests and 82 Backlog tests pass; example types/dependencies/runtime pass. Backlog retirement is trusted cleanup of its recorded spec worker after the source ticket disappears, not authenticated human intent. |
| `38cfaebf9` required Day private namespaces | 253 double/report/station tests pass; completed eight-path date conversion preserved; distinct team-day namespace proved. |
| `2265f79ba` monitor choices/single compiler | 103 tests pass; omitted deadline/notify were red, now refuse with no persisted monitor; real compiler reruns are observed through listMonitors. |
| `ddf12c370` database choices/dependencies | 101 tests pass; missing mode was red by dispatching to Pantry, now refuses first; canonical fixture clocks and controlled slot IDs retain restore/lease/custody behavior. |
| `418799b51` authored stage identities | Baseline/final 77 delivery/builder tests pass; stages use required owner newId; publication assertion observes retained receipt identity rather than a private counter ordinal. |
| `439569646` framework-owned desk focus | Three immediate committed-focus assertions were red; 188 desk/view/cue tests pass. No styling or new clock seam. |
| `71eeba761` **plus** `d7ff9a5e2` renderer drag clocks/handoff correction | Do not deploy the first checkpoint alone. Provider cleanup lost a real session release-click fence; two session cases and a sidebar-session sibling were red. Five focused handoff/release/unmount cases and 191 adjacent tests pass; logical state survives handoff and resources cancel/re-arm correctly. |
| `fa6b4d403` required standalone completion IO/process facts | 134 tests across seven files pass, including native private groups and exact controlled EPERM deadline; all core/UI/examples types, dependencies/runtime and diff checks pass. Two generated completion roots parse/transpile with required IO. |

The completion slice carries only authorized mechanical imports/constructor
bindings in `file-authoring.test.ts` and `files-actions.test.ts`; their
assertions, public platform guards/sets, process-exit bounds, credential/reveal
refusals and declaration-owned Files/LSP state are unchanged. Unsupported
refusal now uses supplied process facts instead of patched globals. The
coordinator must re-prove its permitted enabled acceptance after integration;
G2 never executed acceptance or a whole gate containing it.

Evidence is under the preserved G2 worktree
`/Users/brianmeier/dev/tend/.claude/worktrees/agent-aa21cf22caa2b5933/.cache/g2/`:
`completion-io-full-green.log`, `drag-handoff-{red,focused-green,full-green}.log`,
`tab-drag-handoff-red.log`, the named slice logs, and
`check-{delivery,completion}-roots.ts`. Adjacent App/Shell logs retain existing
act warnings and the two exercised stacks render failures while reporting zero
failed tests; the five new focused handoff cases emit no act warnings.

The AST gate remains untracked/excluded and unwired, with six passing scanner
cases but demonstrated alias/property misses and a startsAt-anchor false
positive. Exact owned path/line and default owner/value inventories are in
`.cache/g2/`; CQ-01/CQ-02 record the counts and still-open classifications.
There is no approved allowance manifest or blanket debt acceptance. No new
broad optionality sweep followed the coordinator's build freeze.

This pass made no remote Git, publication, dependency/version/install,
shared-setup, live configuration/state, MCP/entry, power or permission changes.
The daemon owner's later dirty machine slice and binding denial on its log/
whitespace work were not inspected or repaired for it. Drawing-scorecard todos,
platform/tool/manual lanes and native/device/SSH/Pantry/cutover evidence remain
separate from these passing source receipts. Source changes are complete for
this bounded checkpoint; the broad audits and final integrated build remain
with the coordinator.

2026-10-04 — Fresh-main freeze and final readiness failure repair:

- The candidate rebased **100 local commits** onto freshly fetched main
  **`093d33f43`**, without conflicts. Comment Sicko's exact public role ran
  through an available general-purpose adapter: **zero deletions/restorations,
  zero touched files, 13 public-API contract JSDoc comments retained**, no
  suppressions or MUST KILL flags. Symbol-level implementation/test evidence
  supports each exception. Unchanged main comments, prose and runtime strings
  were excluded. The blocked MCP PR cannot receive its required ordered pass
  until its rejected entry/rebase is cleared; #395 remains untouched.
- Record-only closeout **`8d56a18dc`** preserved both QA append histories and
  left CQ-01/CQ-02 statuses and acceptance boxes open. Its application/test
  source and lexical comments are identical to reviewed **`4a937616e`**.
  All core/UI/examples types and dependency/runtime checks pass: **1,103 source
  modules**, **188 daemon modules**.
- Frozen source **`8d56a18dc`** complete gate: **174 pass, zero failures/errors,
  11 guarded skips**, **185 cases**, 12 files, **307.7 seconds**. Enabled
  acceptance: **78 pass, zero fail, zero skips**, **817 assertions**, 20 files,
  **156.58 seconds**. These remain matched receipts for that SHA, not later fixes.
- Frozen ordinary run was **11,714 pass, one failure, 141 guarded skips, 18
  drawing todos**, **11,874 cases**, 768 files, **292.3 seconds**. The injected
  SIGKILL escalation test stalled at the unchanged **30-second** bound. Final
  web builds did not run because that command chain stopped on this failure.
  `.cache/frozen-verification-8d56a18dc.json` retains every result separately.
- Native preparation succeeded for that SHA: **5,970 source files**, archive
  SHA256 `579716ec8946d7c1264b6de96fa14a371f48e6874f18beb99b7887f933c9513d`, one
  barcode-scanner generated API directory preserved by verified rename. The
  owned run `.cache/release-preflight/alpha67-final-8d56a18dc` remains unchanged,
  **prepared but not built**. No signing, install or emulator run occurred.
- Exact isolated child test reproduced the same timeout on repeat nine, before
  any assertion/virtual-time advancement. A controlled observer found the TERM
  marker already contained `received`, the child alive and escalation **2,000 ms**
  armed, while `fs.watch` delivered no wake. This is a lost fixture-readiness
  notification, not permission to change production custody or time bounds.
- **`8383dffab`** acknowledges TERM through the existing fixture's NDJSON stream;
  the caller awaits existing ping/pong readiness before reading PID and uses the
  replaying frame collector for TERM. Marker contents, live child, pending
  **2,000 ms**, injected advance, actual nonzero process exit and gone PID
  assertions remain unchanged. Child/transport suites: **66 pass, zero fail**,
  **264 assertions**, **4.30 seconds**; all types/dependencies pass.
- Behavior-preserving follow-up **`bbdabc01a`** gives both escalation and group
  retirement callers one `readyFrames` factory and removes the unused file
  watcher/imports. Same **66 pass**, **264 assertions**, **3.91 seconds**; full
  types/dependencies pass. Production `child.ts` is untouched. Independent
  repeats and the incremental comment check are pending; a fresh final SHA/run
  will be required. The old prepared generation is not rewritten or reused as
  though it contained this fix.

MCP/setup/publication and the dirty-machine denial remain binding. Broad audit
inventories and the excluded draft gate remain open; completed source slices,
source-matched test receipts and native/device work are distinct.

2026-10-04 — Files acceptance overlap fixture repaired after the release handoff:

- At frozen **`f8755bb01`**, the recorded **77 pass / one fail** acceptance
  result remains a failure. The actual-RPC observer established that the older
  request can legitimately finish before the newer request is admitted; its
  controlled real-response hold established correct production invalidation.
- Only `tests/acceptance/files-actions.test.ts` changes executable source. Its
  private generated station decorates the required real `CompletionIo` spawn
  boundary: it correlates the first armed completion response, holds its native
  stdout read, and reports the newer request's admission after calling the
  unchanged declaration handler. Native bytes, methods, PID, exit observation,
  environment and process-group custody are retained. Native exit or reader
  cancellation releases the hold; the scenario releases and joins both calls
  in `finally`. No sleeps, retries, global patches, bounds changes, production
  hooks or relaxed assertions were introduced.
- The repaired Files suite passed **three tests / 46 assertions**, and the exact
  real-editor scenario passed **20 of 20 bounded repeats**. Independence, stale
  v19 refusal, TSX completion, unchanged saved text, save, reload reset and actual
  language-server group retirement assertions remain. All core/UI/examples
  types passed. Logs: `.cache/files-overlap-fixture-unsandboxed-20261004.log`,
  `.cache/files-overlap-repeats-20261004.log` and
  `.cache/files-overlap-types-20261004.log`.
- The first sandboxed attempt was **zero pass / three fail**, before the actions
  ran, because the sandbox refused temporary Unix-socket listen with `EPERM`.
  Reviewed execution outside the sandbox then passed; that environmental
  failure is preserved in `.cache/files-overlap-fixture-green-20261004.log`.
- Incremental review of the fixture diff found **zero added lexical comments or
  suppressions**, zero removals and zero MUST KILL findings. Existing generated
  runtime strings and the earlier 13 retained public-contract comments are not
  reclassified. The unchanged handoff is included in the local checkpoint so
  preservation's clean-source guard sees it explicitly, without deletion or
  ignore-rule changes.

The next checkpoint requires new source-matched ordinary, full gate, enabled
acceptance, type/boundary and web-build receipts, then a fresh preserved native
run. Previous prepared generations remain immutable. The current user-provided
agent contract forbids replacing the daily-driver app; any local native build
or disposable-emulator result does not imply that install or release closure.

2026-10-04 — Matched verification for **`53cd55f83`**:

- All core/UI/examples types, dependency/runtime checks (1,103 source modules,
  188 daemon modules) and both desktop/mobile web builds pass. Web builds retain
  only the existing chunk-size warnings.
- Complete gate: **174 pass, zero failures/errors, 11 guarded skips**, 185 cases,
  12 files, **2,208 assertions**, **305.0 seconds**.
- Full enabled acceptance: **78 pass, zero failures/errors, zero skips**,
  20 files, **817 assertions**, **109.78 seconds**. This verifies the repaired
  overlap alongside all existing cross-feature acceptance; it does not establish
  native/device behavior.
- Full ordinary shards: **11,711 pass, four fail, 141 guarded skips, 18 drawing
  todos**, 11,874 cases, 768 files, **322.0 seconds**. Core/machines pass; stations
  has two failures, UI one, and examples one. The failed receipt is retained.

The four untouched failures are:

| File | Actual failure | Readiness boundary found in the unchanged fixture |
| --- | --- | --- |
| `apps/daemon/src/stations/program-preflight-runner.test.ts:154` | Ignored-TERM probe exceeds the unchanged 30-second test bound. | `writtenFile` watches the directory and performs one initial read before virtual-time advancement. |
| `apps/daemon/src/stations/station-hosting.test.ts:7577` | Live hung-probe timeout/reaping exceeds the unchanged 30-second test bound. | Same file-readiness helper before advancing the probe clock. |
| `examples/stations/command.test.ts:159` | Ignored-TERM/inherited-pipe teardown exceeds the unchanged 30-second test bound. | `fs.watch` notification before advancing the runner clock. |
| `packages/renderer/src/shell/AgentSettings.test.tsx:471` | Two status polls expected, one observed at the unchanged one-second wait bound. | Two renderer-clock advances without confirming polling is armed. |

These boundaries suggest fixture readiness gaps; production fault/causality is
not proved by this read-only inspection. No new failing fixture or production
file was changed, and no repeat is relabeled as release proof. Async questions
requested authorization to extend fixture-only work to all four paths under the
user's AGENTS.md path-ownership rule; no answer had arrived when recorded.

Detailed results are in `.cache/candidate-53cd55f83-verification.json` and the
named `candidate-53cd55f83-{ordinary,gates,acceptance,types,deps,web-desktop,web-mobile}-20261004.log`
files. The preservation-driver's explicit-path guard suite reports **14 pass,
zero fail, 151 assertions**; its initial filter-only invocation correctly failed
with no matched suite rather than passing a missing suite.

A third independent native preparation is preserved at
`.cache/release-preflight/alpha67-final-53cd55f83`: **5,971 source files**, source
archive SHA256 **`8823781831de48c753d0bfcbe2326767d15666901c438b232cd4d3281d58e6db`**,
one preserved barcode-scanner API generation. It is **prepared, not built**;
neither older prepared generation was changed. Full native builds, installation,
emulator QA and APK delivery remain unperformed behind the failed ordinary run.
The current installed version remains alpha.66 (read-only inspection), candidate
identity alpha.67/mobile1109. The current user-provided contract prohibits
replacing the daily driver. MCP #511, setup/publication, dirty-machine, real user
state, real station cutover and broad-audit stops remain unchanged.

This receipt update changes only REL-16 and the existing handoff; executable
source is identical to the matched SHA above. The next source repair requires
a new freeze and matched receipts, and a new preserved preparation if built.

2026-10-04 — Approved four-fixture readiness repair:

Brian approved extending fixture-only repairs to the four ordinary failures.
No production file, assertion, process signal ladder or time bound changed.
The original failed ordinary receipt at `53cd55f83` remains failed.

- Diagnostic copies preserved the original test bodies, assertions and bounds,
  changing only import locations and observation. The runner failed on repeat
  one with its marker already `ready`, clock zero and pending `[25]`; hosting
  failed on repeat two with its PID marker already written, clock zero and
  pending `[2000]`; copied commands failed on repeat one with marker `ready`,
  clock zero and pending `[20]`. Each was still awaiting file-watch readiness.
  Exact evidence: `.cache/fixture-readiness-observer-20261004.log` and its
  preserved originals/generated copies/per-run logs. This confirms readiness
  notification loss before virtual-time advancement in all three fixtures.
- Each affected child now acknowledges the marker write through its existing
  real stdout pipe. The required spawn adapter observes and forwards the same
  bytes through a transform; native PID/exit/kill, stderr, process-group signals,
  environment and ownership remain real. Direct marker reads preserve the file
  facts; original timeout/refusal/reaping/frame assertions remain, with marker
  contents and exact PID agreement added. The copied command runner's unused
  watcher is removed. No sleeps, retry loops, globals or production hooks added.
- The sign-in failure did not recur in 15 isolated observations or one complete
  instrumented UI shard (2,970 pass). Normal traces show its first poll armed at
  clock zero. Its fixture now awaits React `act` around device-sign-in admission
  before the original two ten-millisecond advances, preserving masked-code,
  signed-in, poll-count and settled-UI assertions. This hardens commit/effect
  ordering; it is not a proved diagnosis of the original intermittent failure.
- Focused families pass: runner/commands **23 tests, 63 assertions**; settings
  **23 tests, 133 assertions**; exact hosting case **one test, four assertions**.
  All four scenarios pass **20 repeats each (80 total)**. Full core/UI/examples
  types pass. Evidence: `.cache/process-fixture-readiness-green-20261004.log`,
  `.cache/hosting-fixture-readiness-green-20261004.log`,
  `.cache/signin-fixture-react-ready-green-20261004.log`,
  `.cache/process-readiness-repeats-20261004.log`,
  `.cache/signin-readiness-repeats-20261004.log`, and
  `.cache/four-fixtures-final-types-20261004.log`.
- Read-only `git fetch origin main` confirms main is still
  **`093d33f43801572167515b9329d971e8585ab31f`**, already an ancestor. No new main
  commits require a rebase. Final incremental comment review covers only these
  four fixture diffs: **zero added/deleted lexical comments, suppressions or
  MUST KILL findings**. Previous main cleanup and 13 retained public-contract
  comments remain outside this scope; evidence is
  `.cache/four-fixture-comment-review-20261004.json`.

New frozen combined checks are next; passing focused repeats do not erase the
old failures or authorize native builds before the required complete checks.
Previous immutable native preparations and all binding denied-action, real-state,
MCP, station-cutover and installed-app boundaries remain unchanged.

2026-10-04 — Native builds, backed-up daily-driver install and production QA:

- Frozen application/test source **`4c95ba1a47f6cd7d73864cbe64d9f3ea74f5ee47`**
  passes full types/dependency/runtime, desktop/mobile web, **11,715 ordinary
  tests** (141 guarded skips, 18 drawing todos), **174 gate tests** (11 guards,
  2,207 assertions, 295.8 seconds), and **78 enabled acceptance tests** (817
  assertions, 97.49 seconds). `.cache/candidate-4c95ba1a4-verification.json`
  and its named logs retain matched results. Main remains `093d33f43`.
- The first desktop build completed compilation and signing but its source
  guard failed on two newly generated `.bun-build` executables. The full
  inventory proved every frozen source file unchanged; both extras matched
  the exact installed Bun 1.4.2 runtime SHA256
  `35d20dd0263e5c950194434b925454fdfa9ba6e4467da960410fa05b08a7a5b5`.
  Bun reports the same temporary-output behavior in
  <https://github.com/oven-sh/bun/issues/14020>. The failed run remains intact.
- The ignored preservation driver now pins that runtime and preserves only
  newly generated, owned, bounded regular files with the exact filename pattern
  and pinned bytes, using checked inode-preserving renames outside the source
  tree. Frozen names, wrong bytes/owner/type/size, symlinks, identity substitution
  and unknown additions still refuse. **22 guards / 169 assertions pass**.
  No ignore rule, permission rule or source check was weakened, and no file was
  deleted to obtain a pass.
- Fresh run **`alpha67-final-4c95ba1a4-native2`** preserves **5,971 source files**
  and the archive SHA256
  `cad549dca0a19d8b7b1a910e3446bfcedd9754766914f168354ffdf8fb6d8677`.
  Full desktop and Android builds pass signatures and unchanged-source checks.
  Desktop native executable SHA256:
  `94957d425d81ef2acbd52f7a940db0e1e9bb0d9b1fede46a534b0f3a502ad9d2`.
  APK SHA256: `f7ab06d2e8e5325e14e34245dfb0fcbeb923f8fa3c2125a632cde71a767b1472`.
  Platform receipts are the run's `desktop-built.json` and `android-built.json`.
- The signed packaged daemon starts, reports **alpha.67**, stops normally and
  leaves no endpoints or forced kill; `/private/tmp/tend-packaged-daemon-vzconC`.
  This is actual signed-product startup evidence, not a child stand-in.
- Brian explicitly authorized installing the daily driver with a backup, then
  authorized normal Tend dev-brian upgrade/startup and confirmed it was safe to
  close the open Day settings form. The newer authorization supersedes the
  earlier installed-app stop for this binary swap and normal startup only.
  Mirror publication, real station cutover, MCP #511, dirty-machine outcomes,
  secrets, user-state cleanup and power workarounds remain blocked.
- Alpha.66 was backed up to
  `.cache/release-preflight/alpha67-final-4c95ba1a4-native2/qa/daily-driver-backup/Tend-alpha66.app`.
  **All 240 files match**, and original and backup pass deep strict signature
  verification. After native quit, the old installed directory was preserved as
  `/Applications/.Tend-alpha66-4c95ba1a4-preserved.app`; the separately staged
  verified alpha.67 bundle was renamed into `/Applications/Tend.app` and all
  copied bytes/signatures/version were reverified. The installed app's Updates
  page shows **0.0.1-alpha.67**. No configuration or credential file was edited.
- Actual daily-driver UI observes local Tunnels active and **11 dev-brian
  stations**; Day and Workers render, existing sessions/rows remain. The same
  Worker arrival/naming failure and outdated marker were present before and
  after installation; they are not a new observed upgrade failure. Agents
  shows the configured remote Claude Code/model/effort and honestly unknown
  global model/effort. Dark selection and palette were observed; original Light
  was restored. Automatic approval rejected System selection because it
  conflicted with preserving Light; Brian explicitly chose to skip that check.
  No alternate execution path was used. Existing work was not archived/deleted
  or prompted to manufacture QA evidence.
- Initial Cargo tests failed on the long private `TMPDIR` exceeding Unix
  socket `SUN_LEN`. With a short owned root, all **213 Rust unit tests** and six
  fault-harness tests pass. Interop then exposed the standalone fixture's
  missing required `now`/`timers` bindings: the 64 MiB response stopped after
  about four MiB with `options.now is not a function`. Brian approved
  `native/tend-shell/tests/home.ts`; its three-line import/binding fix changes
  no production code or assertion. The full corrected Cargo run passes
  **213 units + six fault tests + 17 interop + two mobile-version tests**,
  with three explicit ignores. Logs: `cargo-all-clock-bound*.log` under the run.
  This fixture-only source change is later than the built `4c95ba1a4` artifacts;
  production source remains identical.
- Release APK package/version checks: `dev.michiadas.tend.mobile`, numeric
  version `0.0.1`, **versionCode 1109**; certificate SHA256
  `32a5c38087a9bfb8a8acd33a1bca1aa2dc112afe9242370dd6ba5c42f1e97987`.
  The required fresh scratch signing key differs from the older APK inherited
  by the read-only emulator, so the first install correctly failed
  `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. That attempt was retained and its exact
  owned process shut down. A new private read-only test instance removed only
  its inherited test package and successfully installed/launched the release
  APK; the original AVD and all physical phones remain untouched. This APK is
  proved for a fresh install, not an in-place update over a differently signed
  existing phone installation.
- A separate local QA flavor was also built and verified, retaining its failed
  first preparation (my 17-character identifier was rejected before build).
  Corrected QA package is `dev.tend.qa.r4c95ba1a20261004`; its local-relay flavor
  is unused after Brian explicitly requested production-relay testing.
- Production relay `GET /health` returns `{"relay":"tend","homes":1}`.
  Invalid-code lookup returns **HTTP 404 / code-unknown**, no credentials sent.
  The actual installed Connections page shows its production `wss://…/hosts`
  link connected and its listener running. Brian then explicitly approved
  pairing the owned test emulator and revoking only that new device after QA.
  **Pairing is pending**: the Mac locked before the next UI read; manual unlock
  was requested. No automatic unlock or alternative route around the lock.

The owned emulator remains at `emulator-5580`, PID **95827**, AVD `tend-phone`,
data under the run's `qa/production-phone/data`. Its owner process/session is
recorded in `qa/production-phone/owner.json`; verify PID/listener/serial/AVD
before every mutation. Its app is at the pairing launcher, not enrolled.
Keep production credentials out of reports. Finish actual production pairing,
phone journey and test-device revocation, then exact owned emulator shutdown.

Delivery file is already copied and hash-verified:
`.cache/release-preflight/alpha67-final-4c95ba1a4-native2/delivery/Tend-alpha67-android-1109.apk`.
The manifest records its source, signature, package, version and fresh-key
limitation. Full release/QA closure and broad CQ audits are not implied.

2026-10-04 — Actual production pairing fails before enrollment:

Brian manually unlocked the Mac after explicitly authorizing production-relay
testing and test-emulator pairing/revocation. The actual installed alpha.67
Connections UI generated a one-use invitation. The verified release APK on the
owned emulator accepted that code through its actual launcher input, reached
the lookup/open step, then displayed **"Tend could not be reached.
Reconnecting…"**. This is a failed production receipt, not a phone-QA pass.

- The same live code's production lookup returned200 with the current home.
  Its home-page route timed out after12seconds without response bytes.
  `apps/mobile/bootstrap/reconnect.js` reads only `home` from lookup;
  `connection-model.js`/`pair-url.js` construct a code-only invitation, whereas
  the actual gateway QR also contains the pinned fingerprint. The launcher
  chooses its sealed path only when that fingerprint is present. Source thus
  identifies a typed-code contract gap independently of the deployment failure.
- A diagnostic using the actual gateway's public fingerprint opened its direct
  sealed route and read health200 in20ms. The production relay sealed route
  timed out at10,012ms; a second diagnostic recorded transport events and timed
  out at10,005ms with no WebSocket-open/message event. Neither diagnostic
  enrolled a device or used a device credential; their sockets closed.
  This isolates the failing production route, but does not prove its exact
  deployed version or root cause. The desktop's away link remained connected.
- Read-only `wrangler deployments list` using the already installed CLI failed:
  existing OAuth refresh returned400, and no noninteractive API token was
  available. No interactive login, new token, temporary account, dependency
  installation or production deployment was attempted. An outdated relay is
  a hypothesis, not a verified finding.
- A separate virtual-camera QR test was proposed asynchronously. No approval
  had arrived at cleanup; no camera permission grant or scan occurred. A PNG
  prepared from the actual live `code.url` using the same QR generator is only
  preparation, not proof that scanning or the release app's sealed path passed.
- Actual gateway status before/after the failed attempt shows **devices[]**.
  There was no new device credential to revoke. The exact emulator process
  PID95827/start-time/private-directory/listener5580/serial/AVD was checked
  before every ADB operation. Its normal `emu kill` succeeded and parent exec
  session84417 joined with exit0. Read-only checks confirm the serial, process
  and listener are absent. The private datadir/evidence remain preserved;
  no physical phone or base AVD was changed.
- Phone Home, Day/Workers, restart persistence, responsive layouts, keyboard,
  and actual post-revocation access refusal remain **unverified** behind this
  failure. Desktop installation/backup, matched source checks and native builds
  remain as recorded above. No production source was changed in this slice.

Evidence root:
`.cache/release-preflight/alpha67-final-4c95ba1a4-native2/qa/production-phone/`:
`pairing-result.{xml,png}`, `final-phone-failure.{xml,png}`,
`gateway-before-scan.json`, `gateway-after-failure.json`, `home-probe.headers`,
`sealed-probe.json`, `sealed-probe-lan.json`,
`sealed-probe-relay-observed.json`, `tend-logcat.log`, and
`wrangler-deployments.log`. Ephemeral invitation contents stay out of reports.
The local verification manifest and handoff record this failure and cleanup;
full release closure remains open. Next work needs approved mobile-source
repair scope and production-relay recovery, followed by fresh owned release-APK
pairing, actual phone QA, and revocation of only its newly enrolled device.

2026-10-04 — Approved QR-only repair in progress:

Brian requested debugging/fixing the production failure, approved Cloudflare
inspection and signed in manually. He then ruled **Only QR for new pairing;
already trusted connections reopen directly**. The native launcher now removes
code entry/lookup and refuses an unpinned home route before any page probe.
It accepts only QRs with a seal fingerprint; old native code handoff opens the
QR camera. The served native React screen offers scanning only and no code
fallback. Existing trusted home/machine selection reopens its exact saved line.
The separate direct LAN browser form remains. Desktop guidance and first-run /
connection docs match. No seal check or relay privacy boundary was weakened.

The preceding idea of code-based pin reuse was not implemented: Brian's QR-only
ruling superseded its red tests. Actual QR-only regressions first failed, then
passed. Focused verification: **64 bootstrap tests / 252 assertions**, **33
pairing/settings tests / 170 assertions**, and the **10-test mobile UI family /
59 assertions** pass; the mobile UI family overlaps the focused React tests.
Full types and dependency/runtime checks pass (1,103 /188 modules). Red receipts
remain in `.cache/production-pairing-*-red-20261004.log` and
`.cache/production-qr-only*-red-20261004.log`; green logs use the QR-only prefix.

Cloudflare's actual overview reports Worker version **97ddae5f** at100%, last
deployed by Wrangler **31 days ago**, with its RELAY Durable Object. The source
editor read timed out and the browser provider then became unavailable. No
remote code/settings/deployment was changed. This verifies deployment age,
not its complete source. CLI authentication remains unavailable. Prepare the
current relay bundle and matched new native artifacts; actual deployment / QR
emulator pairing / revocation still require completion. Earlier failed QA and
built source4c95ba1a4 remain distinct from this new production repair.

Frozen repair **bd2e30c5fa1c6d75907e896263aa7f736f356d5e**: types/dependencies and
both web builds pass; enabled acceptance **78/78**,817 assertions,136.58seconds.
Ordinary retained failed receipt: **11,697 pass /five fail /141 skips /18 todos**,
11,861 cases,768 files,578.2seconds. One failure is the stale optimistic audit
ledger: removal of the two native code/camera fallback messages leaves zero
matches, so its old count2 is now removed. Original audit assertions stay.
The other four are two unchanged hosting cleanup hooks and two unchanged visual
harness build/entry timeouts; no unrelated fixture or bound was changed.

Gate retained failed receipt: **64 pass /three fail /11 skips**,78 cases,269.4s.
One failure explicitly lacks TEND_CHROMIUM; two are browser/cleanup timeouts.
The existing baseline uses the installed Chrome executable. With that configured,
after the competing suites finished, the exact two browser files pass **13/13**
in6.54seconds with unchanged bounds/assertions. Earlier no-path-prefix Bun
invocation matched no .gate files and failed; it remains a non-test receipt.
Hosting/visual diagnostics and a new frozen complete check are still pending.

The fresh immutable preparation `alpha67-qr-bd2e30c5f` is **not built** behind
these failures. Its archive SHA256 is
`cdccfc9fd6e9ea33b7246c5200f762796f4e8295e092206912059c99547fb71e`.
A local-only Wrangler dry run of the current unchanged relay source builds an
82,274-byte Worker; SHA256
`c40cff37e5ddc5add769ae52398e0c2839925ef8332aaecab7c69e909fcae007`.
The review copy/metadata live in `.cache/production-relay-bd2e30c5f/`; the CLI
also wrote original outputs under ignored `apps/relay/.cache/`. No upload
occurred. Preserve existing variables and the existing RELAY Durable Object;
full deployment identity/rollback and actual publication still need completion.

2026-10-04 — Memory recovery, complete QR-only builds and daily install:

Brian confirmed the computer ran out of memory and requested continuation.
The first fc89ef849 full run was interrupted by SIGTERM before its first phase
completed; no native preparation had started and no owned check process remained.
That partial log is preserved. The new runner executes each ordinary shard and
heavy phase sequentially. The ignored build environment caps Cargo/Gradle workers
at2; all22 preservation guards /169 assertions remain green. No source/runtime
rule, assertion, deadline, user root or power setting was changed to pass.

Matched frozen source **fc89ef849ee1ea6769d2bd5fbe58201df92f8dfa** passes:
**11,702 ordinary /zero fail**,141 guards,18 todos,11,861 cases /768 files;
**174 gates /zero fail /11 guards**,2,208 assertions; **78 enabled acceptance /
zero fail /zero skip**,817 assertions; full types,1,103-module boundaries,
188-module runtime ownership and both web builds. Evidence:
`.cache/candidate-fc89ef849-serial-verify-build-20261004.json`, its per-phase logs,
and `.cache/candidate-fc89ef849-verification.json`. The former unrelated timeout
cases passed unchanged in isolation, then the complete serial families passed.
This does not erase the prior failures or prove each earlier timeout's cause.

Fresh native run **alpha67-qr-fc89ef849-serial** signs and source-verifies both
platforms. It freezes5,971 files; archive SHA256
55907f3c30feebc957669d2283c741f88b64e5f476800a205776a04b57eb35d7.
Desktop native SHA256
4d095727701fc23c4fbc53cb76f34233d905860c981fbd2f9ce47d9e4d61b9f1;
APK SHA256 b77e9f8a44595090a61c7d31406bf2e9fb2e1a19a4293f3cec9e706bb44607d7.
The actual signed packaged daemon starts/stops normally with no forced kill,
remaining endpoint or cleanup error; `/private/tmp/tend-packaged-daemon-uxLg5e`.

The already authorized daily-driver install now contains this QR-only repair.
Before normal native quit, the prior alpha.67's240 files and signature were
verified against its new backup under the run's
`qa/daily-driver-backup/Tend-alpha67-before-qr.app`. The old installed directory
also remains `/Applications/.Tend-alpha67-before-qr-fc89ef849-preserved.app`.
The staged inode, all bytes/signatures and alpha.67 identity were checked before
and after swap. New app actually launched and rendered Workers/dev-brian/two
machines; the known naming/session-missing condition existed before/after.
Normal dev-brian startup remains authorized. No direct configuration, real
workflow/goal/ask mutation or denied cutover occurred. The Mac later locked;
manual unlock is pending, with no alternate code-minting route used.

Cloudflare inspection resumed after memory recovery. Its actual deployed Worker
97ddae5f upgrades only /hosts and sends its phone routes to old `core.carry`;
its fetch/class lacks the current pipe upgrade/dispatch. Current worker.ts
already supplies that handler. The local-only82,274byte Worker bundle hash is
c40cff37e5ddc5add769ae52398e0c2839925ef8332aaecab7c69e909fcae007.
Read-only deployed-source evidence and dry-run copy are under
`.cache/production-relay-bd2e30c5f/`. No deployment/editor/settings change occurred.
An explicit publication/normal Wrangler renewal approval question is pending;
inspection-only approval is not treated as deployment permission. Preserve vars,
RELAY namespace and the managed prior version when that approval arrives.

Latest APK is copied/hash-verified at the run's
`delivery/Tend-alpha67-qr-android-1109.apk`; package dev.michiadas.tend.mobile,
versionCode1109, fresh certificate SHA256
36db03864dc849441546c71a2df2cf07092969f07716611e0a7540cbc41842d9.
It needs a fresh install over a differently signed older APK. No physical phone
or new emulator was changed. Production QR pairing/Home/restart/device-revocation
refusal remain unverified behind publication and unlock checkpoints. The earlier
owned VM is stopped/joined; its failed attempt enrolled no QA device. No broad
release/audit closure is claimed. The changed source paths are native bootstrap
index/launcher, scanner regression tests, MobilePairingScreen/native-pairing and
its tests, shared PairingScreen/PhoneSettings and tests, the optimistic audit
ledger, mobile first-run/connections docs, relay README, and this QA/handoff.

2026-10-04 — Production publication approved; normal sign-in renewal pending:

After explaining the two connection failures visually, Brian explicitly said
**"I approve it"** to the exact tested Worker deployment and normal Wrangler
sign-in renewal. This authorization persists; do not ask for publication again.
Existing CLI whoami confirmed its expired credential cannot refresh. A normal
OAuth request restricted to account:read/workers:write (plus the CLI's refresh
scope) started, but browser source-editor reading timed out and reset CUA.
The browser provider became unavailable; opening the official OAuth page through
Codex returned queued because this chat is hidden. The login request timed out
before receiving an authorization code. No Worker upload, settings change or
new credential was completed. Logs retain both outcomes. Human unlock /visible
chat is requested; restart with a fresh OAuth URL when ready, then capture the
existing full version/settings and execute the already approved deployment.
All built/installed sourcefc89ef849 evidence remains valid; actual production
pairing and test-device revocation remain pending. Receipt:
`.cache/production-relay-bd2e30c5f/deployment-approval-20261004.json`.

2026-10-04 — Approved Worker deployed and live pipe verified:

Normal Wrangler renewal completed through official OAuth. Initial generic
workers:write scope lacked deployments access; the CLI's local scope catalogue
identified workers_scripts:write, and renewal replaced the generic scope with
that specific one plus account:read/refresh. No default broad scope set, token
read or direct credential edit was used. The active full version and binding
metadata were captured; a read-only approval-review timeout was retried once
under its explicit timeout allowance and succeeded.

Exact82,274byte Worker hashc40cff37...e007 was uploaded through Wrangler with
no-bundle/keep-vars/strict, buildfc89ef849. New live version
37f9864f-6b9d-4bbb-8c3a-7d69704cd01e; prior
97ddae5f-00b5-41b8-81c2-d1cd72ef1d62 retained for rollback. RELAY namespace
b5d02ad46845466b961d4cae02c86cf2, class, migration and runtime config compare
exactly equal before/after. Only the build-stamp variable was added. Production
health reports1 home; a real pinned sealed line opens and returns daemon health200
in1,148ms, then closes without enrollment. The former page route now returns
installation/QR guidance. Deployment and live-pipe proof are retained separately
from the earlier failed lookup/page/pipe receipts.

The daily driver's UI then showed native board malformed-transfer/React185 and
Settings was unavailable. This is a real maximum-update-depth observation, not
proved corrupt board data. Normal quit/restart restored Settings; no production
source/setting/workflow was changed to hide it. Its cause remains open. Actual
Connections reports new build and hosts/pipe/machine doors; a QA QR was generated
through that UI and rendered using the same QR library into an owned PNG.

The actual release APK is installed on a new owned read-only VM, PID39388,
startSun Oct4 20:35:30 2026, serialemulator-5580, AVDtend-phone,2GiB RAM. Camera
input is the owned imagefile QR, no physical webcam. Runtime ownership checks
precede all ADB operations. The real launcher shows Scan QR code and no typed
input. Android's real camera prompt appeared after Scan. Automatic approval
review rejected granting Only this time because earlier camera permission
remained unapproved; no grant, alternate route or enrollment occurred. An
explicit one-time emulator-camera permission question is pending. The exact
child/parent session61986 remains available for continuation and cleanup.
Actual pairing/Home/restart/revocation refusal remain unverified at this checkpoint.
Evidence lives under the QR serial build's `qa/production-phone/`; updated
verification manifest records publication success and the separate camera block.

2026-10-04 — Native QR decoder diagnosis and approved repair:

The relay deployment and sealed probe below remain successful. Brian explicitly
approved **Only this time** camera permission; it was granted in the disposable
emulator. The earlier pending-permission checkpoint is superseded.

Real native scanning isolated two problems. The software renderer produced a
black preview. A fresh private copy using `-gpu host` displays the complete
synthetic QR through the actual scanner. The imagefile fixture also needed
white space and an adjusted horizontal position; preserved camera controls
prove the whole QR is visible. Neither attempt enrolled a device.

The scanner cannot decode because its unbundled Google Play barcode module is
unavailable. Host startup logs show `Waiting for the barcode module`, missing
`com.android.vending` module service, `Unable to bind to Phonesky`, and
`DynamicModuleDownloader: Zapp module request failed`. This proves the failure
in this Google APIs emulator; physical phone behavior is not claimed.

Brian approved changing **tooling/build/mobile-project.ts** and its test, and
fetching Google's official **com.google.mlkit:barcode-scanning:17.3.0** plus
required Maven dependencies into an isolated build cache. The generated Android
project now selects that bundled decoder and excludes the unbundled Play Services
variant. Staged regression failed before (13 pass/1 fail), passes after
(14 pass/0 fail/58 assertions), and the applied source test also passes.
No dependency download or rebuilt APK is claimed yet. No comments/suppressions
were added. Desktop/relay application source is unchanged.

Both owned VMs (39388 and 6983) were shut down through checked `emu kill` and
parents61986/73160 joined. PID, serial and port5580 are absent. All data/logs
remain. Public gateway status still lists zero devices, so none needed revoking.
Diagnostic receipt: QR serial build `qa/scanner-diagnosis-20261004.json`;
host logs/screenshots: `qa/production-phone-host/`; proposed/regression records:
`.cache/android-bundled-scanner-review/`.

Next: freeze the approved source, scoped Maven fetch, source-verified Android
release rebuild, fresh owned host-renderer VM, real QR pairing/Home/restart,
revoke only the newly enrolled device, verify refusal, stop/join. Keep memory
workers capped and all historical failures. Original broader stops still apply.

2026-10-04 — The first decoder verification freeze c3a61058f passed core3,692,
stations781 and machines before one UI test failed: the existing native Android
patch integration uses a valid minimal Gradle script with no dependencies block.
The new patch incorrectly required that block. Corrected within the two approved
tooling files: create a dependencies block when absent; retain unique insertion
for an existing block and reject ambiguity. No additional fixture edit or scope
exception was needed. Both template and actual patch-CLI integration tests pass
**20 tests /86 assertions**. Failed serial receipt/logs remain under
`.cache/candidate-bundled-c3a61058f-serial-*`; no native preparation/download/build
had started. New source freeze and continuation verification follow.

2026-10-04 — Decoder build integration correction: 3587155a7 passed UI2,957,
examples3,407, gate174/11 guards, acceptance78, types/dependencies and both web
builds. Native preparation and the explicitly approved isolated Google Maven
fetch succeeded (65 required artifacts,20,752,922bytes; hashes preserved).
Rust compiled successfully, but R8 refused missing public BarcodeScanner/API
classes. No APK was produced/installed. The bundled17.3.0 AAR supplies the local
module/model and officially depends on play-services-mlkit-barcode-scanning18.3.1
for its public API; excluding that artifact was incorrect. Direct inspection of
the downloaded POM and classes.jar proves this. The correction retains Google's
complete graph and adds only the pinned bundled model. No missing-class keep
rule/suppression or dependency cache modification hides the failure. Both
approved test files pass20/86 again. Old source/build/error receipts remain.
Final rebuild uses a fresh preserved root, copied approved dependency artifacts,
and offline native build. It retains completed unaffected checks and reruns the
changed tooling tests/types and actual release build. Native QR QA remains pending.
## Latest native checkpoint — scanner fixed, mobile TLS fix awaits path approval

**Application source1a8f18b76 built and source/signature-verified successfully.**
The APK contains three official local model assets and the ARM64 libbarhopper
engine, all byte-identical to Google's17.3.0 artifact, and its local module
registry descriptor. Delivery: `.cache/release-preflight/alpha67-bundled-1a8f18b76/delivery/Tend-alpha67-android-bundled-1109.apk`.
APK SHA256c0b29fc90101e1b4d0c70acfe80d98e94b21b0cdc5e3732825d83f5d55251638;
fresh certificatee4cea2b9679733ab27762e37b2fb05e211db8170d1132631e2cf2034abc740de;
source archive da1abf5d8f8223f361353fbf985ac10af9d3b09f0bc01c1ca7f94f5d3e14aa8f,
5,971 files. Android build is fully offline using the copied approved Maven cache.
Both corrected build tests20/86 and types pass at this source; prior complete
UI/examples/gates174/acceptance78/deps/web pass at3587155a7 remain documented,
with unaffected core/stations/machines passes atc3a61058f. Old failures stay failed.

**Actual native QR decoding PASSES on first launch without Play Store.** New
code was minted through live desktop Connections; a fresh private host-renderer
VM (97158,emulator-5580,startSun Oct4 21:47:26 2026) installed this exact APK.
Approved Only this time camera access was granted. Its native scanner selected
local barcode module10000 and decoded the real invitation immediately.

**Pairing still fails before enrollment:** native TLS panics inside rustls0.23.43
with no CryptoProvider, leaving Connecting pending. The actual Android dependency
feature graph enables only std, with neither ring nor aws-lc. Existing plain-ws
Rust tests and the TypeScript production seal probe do not exercise this native
HTTPS path. No QA device enrolled. Exact VM was stopped with guarded emu kill,
parent31517 joined, and PID/serial/port absent. All native logs/screenshots and
public device-status records remain under this build's `qa/production-phone/`.

A concrete **mobile-only** dependency fix is staged under
`.cache/rustls-provider-review/`: add cached rustls0.23 with ring/std/tls12 to the
Android/iOS dependency section of **native/tend-shell/Cargo.toml**, and one existing
rustls reference in **Cargo.lock**. No version changes/downloads or verification
bypass. Same-version0.23.43 scratch probe reproduces the panic before, then passes
normal TLS certificate validation and real production WebSocket upgrade with ring;
it closes without enrollment. Proposed feature graph proves mobile now has ring.
Tracked native files are unchanged. Async question requests Brian's path approval
under AGENTS; await explicit reply before applying. Original desktop/mirror/MCP/
real-station/configuration/power boundaries remain, and no new desktop install or
relay publication is needed for this mobile-only dependency change.

Next after approval: apply the two native files, appropriate Cargo/target feature
verification and source-verified APK rebuild, then actual QR/Home/restart QA,
revoke only the newly enrolled device, verify refusal, stop/join owned VM. If no
approval arrives, preserve the staged diff and truthful failure rather than
claiming pairing/restart/revocation succeeded.

## Current publication work — approved mobile TLS fix (2026-10-04)

Brian's **"commit and push to main"** followed the prepared native TLS fix and
path-approval checkpoint. This authorizes applying and publishing that concrete
mobile-only repair. Native Cargo.toml adds cached rustls0.23 ring/std/tls12 under
Android/iOS dependencies; Cargo.lock adds only its existing rustls reference.
No package versions or dependency downloads changed. Applied Android feature
graph now selects ring; the same-version live TLS regression probe already
proved the before panic and after certificate-verified production upgrade.
No certificate/fingerprint bypass and no new lexical comments/suppressions.

Remote main was freshly fetched at093d33f43801572167515b9329d971e8585ab31f,
already an ancestor of the118-commit release branch. No rebase is needed. Local
main1869132a belongs to separate work and will not be overwritten or published.
Push will be a normal fast-forward of this release branch's HEAD to origin/main,
with no force. The clean main checkout's other branch/untracked work is untouched.
No PR511/dirty-machine/mirror/station/configuration/power stop is revoked.

Next: full Cargo checks using a short private temp root and bounded workers,
source/signature-verified Android rebuild, actual native production QR/Home/
restart QA, exact test-device revocation/refusal, owned VM shutdown/join, then
publish the final committed checkpoint to main. Earlier scanner success and TLS
failure below remain historical; full pairing is not yet claimed.

## Latest main publication checkpoint — native production pairing verified (2026-10-04)

**The concrete mobile TLS repair is committed at63acfe780** after Brian's
"commit and push to main" instruction. It enables the cached ring/std/tls12
provider only for Android/iOS and adds one existing rustls lockfile reference;
no package version/download or certificate/fingerprint bypass. The affected
Android build tests pass20/86; full Cargo passes238 tests/zero failures/3 ignores
using a short private root and two workers. APK full offline build, frozen source
and signature verification pass. All earlier failed/interrupted receipts remain.

**Actual release-APK production QR pairing, restart persistence, revocation and
access refusal now PASS.** The real desktop UI minted the QR; the native scanner
used its bundled model and the standard TLS path, then reached Home over the
production away link. One new Android device was enrolled. Force-stop/relaunch
reopened Home without rescan or storage seeding, reusing exactly that same grant.
Desktop Connections revoked only that QA device; the original empty device list
is restored and the APK says "This device is no longer paired." Exact VM64078 /
emulator-5580 was normally stopped and parent52180 joined; PID/serial/port5580
are absent. All data/logs/screenshots remain; no real workflow was prompted or
mutated and no other device or physical phone was touched.

**Remaining observed UI gap:** the post-revocation remote page displays the
browser code-entry form. Native scan-only adapter behavior on that served origin
remains open. Home observed local Tunnels; remote Day/Workers phone views and the
broader REL-16 integrated QA/audits are not claimed complete. Earlier Desktop
React185 observation remains unproved/open. Publication does not waive original
MCP511, dirty-machine, mirror/station/configuration/real-asks/power stops.

Verified delivery:
`.cache/release-preflight/alpha67-tls-63acfe780/delivery/Tend-alpha67-android-tls-1109.apk`.
APK SHA256 9edc7479f396b541ea30afad7439cc5f7686bf27318a588c6464ef5a8a29cc8b;
source archive SHA256 011a3d5e5df4b681b5bb9e05a21b7a9f63addb79f7781f5491c6c177e4700536,5971 files;
fresh certificate SHA256 73f78fd330a13ffde67626f7770561c25bbf03d3e3985fec0dfbcb13bda4b122.
Fresh scratch signer differs from previous phone installs; no in-place upgrade
claim. QA receipt/screenshots:
`<build root>/qa/production-phone/qa-result.json`; model byte proof:
`<build root>/qa/bundled-decoder-proof.json`; build/tests:
`.cache/candidate-tls-63acfe780-serial-verify-build-20261004.json`.
Earlier unaffected TS/gates/acceptance/types/web receipts retain their exact
source identities; no failed receipt is relabeled green.

Remote main093d33f43 was freshly fetched and is an ancestor of this release
branch. Final record-only commit and normal HEAD:main push are explicitly
approved; no force/tags or unrelated local main1869132a changes will be sent.
The main publication result is confirmed from the remote after push.

## Integrated alpha.68 build checkpoint — 2026-10-05

PR511 is MERGED as8113c6cc5 after rebase/review. Two red/green regressions fixed
its unauthenticated catalogue-change feed and uncancelled refresh retirement;
225 affected tests,3702 core tests, full types/deps passed; scoped lexical review
removed20 narration comments and retained18 contracts, with zero flags.

Isolated phone subagent commit930ba723 was integrated as975ce4168. It proved that
daily-driver daemon67657 still mapped the preserved pre-QR same-version alpha67
bundle. Current UI was already scan-only. The repair adds a native revocation
regression and advances wire/Cargo/Tauri toalpha68/mobile counters1110 so normal
startup replaces that stale daemon. Combined checks pass:11714 ordinary/zero
fail,174 gates/11 guards,78 acceptance/zero skips, full types/deps/web builds.
The first sandbox-only targeted attempt failed EPERM on its isolated Unix socket;
reviewed execution passes. Both receipts are retained.

Full desktop build then correctly refused Linux daemon8389282bytes,674 over its
unchanged8MiB cap. A packaging optimization preserves all asset bytes and small
asset encoding but selects a Brotli window covering assets larger than4MiB,
capped24. The real4.8MiB asset uses window23, giving daemon8365014bytes in the
measured scratch build. A deterministic distant-repeat regression failed before
(equal131529bytes) and passes after; exact decoding and small-byte compatibility
are asserted. No size guard/decoder/auth check is relaxed. Failed native run:
`.cache/release-preflight/alpha68-integrated-975ce4168/`; analysis/red-green logs
remain in.cache. New source/fresh build run is required; no alpha68 install/QA
or main publication is claimed yet. Existing alpha67 backups/live state remain.

Next: fresh source-verified native desktop/Android builds, backed-up normal
alpha68 install/startup, verify actual daemon executable and health build68,
then production native QR/Home/restart/revoke and QR-only revoked screen/scanner
handoff, exact test grant removal/VM stop, final main push. The isolated agent
worktree is /Users/brianmeier/.codex/worktrees/phone-revocation-qr/tend; it did no
heavy build, install or user-state mutation. Prior approvals and all unrelated
binding stops remain. Heavy checks/builds stay serial with2 workers.

## Alpha.68 final artifacts verified; native UI QA awaiting unlock — 2026-10-05

Frozen implementation source6888407306393d8e5bd9c629e3fbae6b9354a7e5 now has
successful full desktop and Android builds in the fresh immutable run
`.cache/release-preflight/alpha68-final-688840730/`. The unchanged Linux daemon
budget is met at8365014bytes. All133 embedded assets decode;119 shared unchanged
assets, including the large-window asset, byte-match Android's rebuilt web dist.
The two HTML entry points and12 hashed platform-build assets are not claimed as
cross-platform byte matches. The isolated packaged daemon startup/shutdown probe
passes without forced kill, leftover endpoints, or cleanup errors.

Android package dev.michiadas.tend.mobile has versionCode1110, verified signature,
APK SHA2565afb16d18774dce7154e9ad52b59fbf47cba424a75378d90f214daccefc0d3ee.
Official model assets/native decoder bytes and local module descriptors are
verified in the APK. Delivery is
`<run>/delivery/Tend-alpha68-android-1110.apk`; its manifest records source archive
80f19241d1fb13022192ad298da65d5c848f6c28626592951e7fb8bd3880a2f4 (5976files),
and scratch certificate34f23147fe2ec86a988eaa09760d480210baadc3bac2425dc0552e26e9517465.
Physical phone is untouched; no in-place update over another signer is claimed.

The existing alpha67 app has a signature/file-inventory verified backup at
`<run>/qa/daily-driver-backup/Tend-alpha67-before-alpha68.app`. Alpha68 is staged at
`/Applications/.Tend-alpha68-688840730-stage.app` but NOT swapped or launched.
CUA reports the Mac locked. Brian has been asked to unlock manually; no unlock,
backend invitation mint, daily-driver config change, or emulator launch occurred.
Normal UI quit/swap/launch, actual daemon identity proof, production native QR/
restart/revoke/QR-only scanner handoff, exact cleanup and final main push remain.
Fresh origin/main8113c6cc5 is an ancestor; only UI975ce4168 and compression688840730
implementation commits remain unpublished. PR511 is already merged. No unrelated
binding stop or broad audit/QA gap is waived. Full build receipt is
`.cache/candidate-alpha68-688840730-serial-verify-build-20261004.json`.

## Alpha.68 installed; scoped native revocation QA verified — 2026-10-05

Implementation source688840730 is installed asalpha68 after signature/inventory
verification and backup. The actual socket-owning daemon PID81916 maps
`/Applications/Tend.app/Contents/MacOS/tend-daemon`, matches the new bundle hash,
and reports health buildalpha68; stale daemon67657 is gone. Normal dev-brian
startup initially requested interactive SSH reauthentication, then automatically
reconnected. Existing stations are visible; pre-existing Worker arrival failure
remains. Brian's existing Day pane was restored after Connections QA.

**The post-revocation code-entry issue is verified fixed.** The exact signed
original APK (installed hash5afb16d18774dce7154e9ad52b59fbf47cba424a75378d90f214daccefc0d3ee)
used the real desktop UI invitation, bundled native decoder and standard sealed
TLS path to reach Home over production away. One QA device
7d68c7a2-6516-481f-8a67-ecf47e196f71 was paired. Cold force-stop/relaunch reopened
Home without scan/storage seeding, with the identical id/pairedAt and away link.
Desktop UI revoked only that QA grant. The phone then showed “This device is no
longer paired.” with QR instruction/Scan button and no EditText. Scan handed off
to the actual native camera/Cancel view; its consumed QR was refused without
reenrollment. The empty pre-QA device baseline is restored. Exact VM6868 /serial
emulator-5580 was normally stopped, parent52273 joined, PID/serial/port5580 absent.
No physical phone, real request, workflow, mirror or station cutover was mutated.

**Open finding — first fresh install camera startup.** Two fresh original-release
emulator starts showed “The camera could not scan” before Android's permission
prompt. A normal cold app relaunch recovered; the complete native flow above
passes after that recovery. This first-launch failure is NOT claimed fixed or
relabeled passed. The isolated agent compared workingalpha67/finalalpha68:
Java DEX/scanner/permission methods, launcher and generated capabilities match;
fresh native library identity68 is proved. Private logger/event/command-name
copies with unchanged Rust/permissions exposed successful QR decoding/sealed
navigation and an expired-code refusal, with no diagnostic grant. They were NOT
used for the final successful release run. Diagnostic VM89870 was stopped/joined
and evidence renamed intact to`<run>/qa/production-phone-diagnostics-preserved/`.
Original source/signatures/artifacts remain unchanged. Cause of first-start
failure remains unconfirmed; broader phone Day/Workers views and REL-16 audits
are still open. No dependency download, permission broadening, configuration or
power workaround was used. One-time emulator camera access was the existing
human-approved synthetic-image scope.

Receipts/screenshots: `<run>/qa/production-phone/qa-result.json`,
`revoked-screen.{xml,png}`,`revoked-native-scanner.png`,
`revoked-native-handoff.{xml,png}`,`installed-release-proof.json`,
`<run>/qa/running-daemon-proof.json`,`<run>/qa/daily-driver-install.json`.
`<run>` is `.cache/release-preflight/alpha68-final-688840730`.
Delivery and its source/signature/QA manifest:
`<run>/delivery/Tend-alpha68-android-1110.apk`, `manifest.json`.

Changed release paths: `apps/mobile/web/src/PairedRoot.test.tsx`,
`packages/protocol/src/wire-vocabulary.ts`,
`native/tend-shell/Cargo.toml`, `native/tend-shell/Cargo.lock`,
`native/tend-shell/tauri.conf.json`, `native/tend-shell/tauri.android.conf.json`,
`native/tend-shell/tauri.ios.conf.json`,
`tooling/build/embedded-phone-app.ts`, `tooling/build/embedded-phone-app.test.ts`,
`tmp/handoff-followups-release.md`,
`backlog/releases/issues/16-followups-integration-qa.md`.
The UI regression/version identity and lossless compression commits are975ce4168
and688840730 respectively. PR511 was rebased/reviewed/fixed and merged8113c6cc5.
11714 ordinary tests,174 gates and78 acceptance tests pass at the integrated UI
source; final compression change has16 affected tests/80 assertions, full types,
full native builds/signatures/startup proof. Original8MiB daemon budget is intact.
No test/receipt/audit limit has been relaxed. Source/build identities and all
failed attempts are retained separately. Final record-only commit and normal
HEAD:refs/heads/main push are authorized; no force/tags/unrelated local-main work.
Publication outcome will be verified from the remote immediately after push.

## Station activation fault lifetime repair — alpha.69 candidate, 2026-10-05

The live station check applied both ready updates through Tend's UI and proved
all12 station rows have no pending source version. Both daemon68 health identities
are ready and the remote artifact generation matches the installed bundle.
All8 configured station trees match the authoritative setup repository across
1920 code files; no setup repository, credentials, configuration or mirror was
edited/published. All8 authored view bundles serve HTTP200 at their active
fingerprints;4 hosted stations use Tend's normal default surface.

Workers still displays a historical arrival error even though its current source
settles arrivals without naming. The isolated real-host regression proves the
previous activation's arrival failure survives replacement/restart. The generic
repair clears only loop/arrival runtime conditions when a new activation is
committed; a view-only refresh retains the existing activation's error. New
handler failures still narrate, successful arrivals clear them, and late retired
callbacks remain fenced. No workflow names, message parsing, user data cleanup,
new API, process policy or source-source replacement is introduced.

Red evidence:2 expected failures/1 view-only control pass. Green:4 regressions /
15 assertions, affected full suites198 pass/0fail/943 assertions. Full types pass.
Full core/station/machine shards5353 pass/0fail,136 guarded skips/18 existing todos.
Boundary/runtime checks pass. Receipt folder is the private ignored
`.cache/stations-latest-audit-20261005/`; failed/interrupted checks are preserved.
Version advances toalpha69/mobile counter1111 so actual daemon startup takes the
changed implementation. Fresh source-frozen native builds, backup and install,
remote generation and all-station health verification are still pending.

The operator also requested devbox debugging and then explicitly approved resting
33 idle Claude sessions while preserving the Day assistant. Global memory
exhaustion was confirmed in kernel logs; a development server inside the Tend
service group was killed. The VM was subsequently rebooted by the operator.
32 supported rest operations are verified, all32 records remain, and the
33rd session changed epoch and was verified in the archive; an earlier rest
reply was unconfirmed, so no further operation was sent after that change.
The archive cause is not established.
Day assistant remains running. Tend group memory fell from15.2GiB to2.7GiB;
available VM memory is21GiB and swap is effectively empty. Raw guest logs, cloud
identities, user session lists and source metadata remain private under.cache;
none are copied into this Git history. No VM resize/reset, arbitrary process kill,
private-key/config read, power or policy edit was performed by this agent.

## Alpha.69 installed; all-station health and memory recovery verified — 2026-10-05

Frozen implementation source `0cd8f591c2a3daa6112ecf95cfce85d46612f6e7`
is installed as `0.0.1-alpha.69` after signature and file-inventory verification.
The previous daily-driver bundle is backed up at
`.cache/release-preflight/alpha69-stations-0cd8f591c/qa/daily-driver-backup/Tend-alpha68-before-alpha69.app`.
Normal app startup updated dev-brian. The actual local daemon executable matches
the installed bundle; the remote health build and artifact generation match its
packaged Linux artifacts. Both daemons report ready.

All 12 stations are active: one local and 11 on dev-brian. No station has a
pending source update or runtime fault. Workers' historical arrival failure is
gone after activation replacement. The eight configured source trees match
1,920 authoritative code files; their eight authored view bundles return HTTP
200 at the active fingerprints. Four hosted stations use the normal default
surface. Tend's Machines UI confirms all stations active, and the existing Pull
Requests pane was restored afterward. These are runtime/source/view checks;
business workflow side effects were not manufactured for this QA.

Fresh post-restart memory check at 14:45 UTC: 31 GiB RAM, 10 GiB used, 21 GiB
available, 56 KiB swap used, and load averages 0.28/0.45/0.64. Tend's service
group uses 1,659,527,168 bytes (about 1.55 GiB), zero swap, and has no automatic
restarts. The earlier global OOM exhausted RAM and swap; resident agents, tool
processes, and the killed development server in Tend's group contributed.
The daemon itself had been roughly 0.5 GiB. The operator's reboot and approved
session rests relieved the pressure; resuming many concurrent workloads can
recreate it. All 32 confirmed rested sessions retain their records and stayed
rested through this upgrade. The 33rd session's earlier reply was unconfirmed;
it changed epoch and was found archived, so no further operation was sent.
Its archive cause remains unknown. The protected Day assistant is running.

Verification at the frozen implementation: 11,718 ordinary tests pass, zero
failures, 141 guarded skips and 18 existing todos; 174 gates pass with 11 guarded
skips; all 78 acceptance tests pass. Types, dependency boundaries and runtime
checks pass. Full desktop and Android builds, signatures, source/version checks
and isolated packaged-daemon startup/shutdown pass. Android counter is 1111;
the signed delivery APK is in the same run's `delivery/` directory. Alpha.69
phone production QA was not repeated; the earlier first-install camera finding,
broader workflow QA and unrelated audit allowances remain open.

Final live receipts are `qa/station-maintenance-result.json`,
`qa/running-daemon-proof.json` and `qa/daily-driver-install.json` under
`.cache/release-preflight/alpha69-stations-0cd8f591c/`. Build/check receipts and
failed attempts remain separate and ignored. This final record changes only
this ledger and `tmp/handoff-followups-release.md`.
Next is the already authorized normal main push and exact remote-HEAD check.
