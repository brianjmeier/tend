# Rebuild progress — plain terms

Updated 2026-08-12, native Tend cutover and installed-app E2E pass.
The law is
`docs/rebuild-plan.md` (NINE verbs since amendment 01). The ticket
ledger is `issues/` here; every resolved ticket carries an `## Answer`
with its decisions. Gate reports: `gate-arc-a.md`, `gate-arc-b.md`.

Current operating rule: one primary Claude Code builder receives
`.scratch/workers-collaboration/plan.md`, implements its serial arcs test-first,
and simplifies/reviews between arcs. Codex independently reviews the finished
diff and evidence afterward. Do not push. Beehive remains strictly read-only
migration history and never a Tend runtime dependency.

## Current migration work (2026-08-11)

**Superseded design note.** The first map correctly identified the devbox and
Pi launch constraints, but incorrectly proposed a permanent Beehive-reading
context. Brian rejected that boundary: Tend replaces Beehive rather than
presenting it. The uninstalled reader/controller/view are being removed; none
of that work reached the live contexts directory.

The real devbox is the SSH alias `dev-brian`. Brian's normal entrypoint is his
global `work` script: autossh through gcloud IAP, login-shell reconnect,
`nix develop`, then attach/create a default Zellij session. The current
Beehive catalog has one `ai-sharing` workspace and eight Theo-monorepo
workspaces.

The corrected boundary is a one-time importer plus native contexts. A frozen
manifest records only current workspace identity, repository/branch, and the
newest Pi session id/name. It creates Tend-owned shallow clones and forks the
saved Pi conversations into them. Steady-state context code knows nothing
about Beehive. The nine old directories and all Pi history remain untouched as
rollback. The corrected contract is `docs/devbox-tend-cutover.md`.

Pi's implementation confirms that `--continue` is cwd-scoped and
`--fork <session-id>` copies history into the target cwd. Read-only devbox
inspection found a resolvable newest Pi history for all nine current
workspaces. Eight legacy checkouts still have `.git`; `workspaces` no longer
does. `ai-sharing/main` has 47 tracked changes and `comments-bugs` has 3, so
the importer must never imply that moving conversation history also moved
uncommitted code. Those directories remain recovery sources.

The shipped Tend examples only partially implement the desired isolation: PR
Reviewers uses a partial clone, while Workers launches `pi` with no clone at
all. The native Workers port therefore owns shallow, partial clones and admits
at most ten live delegated workers. Imported conversations remain visible but
do not consume that delegation capacity.

The disposable smoke-test configuration will not be migrated. The clean
portfolio is Shells, Workers, Planner, PR Babysitters, and PR Reviewers. There
is no Beehive or compatibility context. Pi keeps native/pi-subagent behavior
as the default and adds explicit Tend orchestration; model routing remains a
separate concern. In Tend mode, agents delegate only through current-context
Tend commands, with no silent Pi-subagent fallback and no public-interface
widening.

**Active goal — reversible Pi profile + native Tend cutover: COMPLETE.** The
source lives in Brian's `ai-sharing/brian-setup`. Pi has a separate
`native|tend` workflow flag, environment route, and slash command; native
returns no prompt override, while Tend appends `AGENTS.tend.md`, forbids
Pi-subagent fallback, and uses current-context Tend commands. Model routing is
untouched. The bootstrap has dedicated Pi and Tend profiles.

The native source portfolio is now complete:

- **Shells** opens a devbox login shell in Tend's private Zellij universe.
- **Workers** admits ten live delegated sessions and excludes migrated
  conversations from that capacity.
- **Planner**, **PR Reviewers**, and **PR Babysitters** open visible Pi
  sessions in Tend-owned clones and reuse Brian's installed Pi skills instead
  of duplicating external integrations.
- One shared managed-workspace seam validates private ownership, containment,
  repository/branch input, origin, metadata, atomic publication, and exact
  shallow/partial clone argv. One shared devbox launcher reconstructs Tend's
  Pi adapter handshake inside Nix and returns to a normal resting shell.
- The frozen nine-conversation importer preflights every destination, forks
  through Workers, moves the two specialist conversations, and can repair
  placement without duplicating sessions. It contains no Beehive path or
  message body.

The specialist arc's red-green-refactor and simplification gate are complete.
Repeated clone/launch wiring was collapsed behind a context-neutral
`startDevboxSpecialist` seam while the lower session seam remains directly
testable. Current personal-setup evidence: 28 focused Bun tests pass (85
expectations), the strict personal-context TypeScript project passes,
`diff --check` passes, all five context and view bundles build, and every exact
transfer reconstruction builds again. Fable could not perform the requested
independent pass because the Claude CLI is logged out; local architecture
review found no reason to widen Tend's public interface.

Live install exposed one core sharp edge before migration: the bootstrap's
default link mode creates context-directory symlinks, but top-level discovery
ignored them even though amendment 02 permits symlinks throughout authored
contexts. The TDD regression reproduced the empty live canvas, then a minimal
discovery change admitted only symlinks whose resolved target is a directory;
dangling/cyclic links remain skipped and unexpected inspection failures remain
loud. Exact and adjacent tests went red → green.

The Pi overlay and five context links are now installed. The disposable old
Shells directory and old `/Applications/Tend.app` bundle were removed exactly;
the freshly built 0.1.8 app is installed, signature-valid, and its native and
daemon binaries hash-identically to the reviewed build. Post-fix evidence:
1,309 Bun pass / 5 intentional skip / 0 fail, all three TypeScript projects
clean, 72 Cargo pass / 0 fail, and the signed production bundle built.

The replacement daemon then loaded the linked source successfully: the local
canvas reached revision 123 with exactly `planner`, `pr-babysitters`,
`pr-reviewers`, `shells`, and `workers`; every context had
`pendingVersion: null`, `frame: null`, and zero sessions before migration. The
fourteen specifically enumerated obsolete Tend backup bundles have also been
removed. A fresh `/Applications` inventory now contains only
`/Applications/Tend.app`; no wildcard or broad deletion was used, and the
removed backup bundles are not recoverable from that directory.

The one-time importer has now completed: nine saved Pi histories are native
Tend records (seven Workers, one PR Reviewer, one PR Babysitter), with no
Beehive path or message body retained. An interrupted response exposed the
intended ambiguous-transport case: the remote fork had committed while the
local reading daemon returned HTTP 500. The importer now retries a bounded
number of times with the exact same stable invocation id, so the daemon's
stored answer makes replay idempotent instead of cloning or forking twice.
The regression is pinned and the focused migration suite passes 5/5. Beehive
remains untouched.

The first real Shell attachment then exposed an architectural SSH defect,
not a context-specific patch: Tend requested an interactive remote Zellij
attach through an SSH explicit command without allocating a remote PTY.
Zellij therefore failed at raw-mode setup and the window disappeared. A TDD
regression now pins `ssh -tt` at the single `SshConnection.wrapAttach` seam;
the same argv rendered a normal remote prompt, and no public interface changed.
The production app was rebuilt, installed, signature-checked, and restarted
with a fresh daemon that reprovisioned the five contexts and restored all nine
migrated records.

The devbox then received the smallest reversible Pi-profile install: one
owner-private `AGENTS.tend.md`, one directory-packaged `workflow-profile`
extension, and exact symlinks from the existing Pi home. Pi auto-loads every
top-level TypeScript extension file, so the initial split helper layout was
wrong: the helper was interpreted as an extension factory. The source and
install now use `workflow-profile/{index.ts,config.ts}`, preserving native Pi
byte-for-byte while `pi --workflow-profile tend` explicitly appends the Tend
orchestration contract. The real devbox loader advertises the flag and starts
without an extension error.

Installed-app Computer Use has now proved the fixed remote Shell in its normal
resting state, the full-screen default and shrink-to-floating behavior, and a
migrated Pi conversation with its original transcript/history still present
and live in a Tend-owned checkout. A disposable four-context workflow
(`Intake -> Inspect -> Prove -> Done`) launched one Terra/medium coordinator
and three visible Terra/medium peers without Pi subagents. The first run
exposed a real adapter ordering race: a context command returned before Pi's
scoped tool surface had caught up with the committed move.

The adapter regression is pinned at the one process-adapter seam. After a
successful context command, the Pi tool call now awaits one forced scoped-tool
refresh before returning to the model. Direct verbs such as draw and kill stay
off that path, avoiding unnecessary discovery and avoiding rediscovery after
credential retirement. The focused adapter suite is 11/11 green. The rebuilt
and installed 0.1.8 app carries the exact reviewed adapter bytes.

Current verification evidence is **1,310 Bun pass / 5 intentional skip / 0
fail**, all three Tend TypeScript projects clean, the strict personal-context
TypeScript project clean, **28 personal migration/profile/context tests pass**,
72 Cargo pass / 0 fail from the unchanged Rust shell, and clean diff checks in
both repositories. The final reuse/quality/efficiency simplification pass found
no worthwhile widening or refactor: the command barrier belongs at the single
adapter execution seam, `ssh -tt` belongs at the single remote attachment seam,
and link resolution belongs at discovery.

The final installed-app replay is now green. All three fresh peers traversed
`Intake -> Inspect -> Prove -> Done`; no peer remained in an intermediate
context. The coordinator terminal showed Terra/medium and Pi's own idle-agent
status, proving ordinary visible Tend sessions rather than Pi subagents. All
five native context views rendered their personal copy. A revived migrated
conversation retained its transcript and compaction state. From that native
Workers session, the current delegate command created one visible worker in a
Tend-owned shallow `ai-sharing` clone; after an operator `GO`, Terra/medium
reported the checkout's `main` branch and stopped. Workers returned to its
seven migrated records and zero live delegated workers.

The four workflow sessions, delegated worker record, four temporary context
links, local temporary workflow/build trees, and the two exact remote
Tend-owned disposable workspace roots were then removed. The canvas retired
every E2E context while preserving the native portfolio and migrated records.

Shutdown is complete and triple-verified. The exact remote daemon PID stopped
before disconnect; the installed Tend app reports `isRunning: false`; no local
`tend-daemon` process or Unix socket remains; and `dev-brian` reports
`TERMINATED` after the requested `gcloud compute instances stop`. The local
daemon did not exit after `TERM` and required an exact-PID `KILL`; this is a
lifecycle sharp edge to revisit, not an acceptance gap in the tested flows.
Beehive remains untouched throughout, and no push was made.

## How to continue (Brian's operating rule for the next session)

Do not spawn subagents unless Brian asks for them. Keep goals scoped to
one arc, use test-first evidence, and run an explicit simplification plus
review gate between arcs. Fable reviews use separate Claude Code sessions
when requested; its CLI currently needs Brian to log in again before the
website and board sessions.

## Done

**Arc A — the walking skeleton** (tickets 01–06). The daemon is real:
one state document with one serialized writer (accept = on disk); the
wire (health, the canvas stream, `POST /v1/rpc/<name>` with stored
invocation answers, bounded to the 512 newest); `defineContext` + the
`tend` handle; discovery/build/hot-reload hosting (a failed reload
keeps the last good version and says so on the frame; a never-built
directory shows as a `dir:<name>` region); loops with backoff that
never overlap. The renderer decodes the new snapshot strictly (draws
opaque). Proven end to end: a context file on disk → real daemon →
unix socket → the renderer's own decoder.

**Arc B — sessions** (tickets 07–11). `tend/terminals` ships zellij
(salvaged: corpse-clearing kill, 0.44.1 version gate, private socket
dir) and tmux (fresh, private `-L tend-<uid>` socket). Sessions
spawn/kill/revive with the credential (TEND_SOCKET +
TEND_SESSION_TOKEN) injected at the terminal and never recorded; an
alive poll keeps the facts honest; commands work whole (the §6 schema
language, validated before run, live `commands.<ctx>.<cmd>` routes);
move is ownership-only between like homes and arrivals greet after the
commit; take-over asks the daemon for the attach argv and the Rust
shell runs exactly that — no terminal is named anywhere outside
`tend/terminals`. Real-tmux smoke passed over the raw wire.

**Amendment 01 (approved)**: archive / restore / rename are verbs 7–9.
Archive shelves the whole record (document's `archived` list, terminal
session killed); restore returns it revivable; rename validates like
spawn. `sessions.archived` feeds the Session-history drawer. Kill's
icon is a lucide X; the box stays archive; the pencil is rename; reply
stays dead.

**Brian's standing UI ruling**: the UI does NOT change — 0.1.7's face
is the contract (screenshot in the session; title-click = take-over,
icon rows, drag-to-move, the old chrome). Only the architecture under
it changed.

**Both gates ran** (simplify + review, Fable 5): arc A fixed 8 review
findings, arc B fixed 11 (three were data-loss/races: the duplicate-id
standoff erasing dormant records, the adapter registry answering from
the wrong terminal after a reload, archive/restore validating outside
the writer). All fixes are pinned as regression tests.

## Arc C — IN FLIGHT (tickets 12–13)

Done and committed:
- Daemon half (57a527ba): `sessions.draw` card slots; the §8 view
  pipeline — `tend.view.tsx` bundles browser-target (externals
  synthesized to read the renderer's globals), served at
  `GET /v1/views/<contextId>/<fingerprint>`, snapshot carries
  `view {href, fingerprint}`; view-only edits rebundle WITHOUT
  reactivating; a broken view narrates `reload-failing`; 512 KiB cap.
- The face restore (e1415924): 0.1.7's chrome on the new wire — both
  card slots (context prints, agent wears the hand via
  `session-card__agent-status`), the icon row
  (revive/pencil/box/kill-X), the inline rename form, the
  Session-history drawer on `sessions.archived`/`restore`,
  drag-to-move dispatching `sessions.move` (daemon = commit-time
  authority on drop refusals), the port's
  archive/restore/rename/archived additions, fixtures + 24 tests.
  The face-restore agent from session one never died — it was still
  running when session two opened; its report is folded in here.
- The bridge arm (c856870c): `uds.rs` allows
  `GET /v1/views/<contextId>/<fingerprint>`, shape-checked mirror of
  the daemon's route, with the refusal table extended.
- The first gate-repair tranche (989ada72): browser-runtime and copied
  type surfaces agree; a newer view revision retries after a failed
  load; crashed views recover; unavailable views fall back cleanly;
  Bun import-graph activation, code/view pairing, and the first hosting
  tick are pinned; the Rust/TypeScript view route and nine-verb docs
  cannot drift silently. Root verification at that commit: 406 Bun / 0
  fail, both typechecks, both production builds, 62 Cargo / 0 fail,
  and a clean diff check.

**COMMITTED GATE REPAIR CHECKPOINT:** the required Sol xhigh builder,
simplifier, and adversarial reviewer passes ran. The first review found
eight must-fix and six should-fix seams. The repair made whole custom
view context available, matched the installed React/DOM value surface,
accepted memo/forwardRef/lazy views, typechecked the actual copied
sources, rechecked ownership at draw commit, leased in-flight verbs to
their activation, bounded daemon view history, embedded droppable
source at build time, distinguished omitted card from explicit null,
restored the hand over the complete agent slot, and surfaced non-ENOENT
view-stat failures.

The second adversarial review rejected five remaining families. Those
are now independently repaired and targeted-green: the nested provider
and view props stay whole and revision-paired; terminal incarnation CAS
prevents double revive and stale kill/archive; condition narration is
serialized, no-op aware, and activation-leased; immutable view hrefs
remain one-import-per-href instead of being re-evaluated by a fake LRU;
and move revalidates destination terminal facts at commit. Follow-up
simplification also pruned retired adapters, narrowed the Lucide facade
instead of copying its 39 MiB package, and made the droppable-source
descriptor the single path source. This tranche is 02fd205f; the
cross-model simplify pass is 7799cc7a.

A fresh independent review confirmed all five families, then reproduced
one CAS-width family: kill/archive could refuse their own converged death,
rename/draw/move judged `alive` although they do not change it, and a
dead-leased adapter failure swallowed the adapter's complaint. All three
are fixed and pinned in c998de7a. Current root evidence at clean HEAD
6dc26525: 439 Bun pass with exactly one deliberately held M8 test failing,
both typechecks clean, 62 Cargo pass. Do not call arc C complete: the held
test belongs to the now-approved explicit-reload law, which must land,
then all four gates and one final simplify + adversarial review must run.

**Brian RULED (2026-08-03, all four):**
- S1 timeouts: YES — 30s context evaluation, 5s terminal adapter, both
  sentences approved.
- M5 symlinks: REVERSED — symlinks are allowed and followed (the
  refusal proposal is dead; the fingerprint reads through links,
  cycles walked once).
- M8 freeze: SUPERSEDED by EXPLICIT RELOAD — a passing build stands
  ready while the old version keeps running whole; activation happens
  on the user's explicit reload only; the held stale-dispatch test is
  rewritten to pin the new law. Draft law + words:
  `amendments/02-explicit-reload-symlinks-timeouts.md` (snapshot gains
  `pendingVersion`, wire gains per-context `host.reload`, and the app
  gains one global `Reload all contexts` action that iterates pending
  contexts. No per-region reload control.
- The six defensive sentences: approved. The other model's plan-file
  §5 count fix (six → nine): stands.
- Amendment 02's five design calls and exact words were approved. Its
  status is APPROVED; the stale M8 waiting sentence and symlink-refusal
  sentence are retired.

NEXT: re-engage the Arc C Sol xhigh builder red→green for the two
timeouts, symlink-following, and explicit reload. Then run all four root
gates, one final Sol xhigh simplify + independent review pair, resolve
every finding, update tickets 12–13 and write `gate-arc-c.md`, and make
an explicit-path commit. Only then start arc D (ticket 14).

**Brian's arc-C rulings (2026-08-03, this session):**
- Revive glyph: Play returns (5a24806d) — 0.1.7's glyph on the card;
  the drawer's Restore and the retry buttons keep RotateCcw (also
  faithful).
- Icon labels: SPLIT approved — the hover tooltip (`title=`) reads the
  bare verb (Revive/Rename/Archive/Kill), the `aria-label` keeps
  `<verb> ${title}` for screen readers, and the Session-history drawer
  keeps names everywhere. TO APPLY after the simplify gate agent lands
  (it edits the same files).
- Copy-source affordance: settings seat FIRST, the Context Builder's
  tool later (ticket 19) — BOTH call the same `copyDefaultSource`
  machinery so the act is deterministic whichever hand triggers it.
  The settings action's exact visible words still need Brian's eyes
  before wiring.
- The view-failure sentences ("This context's view failed/crashed —
  <sentence>") and the stale-bundle sentence stand; Brian asked for
  the stale case (snapshot/bundle skew during catch-up) and it was
  explained — no veto raised.
- Rename-to-empty: 0.1.7 cleared the name; the new law refuses
  (validated like spawn's) — plan-decided, reported for visibility,
  no objection.

**Exact copy decisions (Brian-approved unless marked retired):**
- `The context did not finish loading within 30 seconds.`
- `The terminal adapter did not answer within 5 seconds.`
- RETIRED — `Tend cannot load the symbolic link "<relative-path>" in
  context
  "<directory-name>"; every context file must live inside its context
  directory.`
- RETIRED — `This view is waiting for its updated code before it can run
  commands.`
- `sessions.draw needs its card (use null to clear it).`
- `The view could not be inspected.`
- `The session "${id}" left the canvas mid-kill.`
- `The session "${id}" left the canvas mid-rename.`
- `[tend] a retired adapter call could not be reconciled:`
- `[tend] a retired adapter call failed:`
- `Reload all contexts`
- `The context "<contextId>" has no update ready to reload.`

## Standing decisions worth re-reading

- Ticket answers in `issues/*.md` — each records its builder decisions.
- `amendments/01-archive-restore-rename.md` — the approved ninth-verb
  law.
- `amendments/02-explicit-reload-symlinks-timeouts.md` — the approved
  explicit-reload, symlink-following, and timeout law.
- Debts: tauri-client's silent-stream wedge (arc B note, revisit with
  verbs wiring); credential rides argv through `/usr/bin/env`
  (MUST fix in ticket 17 before machines — pinned in terminals.ts);
  design-qa.md still describes old surfaces (refresh with views);
  daemon.rs still pins the retired RegistryUnavailable health sentence
  (leaves with the shell's health re-cut).
- Unix sockets: paths over ~104 bytes fail to bind — test sockets live
  in /tmp.
- Gates: `bun test` · `bun run check-types` ·
  `bun run build:sidecar && bun run build` · `cargo test` in src-tauri.
  Judge by 0 fail. After the face restore + bridge arm: 369 bun /
  0 fail · tsc clean · builds · 61 cargo / 0 fail.

## Amendment 02 implementation tranche (2026-08-03)

The held Arc-C builder tranche is implemented test-first. This closes the
approved amendment's implementation scope, not the Arc-C gate: final
simplify and independent adversarial review are still pending.

- **Explicit reload:** strict `pendingVersion` now crosses persistence,
  projection and renderer decode. Passing changes to a running context stage
  the newest whole code/view fingerprint; old loops, commands, arrivals,
  draws, views and dispatch remain active until strict per-context
  `host.reload`. The procedure answers its exact fingerprint + committed
  revision, and the client waits for that revision rather than inferring
  activation from subscriber order or a changed pending fingerprint.
- **No renderer seam:** the one approved `Reload all contexts` app-bar
  action iterates pending contexts. Affected interiors commit `inert` before
  RPC work and remain so until the target component is rendered. Transient
  bundle failures retry behind the barrier; three permanent module/fetch
  failures settle into the existing labeled default fallback, so neither an
  old-control/new-code window nor an unbounded inert wedge remains. The held
  M8 test now proves old dispatch works while merely pending and the new pair
  stands only after explicit reload.
- **Host atomicity:** activation-side registry/lease/loop handoff runs in the
  writer's synchronous pre-publication hook after durable persistence and
  `current()` update, before subscribers. Inputs that can fail are prepared
  before the write. A handoff defect cannot reject or hide an already
  accepted write: all subscribers still receive it, then the defect reaches
  the injected fatal sink/next microtask. Exact-fingerprint view history
  keeps active and ready pairs serveable.
- **Boot/restore:** current disk still activates immediately. A first broken
  view activates valid code behind the established default-view +
  `reload-failing` fallback; broken replacements of a running context remain
  held and cannot become ready.
- **Symlinks:** file and directory links are followed; target bytes affect
  whole and activation fingerprints as their import graph dictates, real
  directory paths stop cycles, and dangling links are skipped. An external
  target edit is pinned through hosting as a ready version.
- **Timeouts:** context top-level evaluation is bounded at 30 seconds with
  the approved sentence; late resolution cannot turn the rejected load into
  an activation and its timer/build file are cleaned. Every asynchronous
  terminal seam is bounded at five seconds with the approved sentence and
  adapter frame. A late spawn is killed; a late irreversible kill marks the
  matching record dead.
- **Wire/shell:** the existing generic POST UDS bridge already carries
  `host.reload`; no Rust route duplication was needed. The approved empty
  pending refusal is exact. No commit, push, cutover, or
  `~/.config/tend` access occurred.
- **Browser evidence:** `visual.html?state=pending` at 1280px and its dark
  twin at 720px kept the 0.1.7 face, action framing and unaffected controls;
  after click the action disabled and only the pending region's controls
  left the accessibility tree. Console clean. Screenshots are under
  `/tmp/agent-browser-smoke/tend-amendment-02/`.

Implementation gates at the uncommitted worktree: 465 Bun / 0 fail (1,430
expectations) · core + UI TypeScript clean · sidecar + Vite app build clean
(existing >500 kB chunk warning only) · 62 Cargo / 0 fail. Exact-copy audit:
only the two approved timeout sentences, `Reload all contexts`, and the
approved empty-pending refusal were added as product words; the retired
waiting and symlink-refusal sentences are absent from code.

NEXT: run the mandated final simplify + independent adversarial review pair,
resolve every finding, write `gate-arc-c.md`, rerun the four gates, then make
the explicit-path commit. Do not start Arc D before that gate closes.

## Amendment 02 simplification checkpoint (2026-08-03)

The mandatory Sol xhigh simplification pass is complete across the full
37-file uncommitted tranche. This is not the independent adversarial review
and does not close Arc C.

- Context evaluation now reuses hosting's existing narrow `Timers` /
  `realTimers` seam instead of maintaining a duplicate clock abstraction;
  the two timeout races remain separate because terminal calls alone own
  late-result compensation.
- Hosting's active and ready structures now name activation-graph and whole
  version fingerprints explicitly. A dead computed value and stale
  automatic-activation comments left by the amendment were removed. The
  whole compute→persist→handoff phase is serialized, so the global CTA's
  concurrent per-context reloads cannot overwrite one another's accepted
  snapshot pair; a red→green regression pins both pairs.
- The renderer reload batch no longer carries a redundant generation token.
  Presentation callbacks are stable, outstanding waiters resolve on unmount,
  and the exact receipt/revision barrier remains unchanged.
- Region-view retry count and backoff now live in one per-href record, which
  resets the delay when a different immutable href fails; its comment now
  describes the actual bounded fallback behavior.
- State-writer publication defects still reach the injected fatal sink (or
  the next microtask), and a throwing injected sink can no longer reject an
  already persisted and published write. The Tauri publication waiter and
  framed reload-button CSS shed avoidable scaffolding/duplication.
- Symlink traversal, exact view history, strict fixtures, and the separate
  adapter timeout/compensation path were deliberately left structurally
  unchanged: their apparent duplication carries distinct correctness facts,
  and their small allocations are outside a meaningful hot path.

Simplifier verification: focused 145 tests / 0 fail (513 expectations), plus
the concurrent-reload regression red→green · full 466 Bun / 0 fail (1,432
expectations) · core + UI TypeScript clean · sidecar +
Vite app build clean (existing >500 kB chunk warning only) · 62 Cargo / 0 fail
· `git diff --check` clean. Exact-copy audit remains clean: the visible,
tooltip and aria text are all `Reload all contexts`; both approved timeout
sentences, the empty-pending refusal and the sixth console prefix are exact;
the two retired sentences are absent from production code.

NEXT: run the independent Sol xhigh adversarial review, resolve every finding,
write `gate-arc-c.md`, rerun the four root gates, and make the explicit-path
commit. Do not start Arc D before that gate closes.

## Amendment 02 adversarial-review repair (2026-08-03, uncommitted)

The five MUST and three SHOULD findings in
`/private/tmp/tend-arc-c-amendment-02-adversarial-review.md` are repaired and
self-verified test-first. This is not an Arc-C closure: independent re-review,
the root gate, `gate-arc-c.md`, and the explicit-path commit are still pending.

- **MUST-01:** reload queues an immutable directory + exact `ReadyVersion`,
  revalidates directory identity and every ID claimant inside the publication
  queue, installs only that pair, derives the receipt from the installed
  activation, and leaves a newer passing pair pending. Queued-newer,
  duplicate-call, cross-directory collision, removal, and ID-change races are
  pinned.
- **MUST-02:** adapter registry changes are prepared as one transaction;
  activation objects, loop hosts, removals, and registry deltas are all
  prepared before persistence. The post-persistence handoff is a synchronous
  Map/pointer/revocation swap. Register, unregister, loop-setup, and loop-start
  preparation faults leave both the document and runtime on the old pair.
- **MUST-03 / MUST-05:** discovery reads participating bytes on every pass and
  hashes Bun's complete external transitive entry graph with stable logical
  identities. External siblings/nesting, retargeting, cycles,
  dangling/restored transitions, and same-size bytes under restored mtime are
  pinned.
- **MUST-04:** late and refused spawn/revive cleanup uses its own five-second
  bound. A deterministic terminal/session cleanup obligation survives
  reject/timeout, is retried by polling under a concurrency cap, and failures
  use the already-approved retired-adapter diagnostics. Resolve, reject, and
  hang outcomes are pinned; late primary rejection is no longer swallowed.
- **SHOULD-01:** a prepared loop host is installed paused; its first user turn
  is scheduled only after snapshot subscribers and the reload receipt can
  observe the accepted pair.
- **SHOULD-02:** reload publication waits accept an `AbortSignal`, remove both
  lifecycle listeners when settled, and are aborted by React effect cleanup.
  Terminal stream loss keeps the affected region inert while exposing the
  internal `reload-publication-lost` state; the visible diagnostic remains the
  pre-existing `Tend lost its local service connection. Retry to reconnect.`
  Retry resnapshots and resolves the same revision waiter.
- **SHOULD-03:** alive checks run concurrently at a cap of eight, then one
  incarnation-checked update per context applies the results. A stale alive
  answer cannot overwrite a newer terminal incarnation.

Current repair gates: 496 Bun / 0 fail (1,534 expectations) · core + UI
TypeScript clean · sidecar + app production builds clean (existing >500 kB
chunk warning only) · 62 Cargo / 0 fail. Exact-copy audit: both approved
timeout sentences, `Reload all contexts`, and the approved empty-pending
refusal remain exact; the retired waiting and symlink-refusal sentences are
absent from production code; this repair adds no visible product sentence,
title, aria-label, or action. No commit, push, cutover, or
`~/.config/tend/` access occurred.

NEXT: independent re-review and root verification must confirm these repairs.
Keep Arc C IN FLIGHT until that gate closes.

## Amendment 02 post-repair re-simplification (2026-08-03, uncommitted)

The mandatory fresh Sol xhigh reuse/quality/efficiency pass is complete over
the full repaired 38-file diff. It found and fixed three test-first seams
without changing product behavior or copy:

- A removed directory now keeps its still-published commands and immutable
  view bytes reachable until the serialized removal handoff revokes and drops
  all lookups together. One shared hosted-state iterator now owns active and
  retiring lookup instead of three subtly different searches.
- Adapter-registry transactions are prepared inside the writer's serialized
  update against the exact document about to persist. A session write already
  ahead of activation can no longer become durable and then lose the
  historical adapter that owns it; the prepared commit remains a synchronous
  non-throwing pair of Map pointer swaps.
- Cap-eight alive work now returns results in session order before applying
  deaths and selecting diagnostics, so response timing cannot choose the
  visible failure. Cleanup obligations use one stable terminal-universe +
  terminal-session Map key, eliminating linear duplicate scans and duplicate
  retries while retaining every bounded obligation until cleanup succeeds.

Red evidence was exactly the three named failures; green focused evidence is
137 tests / 0 fail (452 expectations). Full gates: 499 Bun / 0 fail (1,540
expectations) · core + UI TypeScript clean · sidecar + app builds clean
(existing >500 kB warning only) · 62 Cargo / 0 fail · `git diff --check`
clean. Exact-copy audit is unchanged: the approved timeout, reload, refusal,
and retired-adapter diagnostics remain exact; both retired product sentences
remain absent from production code. No commit, push, config access, or cutover
occurred.

Arc C remains IN FLIGHT pending the independent GO review, root verification,
gate record, and explicit-path commit.

## Amendment 02 independent GO-review repair (2026-08-03, uncommitted)

The four MUST findings and one SHOULD finding in
`/private/tmp/tend-arc-c-amendment-02-go-review.md` are repaired test-first.
This records the repair, not a GO: Arc C remains IN FLIGHT pending a fresh
simplification/reuse pass, independent re-review, root verification, gate
record, and explicit-path commit.

- **MUST-01:** activation identity now follows Bun's logical import edges
  without collapsing two aliases that select the same physical module.
  Physical loaded-module bytes still decide content identity; unused file and
  directory aliases change only the whole version, imported aliases remain
  distinct, retargeting changes activation even under identical bytes, and
  ancestry-only directory cycle detection preserves every sibling alias.
- **MUST-02:** orphan cleanup identity is a nested exact-`Terminal` /
  terminal-session map, so arbitrary strings and same-id adapter instances
  cannot collide. Each attempt has the approved five-second bound; routine
  work backs off and exhausts after four attempts, obligations/reservations
  are capped before another process-creating call, concurrent polls dedupe,
  and stop drains in-flight work before one bounded final reconciliation and
  diagnoses anything retained.
- **MUST-03:** presentation acknowledgement no longer depends on a search-
  mounted region. Once the receipt revision is present, an absent target or a
  filtered default view may settle; a filtered authored view settles only on
  the exact immutable fingerprint. A mismatched view stays fenced, and
  remount fetches and renders only the new href.
- **MUST-04:** deferred loop start is total after publication. A throwing
  scheduler is narrated through the existing `loop-failing` mechanism using
  its bounded detail and retried by one cancellable, capped-backoff timer.
  Reload still returns its accepted receipt and active command pair; stop
  prevents later retry or user work.
- **SHOULD-01:** alive observations are one stable document/session queue
  under one daemon-wide cap of eight. Deaths land in one incarnation-checked
  write and adapter narration remains deterministic in context order, so
  multi-context silence drains in `ceil(total / 8)` timeout waves.

Repair evidence: all new regressions failed against the reviewed code and
passed after their corresponding repair. Final gates are 518 Bun / 0 fail
(1,669 expectations) after the Unix-socket/tmux elevated rerun; core + UI
TypeScript clean; sidecar + app production builds clean (existing 610.78 kB
chunk warning only); 62 Cargo / 0 fail after the four Unix-socket fixtures'
elevated rerun; `git diff --check` clean. Exact-copy audit remains clean: the
approved 30-second and five-second sentences, `Reload all contexts` visible /
ARIA / tooltip text, empty-pending refusal, and both retired-adapter console
prefixes are exact. Both retired product sentences remain absent from
production code, and this repair adds no fixed visible, title, ARIA, or action
copy. No commit, push, config access, or cutover occurred.

NEXT: run the mandated fresh simplification + independent re-review pair.
Keep Arc C IN FLIGHT until zero MUST and zero SHOULD findings are independently
confirmed and the root gate is recorded.

## Amendment 02 second-repair simplification checkpoint (2026-08-03, uncommitted)

The mandatory fresh reuse/quality/efficiency pass is complete over the full
twice-repaired 38-file diff. It preserves all approved behavior and copy while
making three targeted improvements:

- An unchanged hosting poll now uses `writeIfChanged`, so a no-op reconcile
  neither increments the revision nor publishes an identical snapshot every
  500 ms. Activation and retirement handoffs still force the serialized write
  even when their projected state is equal, preserving registry and loop-host
  commit boundaries.
- The daemon-wide alive queue is populated directly in stable document/session
  order instead of allocating `flatMap` / `filter` / `map` intermediates on
  every poll. The cap-eight scheduling, incarnation checks, and deterministic
  narration order are unchanged.
- Reload presentation acknowledgement reuses the already-computed visible
  context list instead of filtering the canvas a second time. The absent,
  filtered-default, and exact-fingerprint settlement rules remain unchanged.

The no-op publication regression failed RED at revision 2 instead of 1, then
passed GREEN with zero subscriber notifications. The queued-writer test seam
now gates both `write` and `writeIfChanged`, preserving the existing serialized
race coverage. Focused Arc C families pass 276 / 0 (945 expectations).

Final gates: 519 Bun / 0 fail (1,668 expectations) after the expected sandbox
Unix-socket/tmux rerun; core + UI TypeScript clean; sidecar + app production
builds clean after sandbox write reruns (existing >500 kB chunk warning only);
62 Cargo / 0 fail; `git diff --check` clean. Exact-copy audit remains clean:
both approved timeout sentences, `Reload all contexts` visible / ARIA / tooltip
text, the empty-pending refusal, and both retired-adapter console prefixes are
exact. Both retired product sentences remain absent from production code, and
this pass adds no visible, title, ARIA, or action copy.

The pass intentionally retained the correctness-bearing structures for Bun's
logical/physical module identities, exact terminal-instance cleanup ownership,
immutable reload-target handoff, RegionView's fingerprint publication barrier,
the loop scheduler's single cancellable real retry, and strict wire decoders.
No speculative abstraction was introduced across those boundaries.

No commit, push, `~/.config/tend/` access, or cutover occurred. Arc C remains
IN FLIGHT pending the required independent re-review, root verification, gate
record, and explicit-path commit.

## Amendment 02 final-review repair checkpoint (2026-08-04, uncommitted)

The final independent review's path-portability SHOULD is repaired test-first;
its shutdown MUST is pinned RED and paused at the required public-contract
decision boundary. This is not a closure or a GO.

- **SHOULD-01:** every whole-tree logical relative identity now passes through
  the existing POSIX-separator normalizer before sorting and hashing. The
  platform-independent regression failed with
  `lib\\nested\\helper.ts` and passed as `lib/nested/helper.ts`; the full
  30-test discovery suite re-proved file/directory aliases, external
  transitives, retargeting, cycles, dangling/restored links, and the
  view-only/activation split.
- **MUST-01 RED:** both timed-out spawn and revive now reproduce stop beginning
  and resolving before the primary settles. A late process then receives only
  its first rejecting or bounded-hanging cleanup, never the shutdown final
  pass; the spawn pin also proves new process admission remains open after
  stop. Both tests assert idempotent stop, no later poll work, and timer
  cleanup once the scripted operations are driven to their terminal state.
- **Decision boundary:** the public `Terminal.spawn(launch): Promise<string>`
  exposes neither an abort/retirement handle nor a caller-known process
  identity. An arbitrary adapter may materialize a process after an
  indefinitely pending call, so the current contract cannot guarantee both a
  bounded shutdown and no post-shutdown process. An in-memory promise registry
  alone is not ownership across daemon retirement. No Terminal API or daemon
  retirement law was changed without Brian's choice.

Current evidence: the path RED/GREEN and all 30 discovery tests pass; the two
shutdown regressions fail for the intended observable reason; `git diff
--check` is clean. Approved copy is unchanged. No commit, push,
`~/.config/tend/` access, or cutover occurred.

NEXT: Brian must choose an abortable/retirable spawn contract, a caller-known
identity plus linearizable cancellation contract, or amend bounded daemon
retirement. Then make the two shutdown REDs green, rerun adjacency and all
four gates, and keep Arc C IN FLIGHT through simplify and independent review.

## Amendment 02 final-review shutdown repair (2026-08-04, uncommitted)

Brian approved Option A and the shutdown MUST is now repaired test-first. The
public `Terminal.spawn` returns a synchronously owned
`RetirableTerminalSpawn`: `result` carries the terminal identity and
idempotent `retire()` synchronously closes new materialization admission while
its promise reports cleanup already admitted. Fulfillment guarantees the
operation cannot later create or reveal a live process; rejection or
non-settlement is a bounded, diagnosed adapter contract failure.

- The shipped zellij and tmux adapters share one operation state machine.
  Retirement before creation prevents the command; during/after creation it
  waits, removes, and verifies absence. Before/during/after, idempotence,
  create rejection, and still-alive retirement rejection are pinned for both.
- SessionHost owns every spawn/revive operation before awaiting it. Timeout,
  refused commit, and stop retire owned work under the approved five-second
  bound. A revealed identity enters the exact terminal-instance orphan ledger;
  a failed retirement counts as the initial attempt, then uses the existing
  capped backoff and one shutdown reconciliation without overlapping kills.
- Stop closes process admission first and rechecks it after every pre-spawn
  yield, including revive's corpse kill. It drains owned operations and cannot
  miss late spawn/revive materialization. A never-settling result plus hanging
  retirement is bounded and explicitly diagnosed as contract violation rather
  than holding shutdown forever.
- Acceptance detaches only in StateWriter's post-persistence,
  current-document-before-publication hook. An accepted spawn and accepted
  revive both survive stop; refused and racing incarnations retire instead.
- The generated declaration fixture implements the new operation and proves
  the retired Promise-only shape is rejected. The copied `tend/terminals`
  source typechecks against that generated contract. The plan, approved
  amendment, and tickets 12–13 carry the law. The path-separator SHOULD remains
  green across all 30 discovery tests.

Final evidence: 536 Bun / 0 fail (1,725 expectations) after the elevated
Unix-socket/tmux rerun; core + UI TypeScript clean; sidecar + app production
builds clean (existing 610.77 kB chunk warning only); 62 Cargo / 0 fail;
`git diff --check` clean. Exact-copy audit is clean: the approved 30-second and
five-second sentences, `Reload all contexts` visible / ARIA / tooltip text,
empty-pending refusal, and both retired-adapter console prefixes remain exact.
Both retired product sentences remain absent from production code; the private
retirement path reuses the approved five-second sentence and adds no new
visible copy.

No commit, push, `~/.config/tend/` access, or cutover occurred. This closes the
final-review repair implementation, not the Arc-C root gate; Arc C remains IN
FLIGHT pending root verification, its gate record, and the separately
authorized explicit-path commit.

## Option A fresh simplification checkpoint (2026-08-04, uncommitted)

The mandatory fresh simplifier reviewed the complete 45-file Amendment 02 plus
Option A diff through the reuse, quality, and efficiency lenses. One concrete
shutdown race was pinned RED and repaired; four small ownership/reuse
reductions were accepted without changing the public operation law, product
behavior, or approved copy.

- **Quality / RED:** after `stop()` retired a result-phase operation, a
  conforming custom adapter could still reveal already-admitted work while its
  retirement cleanup was pending. `spawn` then overwrote `retiring` with
  `committing` and could durably accept the process stop already owned. The
  regression failed because the spawn promise resolved instead of rejecting.
- **Quality / GREEN:** the host now begins a durable commit only from the exact
  `result` phase. A result revealed after retirement records its identity for
  cleanup but cannot replace retirement; the existing refusal path drains the
  same owned operation. The new regression passes together with every existing
  stop, timeout, capacity, late-cleanup, accepted-session, and malformed-
  operation pin.
- **Reuse:** the ordinary procedure and public-interface tests now use the
  shared `fakeTerminalSpawn` helper. Embedded context-source fixtures keep
  their literal public operation shapes deliberately: they prove the installed
  author contract and cannot import a repository test helper.
- **Quality / efficiency:** synchronous process admission, adapter spawn,
  operation validation, and cleanup-capacity release now have one owner in
  `startOwnedTerminalSpawn`; the duplicated caller release paths are gone.
  Unused retired-callback plumbing was removed from the bounded adapter-call
  helpers, and shipped terminal retirement derives removal from its creation
  outcome instead of carrying a redundant mutable `creationStarted` flag.

Correctness-bearing structures were intentionally retained: the public
`RetirableTerminalSpawn` result/retire contract; shipped before/during/after
retirement state machine; SessionHost lifecycle and exact Terminal-instance
orphan ledger; global cleanup/alive caps; StateWriter post-persistence handoff;
immutable reload and presentation barriers; logical/physical symlink graph
identity with POSIX-stable paths; strict wire decoders; and bounded timer retry
ownership. No speculative abstraction crosses those boundaries.

Evidence: focused SessionHost/procedure/public-interface tests pass 101 / 0
(272 expectations); both shipped retirement-contract families pass 10 / 0
(22 expectations). The full elevated suite passes 537 / 0 (1,729
expectations) after the sandbox's expected 23 Unix-socket and one real-tmux
EPERMs; core + UI TypeScript are clean; sidecar + app production builds are
clean after Bun's sandboxed temporary rename required elevation (existing
610.77 kB chunk warning only); Cargo passes 62 / 0 after four sandboxed
Unix-socket fixtures required elevation; `git diff --check` is clean.

Exact-copy audit remains clean: the approved 30-second and five-second
sentences, `Reload all contexts` visible / ARIA / tooltip text, the empty-
pending refusal, and both retired-adapter prefixes are exact. Both retired
product sentences remain absent from production code. This pass adds no
visible, title, ARIA, action, installer, or documentation contract copy.

No commit, push, `~/.config/tend/` access, or cutover occurred. Arc C remains
IN FLIGHT for the root gate, independent re-review, and separately authorized
explicit-path commit; custody stays with the root agent.

## Option A final GO-review repair checkpoint (2026-08-04, uncommitted)

The final independent review's three MUST findings are repaired test-first.
This closes the reported implementation gaps, not the Arc-C gate.

- **MUST-01 — fail-closed shipped retirement:** zellij now accepts only a
  successful listing that omits the identity or its exact exit-1
  no-active-sessions outcome; a listed corpse is not absence. tmux
  accepts only `has-session` exit 0/1 as present/absent. Cleanup failures are
  retained until independent verification: explicit absence may recover them,
  while exit 2, command exceptions, transport failure, or a still-live session
  reject. Both adapter families pin cleanup failure plus absence, cleanup plus
  verification failure, permission exit 2, and thrown verification. The real
  tmux smoke and SessionHost's timeout/stop/late-materialization matrix remain
  green under the unchanged five-second host bound and exact sentence.
- **MUST-02 — authored-view external graph:** the alias-faithful collector now
  runs for both `tend.context.ts` (`bun` target) and `tend.view.tsx` (`browser`
  target with the exact runtime module table external). Context graph identity
  continues to drive `activation`; authored-view logical aliases, physical
  targets, and reached bytes fold only into `whole`. File and directory links,
  external transitives, same-byte retargeting, cycles, dangling/restored edges,
  view-only split, and absent-view adjacency are pinned. A real
  `buildContextViewModule` output changes with the same external edit that now
  changes `whole`.
- **MUST-03 — lost reload receipt:** the renderer reuses the daemon's generic
  invocation store rather than adding a route or envelope. One client-minted
  invocation id is stable across every replay of one per-context `host.reload`;
  each new logical reload gets a fresh id. A strict daemon 400 is definitive
  and releases with its existing speakable message. Native transport/framing,
  JSON, or receipt ambiguity keeps the batch/interior inert, publishes the
  existing connection issue, reconnects and resnapshots through existing
  recovery/backoff, replays the same id, and then applies the established
  revision/fingerprint/presentation barrier. Abort releases hung native calls
  and removes recovery/publication listeners. Daemon tests prove stored success
  and refusal replay without a second activation; Rust reads the complete POST
  before pinning timeout, early close, truncation, and malformed-response
  outcomes as ambiguous.

RED evidence: the authoritative temp repros demonstrated all three defects;
repository REDs independently failed for two shipped verification exit-2
cases and three authored-view graph cases. GREEN evidence: 34 discovery tests
/ 0 fail (61 expectations); 34 Tauri-client tests / 0 fail (110 expectations);
53 elevated daemon + terminal tests / 0 fail (129 expectations); 252 adjacent
hosting/session/App/RegionView/client tests / 0 fail (923 expectations); the
focused Rust post-write matrix passes.

Final gates: **555 Bun / 0 fail (1,770 expectations)** including elevated Unix
sockets and real tmux; core + UI TypeScript clean; sidecar + UI production
builds clean (existing 611.73 kB chunk warning only); **63 Cargo / 0 fail**;
`git diff --check` clean. Exact-copy audit is clean: approved 30-second and
five-second sentences, `Reload all contexts` visible/ARIA/tooltip text, the
empty-pending refusal, and both retired-adapter prefixes remain exact. Both
retired product sentences remain absent, and no new visible, title, ARIA,
tooltip, action, installer, or authored-view copy was introduced.

No commit, push, `~/.config/tend/` access, branch change, cutover, or Arc-D work
occurred. Arc C remains IN FLIGHT pending the mandated fresh simplification,
fresh independent zero-finding review, and root gate; custody stays with the
root agent.

## Mandatory fresh simplification checkpoint (2026-08-04, uncommitted)

The required fresh simplifier reviewed the complete Amendment 02 + Option A +
final-repair diff under three separate lenses and made four surgical changes.

- **Reuse:** the reload publication wait now uses the client's existing
  `abortError()` constructor instead of repeating the same manual error shape
  at both abort sites.
- **Quality / RED-GREEN:** zellij's special exit-1 absence proof previously
  accepted the exact stderr sentence even alongside contradictory stdout.
  The new RED proved that mixed result could incorrectly retire a still-listed
  session; the predicate now also requires empty stdout and an exact, trimmed
  stderr. The focused retirement matrix passes 11 / 0, and the full adapter
  suite including real tmux passes 35 / 0 (76 expectations).
- **Quality / RED-GREEN:** `ContextHost.stop()` could resolve while a reload
  publication was already queued behind the state writer, violating its
  no-writes-after-stop contract. The new RED held the writer ahead of reload
  and observed early stop resolution; stop now drains the publication tail
  before draining loops. The full hosting suite passes 43 / 0 (267
  expectations).
- **Quality + efficiency / RED-GREEN:** an imported in-tree symlink retargeted
  between same-byte files changed `activation` but not `whole`, so hosting's
  whole-keyed ready/version pipeline could miss the new graph. The new RED
  reproduced that split. Entry graph nodes now contribute their logical and
  physical identity to `whole` uniformly instead of only when their physical
  target is external; this also removes the external-only special case and
  keeps view and entry graph accounting symmetric. The full discovery suite
  passes 35 / 0 (63 expectations).

The sweep intentionally retained the explicit lifecycle, compensation,
publication, and presentation state machines; exact Terminal-instance orphan
identity; immutable reload targets and stable invocation ids; graph cycle and
alias tracking; strict decoders; and embedded public-source fixtures. Those
structures encode reviewed concurrency or public-contract law, so collapsing
them would reduce correctness or test fidelity rather than simplify it. No
speculative abstraction or unrelated cleanup was introduced.

Final gates: **558 Bun / 0 fail (1,774 expectations across 34 files)** including
elevated Unix sockets and real tmux; core + UI TypeScript clean; sidecar + UI
production builds clean (existing 611.66 kB chunk warning only); **63 Cargo /
0 fail** after sandbox-only UDS bind denials were rerun elevated; `git diff
--check c82b575d` clean. Exact-copy audit remains clean: the approved 30-second
and five-second sentences, `Reload all contexts` visible/ARIA/tooltip text,
empty-pending refusal, and both retired-adapter prefixes are exact. Both
retired product sentences remain absent, and the simplifier introduced no new
visible, title, ARIA, tooltip, action, installer, or authored-view copy.

No commit, push, staging, `~/.config/tend/` access, branch change, cutover, or
Arc-D work occurred. Arc C remains IN FLIGHT pending the fresh independent
zero-finding review and root gate; custody stays with the root agent.

## Zero-finding review repair checkpoint (2026-08-04, uncommitted)

All three MUST and both SHOULD findings in the independent zero-finding review
are repaired test-first. This closes the five reported implementation gaps,
not the Arc-C gate.

- **MUST-01 / MUST-02 — durable exact reload replay:** daemon calls now use a
  generic retain/acknowledge lease. The client sends one stable invocation id,
  requests durable retention, and acknowledges only after recovering and
  accepting the exact receipt or refusal. Retained answers are exempt from the
  ordinary 512-answer window until acknowledgement. A completed answer also
  remains available in the running daemon if the first state write fails: the
  first response is an ambiguous status 500, and replay of the same id stores
  and returns the exact result without executing the procedure again. Restart,
  eviction-pressure, exact-refusal, and a real commit-before-store-failure path
  are pinned. The reload procedure additionally carries the captured expected
  fingerprint; replay recognizes an already-active exact target and cannot
  consume a newer ready pair. The focused durable daemon matrix went from **18
  pass / 9 fail** at RED to **27 / 0** at GREEN.
- **MUST-03 — target-faithful browser graph:** discovery now treats the
  browser-target build's actually loaded physical modules as authoritative.
  Resolver events preserve aliases and edge identity without reconstructing
  browser edges through runtime-default `Bun.resolveSync`. Conditional
  `exports.browser` and legacy `browser`-field package tests both went from
  **0 / 2** at RED to **2 / 0** at GREEN: built source and `whole` change while
  view-only edits leave `activation` stable.
- **SHOULD-01 — closed stop admission:** the first `ContextHost.stop()` call
  synchronously closes admission, memoizes and returns the exact same promise,
  drains already-admitted publication/loop work, and then stops. Post-stop
  reconciliation ticks are resolved no-ops; reload, command, and arrival work
  reject with the existing speakable not-running sentence. The focused stop
  matrix went from **0 / 2** at RED to **2 / 0** at GREEN.
- **SHOULD-02 — prototype-safe untrusted keys:** decoded invocation and
  environment dictionaries and daemon invocation records use null prototypes;
  procedure, invocation, command, and renderer target registries use own-key
  semantics or `Map`. State round-trip, first/replay dispatch, unknown
  inherited procedures, an own `__proto__` procedure, commands, and lifecycle
  IDs cover `toString`, `constructor`, and `__proto__`. The daemon prototype
  matrix went from **1 pass / 4 fail** at RED to **5 / 0** at GREEN; the state
  prototype pair went from **0 / 2** at RED to a **22 / 0** full state suite;
  the focused command matrix went from **0 / 3** to **3 / 0**.

The plan, Amendment 02, and issues 12/13 now describe the target-faithful graph,
durable retain/ack replay, expected-fingerprint fence, stop admission, and
prototype-safe registries. Arc C remains explicitly IN FLIGHT.

Final gates: **584 Bun / 0 fail (1,860 expectations across 34 files)** including
elevated Unix sockets and real tmux; core + UI TypeScript clean; sidecar and UI
production builds clean (1,803 UI modules and the existing 612.01 kB chunk
warning only); **63 Cargo / 0 fail** after sandbox-only UDS bind denials were
rerun elevated; `git diff --check c82b575d` clean. Exact-copy audit is clean:
the approved 30-second and five-second sentences, `Reload all contexts`
visible/ARIA/tooltip text, empty-pending refusal, and both retired-adapter
console prefixes remain exact. Both retired product sentences remain absent,
and this repair adds no visible, title, ARIA, tooltip, action, installer, or
authored-view copy.

No commit, push, staging, `~/.config/tend/` access, branch change, cutover, or
Arc-D work occurred. Arc C remains IN FLIGHT pending the mandated fresh
independent zero-finding review and root gate; custody stays with the root
agent.

## Durable-replay fresh simplification checkpoint (2026-08-04, uncommitted)

The complete Amendment 02 + Option A + durable-replay diff received another
fresh reuse / quality / efficiency pass against the plan, amendment, issue
decisions, and all prior adversarial reports. The approved state machines stay
explicit: expected-fingerprint reload selection, stable client invocation IDs,
bounded reconnect / presentation retries, target-faithful Bun graphs, closed
stop admission, and Option A terminal cleanup were not collapsed behind new
abstractions.

Two durable-retention races were reproduced before repair:

- A duplicate request asking to retain an invocation answer could join an
  ordinary in-flight request and receive its answer without leasing it.
- A stored replay could read its answer before the serialized writer queue,
  then lose the answer to pruning before retention landed, leaving an invalid
  retained ID without its answer.

The focused daemon suite was **31 pass / 2 fail (99 expectations)** at RED and
**33 / 0 (100 expectations)** at GREEN. Retention now restores the exact known
answer and its lease in one serialized conditional write; an in-flight retain
stores the joined answer durably before replying; acknowledgement reads and
removes the lease against the exact serialized document. Invocation records
are built directly with a null prototype, and acknowledgement reuses one
entries snapshot rather than traversing the record twice.

The graph pass keeps Bun's target-specific `onLoad` paths as authority, removes
duplicate resolved edge identities before hashing, and now propagates
non-transient importer `realpath` failures instead of silently treating every
filesystem error as a vanished edge. The target-aware graph suite remains
**37 / 0 (71 expectations)**. No product behavior or copy changed.

Final evidence: affected families **231 / 0 (803 expectations)**; full suite
**586 Bun / 0 fail (1,867 expectations across 34 files)** including elevated
Unix sockets and real tmux; core + UI TypeScript clean; sidecar and UI
production builds clean (1,803 UI modules and the existing 612.01 kB chunk
warning only); **63 Cargo / 0 fail** after sandbox-only UDS bind denials were
rerun elevated. Exact-copy audit remains clean: approved timeout sentences,
`Reload all contexts` visible/ARIA/tooltip text, empty-pending refusal, and
both retired-adapter prefixes are exact; both retired product sentences remain
absent. This pass adds no visible, title, ARIA, tooltip, action, installer, or
authored-view copy.

No commit, push, staging, `~/.config/tend/` access, branch change, cutover, or
Arc-D work occurred. Arc C remains IN FLIGHT pending the mandated fresh
independent zero-finding review and root gate; custody stays with the root
agent.

## Atomic retained-reload receipt repair checkpoint (2026-08-04, uncommitted)

The last durable-replay crash window is repaired test-first. A successful
retained `host.reload` now commits the exact invocation result and its retain
lease in the same `StateWriter` revision that accepts the activation. The
daemon recognizes that same in-memory result by identity, so its generic
answer-storage step becomes a serialized no-op instead of opening a second
post-activation persistence window. Definitive reload refusals continue to use
the generic retained-answer path because no activation revision exists for
them.

The initial real-daemon regression deliberately rejected every non-no-op write
after the activation commit. Before the repair, the first retained RPC returned
500 rather than the required 200 because activation and receipt storage were
two writes. At GREEN, one stable prototype-named invocation id (`__proto__`)
activates v2, persists the exact receipt and lease in that activation revision,
survives daemon/host/writer replacement, survives v3 plus 513 ordinary answers,
and replays the exact receipt without another procedure entry or activation.
The harness also proves that the daemon made only its expected generic no-op
storage attempt and encountered no separate persistence failure.

The internal seams are intentionally narrow. `StateWriter` supplies an update
with its proposed next revision; `host.reload` optionally receives the already
validated retained invocation identity; and the daemon passes replay metadata
through a separate execution context, never through the strict public
`host.reload` input. Hosting constructs the exact receipt before persistence,
places it and its retain lease into the projected document, prepares the
runtime registry against that same document, and returns that exact object
after the write resolves. Already-active exact-fingerprint replays use the same
serialized publication lane, preserving pending newer versions and stop
drainage.

The adjacency matrix covers two concurrent retained reloads, a newer candidate
arriving behind a queued retained reload, all four activation-preparation fault
boundaries, real state-file persistence failure, subscriber ordering, an
already-active retained receipt, strict/malformed/absent replay metadata,
retained refusal replay and acknowledgement, and stop drainage. Failed
publication attempts commit neither the pair nor a receipt/lease; successful
subscribers observe pair and receipt together in one revision.

Final evidence: the focused state/document/procedure/daemon/walking-skeleton/
hosting suite is **135 / 0 (1,047 expectations)**; the complete suite is **591
Bun / 0 fail (2,437 expectations across 34 files)** including elevated Unix
sockets and real tmux; core + UI TypeScript are clean; the daemon sidecar
compiled to `/private/tmp`; the UI production build transformed 1,803 modules
with only the existing 612.01 kB chunk-size warning; **63 Cargo / 0 fail** with
a temporary target; and `git diff --check c82b575d` is clean. Exact-copy audit
remains clean: approved timeout sentences, `Reload all contexts`
visible/ARIA/tooltip text, empty-pending refusal, and both retired-adapter
prefixes are exact; both retired product sentences remain absent. This repair
adds no visible, title, ARIA, tooltip, action, installer, authored-view, or
public wire-input copy.

The plan, Amendment 02, and issues 12/13 record the atomic receipt law and its
failure inverse. No commit, push, staging, `~/.config/tend/` access, branch
change, cutover, or Arc-D work occurred. Arc C remains IN FLIGHT pending the
mandatory fresh simplification/review and root gate; custody stays with the
root agent.

## Atomic retained-reload receipt mandatory simplification checkpoint (2026-08-04, uncommitted)

The complete 47-file Arc-C diff, all six independent reports, the repair
notes, plan, Amendment 02, tickets 12/13, and prior progress received a final
reuse / quality / efficiency pass. Three implementation seams were accepted;
there are no remaining red-pin findings from this pass.

- **Reuse:** the atomic receipt continues to ride the existing serialized
  `StateWriter` update and durable invocation store. No receipt marker,
  branded result, structural JSON comparator, or cross-module transport type
  was introduced.
- **Quality:** `StateWriter` callbacks again receive only the serialized
  document. Hosting derives the one accepted revision as
  `document.revision + 1` inside that callback; the writer still owns and
  enforces the revision bump. `ProcedureExecutionContext` now contains only
  an optional `retainedInvocationId`, and procedures without a retained call
  receive no synthetic execution object. Context hosting receives that
  validated ID directly and no longer freezes receipts merely to imply an
  object-identity contract.
- **Efficiency:** after a retained procedure returns, the daemon adopts the
  exact `StoredInvocationAnswer` already present in `writer.current()` as the
  authoritative result. The generic store's exact-wrapper fast path then
  returns before calling the writer. The former post-commit serialized
  "no-op" write and its nested payload identity comparison are gone.

The last change was pinned test-first by strengthening the real daemon +
ContextHost + StateWriter regression: after the activation/receipt revision
commits, its writer rejects **every** later conditional write instead of
allowing a callback to decide that the write is a no-op. At RED the retained
RPC returned 500 (**1 fail, 34 filtered**) because the daemon still entered a
second writer operation. At GREEN the focused regression is **1 pass / 0 fail
(528 expectations)** and proves the activation boundary was crossed, no
post-commit store was attempted, the exact receipt and retain lease share the
activation revision, replacement-daemon replay is exact, 513 ordinary answers
cannot prune it, and the procedure/activation each run once.

The StateWriter revision test was restated against the narrow interface rather
than deleted: it proves the callback sees the serialized current revision, can
derive the accepted revision, and receives the exact committed document back.
The large lifecycle matrices were retained after an honesty/duplication audit:
their similar-looking cases pin distinct admission, result, retirement,
publication, reconnect, prune, and failure phases. Collapsing them would erase
ordering evidence. Structural result equality, transport-coupled receipt
brands, and further state-machine abstraction were rejected because they
would add law or conflate coincidental payloads.

Files changed by this simplification are `src/state-writer.ts`,
`src/daemon-server.ts`, `src/procedures.ts`, `src/context-hosting.ts`,
`src/daemon-sidecar.ts`, and their focused tests in
`src/state-writer.test.ts`, `src/daemon-server.test.ts`,
`src/procedures.test.ts`, `src/context-hosting.test.ts`, and
`src/walking-skeleton.test.ts`, plus this progress record.

Final evidence on the frozen code snapshot: the focused 14-file Arc-C suite
is **388 / 0 (1,808 expectations)**; the complete suite is **591 Bun / 0 fail
(2,436 expectation invocations across 34 files)**; core + UI TypeScript are
clean; the daemon sidecar compiled to
`/private/tmp/tend-arc-c-atomic-simplify-daemon` (18 modules); the UI
production build transformed 1,803 modules into a temporary outDir with only
the existing 612.01 kB chunk-size warning; and **63 Cargo / 0 fail** used a
temporary target. `git diff --check c82b575d` is clean. Exact-copy audit finds
the approved timeout sentences, `Reload all contexts` visible/ARIA/tooltip
text, empty-pending refusal, and retired-adapter diagnostic prefix unchanged;
both retired product sentences remain absent. This pass adds no product,
installer, authored-view, wire-input, visible, title, ARIA, tooltip, or action
copy.

No commit, push, staging, `~/.config/tend/` access, branch change, cutover, or
Arc-D work occurred. HEAD remains `c82b575d` on `claude/fresh-canvas`; the
opening Arc-C modifications and untracked `src/test-terminal.ts` remain in
root custody. Arc C remains **IN FLIGHT** pending the fresh independent review
and root gate.

## Atomic retained-reload receipt final independent GO review (2026-08-04, uncommitted)

The mandatory fresh report-only adversarial review is complete at **0 MUST / 0
SHOULD / 0 NOTE**. The exact 47-file tracked Arc-C diff plus untracked
`src/test-terminal.ts` was re-read against the rebuild plan, Amendment 02,
tickets 12/13, progress, repair notes, and all earlier review families. The
atomic retained-receipt repair survives its final simplification: hosting
derives the accepted revision from the serialized current document, commits
the exact successful answer and retain lease in the activation revision, and
the daemon adopts that exact stored wrapper so its generic store returns
without entering a second writer operation. Already-active replay, failure
inverse, strict public input, replacement-daemon replay, v3, and 513-answer
pruning behavior remain pinned.

Historical reload targeting/publication races, durable replay and ack,
renderer presentation fencing, native ambiguity, target-faithful dependency
graphs and symlinks, evaluation/loop/stop bounds, Option A terminal ownership
and absence proof, global cleanup/alive caps, prototype-safe dynamic keys, and
the SDK/types/droppable/copy/version surfaces were independently re-proved and
remain closed.

Final evidence: the focused 14-file suite is **410 / 0 (1,836 expectations)**;
the complete suite is **591 Bun / 0 fail (2,437 expectations across 34
files)**; core and UI TypeScript are clean; the daemon sidecar compiled to a
temporary output; the temporary Vite production build transformed 1,803
modules with only the existing >500 kB chunk advisory; **63 Cargo / 0 fail**
used a temporary target; and `git diff --check c82b575d` is clean. Sandbox-only
Unix-socket/tmux and Vite transient-cache denials passed on their authorized
unrestricted reruns.

Local browser QA covered pending light and dark at 1440×900 and the supported
720×900 responsive width. Visible/title/ARIA copy was exactly `Reload all
contexts`; the held RPC committed one targeted interior as `inert` and
`aria-busy="true"`; its controls left the accessibility interaction tree; Tab
skipped the inert region; 720-pixel layout had no horizontal overflow or
out-of-bounds regions; and the console had **0 errors / 0 warnings**. Light,
dark, and responsive screenshots were visually clean.

The final report is
`/private/tmp/tend-arc-c-atomic-final-go-review.md`. No production/test code,
stage, commit, push, branch, live `~/.config/tend/`, cutover, or Arc-D action
was touched. Unrelated untracked `HANDOFF.md` appeared concurrently during the
review; root confirmed it is outside Arc C scope, and it was preserved unread
and untouched. Branch and HEAD remain `claude/fresh-canvas` at `c82b575d`.
The review recommendation is **GO for the Arc C root gate**; custody remains
with root for any separately authorized next action.

## Arc C root gate — RESOLVED (2026-08-04)

Root independently repeated every merge gate over the frozen final Arc-C diff.
The complete Bun suite passed **591 / 0** across 34 files (2,443 `expect()`
calls in this timing-dependent run); core and UI TypeScript are clean; the
daemon sidecar and 1,803-module Vite production build pass with only the
existing 612.01 kB advisory; **63 Cargo / 0** pass with clean main/doc targets;
and `git diff --check c82b575d` plus the exact-copy audit are clean.

Root browser smoke covered `visual.html?state=pending` in light and dark at
1440×900 and light at 720×900. Before click, the old pair remained operable.
After click, the exact `Reload all contexts` action was disabled and the one
targeted interior was inert and busy; its controls left the accessibility tree
and keyboard order, while unaffected regions remained interactive. All widths
had zero horizontal overflow, zero page errors, and no application console
warnings/errors. Screenshots are under
`/tmp/agent-browser-smoke/tend-arc-c/`.

The root gate record is `.scratch/rebuild/gate-arc-c.md`. Tickets 12 and 13 and
Arc C are **RESOLVED**. No push, live `~/.config/tend/` access, cutover, or Arc-D
work occurred. Concurrent unrelated `HANDOFF.md` remains untouched and outside
the explicit Arc-C path set. The next authorized step is the explicit-path Arc
C commit, followed by ticket 14 only after custody is rechecked.

## Arc D ticket 14 — tool-contract tracer (2026-08-04, uncommitted)

Arc D custody is with the ticket-14 builder on the exact Arc-C base
`2de86005e39d139810372458b2cf83f609d89d81`. The public `Tend` interface now
has one adjacent data list for the nine verb schemas. Its name type is derived
from the nested interface methods, compile-time coverage refuses a missing or
extra verb, and the runtime pin refuses duplicates or order drift. Draw values
remain opaque (`{}`); launch and target envelopes are explicit and strict.

RED: `bun test src/tend/index.test.ts` failed before tests ran because
`TEND_TOOL_DEFINITIONS` did not exist. GREEN: the focused file passes **22 / 0
(39 expectations)**. No procedure or tools route consumes the list yet; that
is the next tracer. No commit, staging, push, dependency install, config
access, cutover, Arc-E work, or UI/copy change occurred. Unrelated
`HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — user tools tracer (2026-08-04, uncommitted)

The tokenless `tools` read now returns the nine public verb descriptors in
their interface order plus every command on every live context, in canvas and
declaration order. A command descriptor expands the command's declared
`input`; there is no second schema. The procedure namespace itself is built by
walking the same public verb list over a compile-time exhaustive
implementation map. This also completed the tokenless user's previously
missing root `draw` procedure through the existing `makeTendHandle` write.

RED: the elevated real-UDS tracer reached `POST /v1/rpc/tools` and received the
unknown-procedure 400. GREEN: it passes **1 / 0**, proving all nine names plus
`commands.workers.plan` and its exact expanded schema over the real hosting,
daemon, socket, and HTTP framing. Adjacent procedure/hosting/interface tests
pass **77 / 0 (358 expectations)** and core TypeScript is clean. Credential
scope is not implemented yet; tokenless remains the user. No commit, staging,
push, dependency install, config access, cutover, Arc-E work, or UI/copy
change occurred; `HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — scoped tools tracer (2026-08-04, uncommitted)

`Authorization: Bearer <credential>` is now parsed strictly on RPC framing.
An absent header remains exactly the user; a supplied malformed or unknown
credential refuses instead of falling back. Identity is resolved from the
durable current session before any stored, completed, or in-flight invocation
lookup. Agent invocation keys use session id plus a one-way SHA-256 credential
epoch, never the raw token; the raw credential is absent from keys, errors,
logs, tools, snapshots, and response metadata.

The authenticated `tools` read filters the one public list to direct reach,
projects away the self id implied by the credential, and appends only the
current owner's commands. The command descriptors are still expanded from
their declarations. Agent authorization is checked before replay and permits
only direct verbs, open reads, and the current owner's command namespace.

RED: the real-UDS authenticated read returned all nine verbs and both
contexts' commands. GREEN: the tracer passes **1 / 0 (6 expectations)**,
showing only `sessions.kill`, `sessions.draw`, and `commands.workers.work`,
then moving the session as the user and observing the same credential surface
change to `commands.reviewers.review`. Core TypeScript is clean. Authenticated
write behavior and stale-token replay pins are next. No commit, staging, push,
dependency install, config access, cutover, Arc-E work, or UI/copy change
occurred; `HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — authenticated writes tracer (2026-08-04, uncommitted)

Agent direct writes now use a token-bound `SessionHost` facade over the same
kill/card-draw implementation as every caller. `sessions.draw` accepts only
the card because identity supplies the session id and stamps the agent slot;
`sessions.kill` accepts no target and can remove only itself. Both recheck the
same token and ownership inside the serialized commit. Every other verb is
user-only, and command execution re-resolves the durable token at the hosting
boundary; a move between initial identity and command dispatch cannot run the
old owner's command. Token resolution now occurs after the one asynchronous
credential hash, leaving no await between the identity read and initial
dispatch authorization.

Real-UDS focused evidence: authenticated draw → agent wire slot **1 / 0 (4
expectations)**; self-kill with another id refused, then targetless self-kill
accepted **1 / 0 (4)**; absent-header user draw plus malformed/unknown tokens
and out-of-reach region draw **1 / 0 (11)**; revive invalidates the old token
before replay, the same caller invocation id executes under the new epoch,
raw tokens appear in no invocation key or snapshot **1 / 0 (11)**; commands
follow a move, including a direct stale-identity-at-execution race pin **1 / 0
(5)**. Cleanup then exposed and closed one deeper replay edge: an agent
reusing the same invocation id under the new owner's different procedure name
can no longer recover the old command answer because agent keys include the
credential epoch *and* exact procedure. The regression was RED with the old
owner's result and GREEN with the new owner's execution. Body parsing also
now completes before the last durable identity resolution, so no await sits
between identity and dispatch. The default-card hand join, pi adapter, and
raw-byte UDS proof remain.
No commit, staging, push, dependency install, config access, cutover, Arc-E
work, or UI/copy change occurred; `HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — pi adapter tracer (2026-08-04, uncommitted)

The archived Pi-extension pattern is recut against the new one-list wire as a
self-contained internal source file. It reads only `TEND_SOCKET` and
`TEND_SESSION_TOKEN`, discovers the credential-scoped `tools` response,
registers every returned schema, sends the exact dotted procedure name with
Pi's tool-call id as the invocation id, and watches the open canvas stream.
Every snapshot rechecks the scoped surface. A move re-registers the new
surface and uses Pi's `setActiveTools` to deactivate the old owner's command
while preserving non-Tend active tools; Pi has no unregister operation.
Procedure names are mapped to bounded lowercase Pi names with a readable stem
and SHA-256 suffix, while the exact RPC name stays private in the execution
closure. Adapter errors are generic and never include the token.

RED: the two focused files failed to load because neither adapter nor source
accessor existed (**0 / 2**). GREEN: adapter/source tests pass **5 / 0 (27
expectations)**, pinning credential parsing, schema registration, exact calls,
move re-registration, old-tool deactivation, secret-free metadata/errors,
exact macro byte identity, standalone transpilation/loading, and compiled
accessor execution. A real daemon/socket/stream move test additionally passes
**1 / 0 (6 expectations)** and calls the newly owned command through the
registered Pi tool. Core TypeScript is clean.

Arc D ships these exact tested bytes embedded inside the compiled daemon via
the existing `read-source` macro and a live daemon-start assertion. There is
deliberately no public `tend/*` specifier, RPC route, droppable catalog entry,
installer, profile mutation, or UI/config change. This Arc D source-custody
change does not install or mutate a launchable Pi profile and does not claim
that separate placement work complete. No commit, staging, push, dependency
install, config access, cutover, or Arc-E work occurred;
`HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — raw wire and hand join (2026-08-04, uncommitted)

The final acceptance speaks literal HTTP request bytes through `node:net` and
the Unix-domain socket — no fetch client, private host object, or privileged
adapter hook. With only socket path plus the injected credential it discovers
the scoped tools, invokes `sessions.draw`, reads the ordinary canvas stream
through the renderer's production decoder, and renders the resulting session
with the actual shipped `SessionCard`. The context slot stays null; the agent
title and chip both land under `.session-card__slot--hand`, and the title wears
`session-card__agent-status`.

The first sandboxed run hit the expected UDS-listen EPERM; the authorized
rerun exposed that a raw client cannot wait for Bun to close a keep-alive
connection, so the test now completes from HTTP content-length/chunk framing
exactly as curl does. GREEN: the raw-wire/default-face join passes **1 / 0 (9
expectations)**. The Pi real-move proof and raw hand join together close the
adapter, wire, ownership-following, and rendering acceptance without changing
the 0.1.7 component source or copy. No commit, staging, push, dependency
install, config access, cutover, Arc-E work, or UI/copy change occurred;
`HANDOFF.md` remains unread and untouched.

## Arc D ticket 14 — builder final gate (2026-08-04, uncommitted)

The cleanup pass removed duplicate identity lookup and redundant router scope,
kept scope at the daemon boundary plus durable execution recheck, and pinned
Pi's lowercase/underscore 64-character name law. It also found the cross-owner
replay defect recorded above before the gate. No public route, module
specifier, droppable entry, installer, UI/copy, settings, or native bridge
change was needed.

Final builder evidence: the focused seven-file regression is **156 / 0 (1,027
expectations before the final two Pi-name pins)**; the complete suite is **605
Bun / 0 fail (2,529 expectations across 36 files)**; core and UI TypeScript
are clean; the daemon sidecar compiled to `/tmp/tend-arc-d-daemon` with the
embedded adapter source; the production renderer build transformed 1,803
modules with only the existing >500 kB advisory; and **63 Cargo / 0 fail**
passed with a temporary target. The first sandboxed Vite and Cargo attempts
hit their expected transient-cache / UDS-bind EPERMs and passed on authorized
reruns. `git diff --check` is clean.

Branch/HEAD remain `claude/fresh-canvas` at exact Arc-C base
`2de86005e39d139810372458b2cf83f609d89d81`. No stage, commit, push, dependency
install, config access, cutover, Arc-E work, or unrelated-file action occurred.
The concurrently present untracked `HANDOFF.md` remains unread and untouched;
custody stays with root for its independent simplify/review and explicit-path
commit.

## Arc D ticket 14 — mandatory simplifier checkpoint (2026-08-04, uncommitted)

The complete builder diff was reviewed through reuse, quality, and efficiency
lenses against the Arc D plan, spec, ticket, and acceptance surface. Accepted
simplifications keep the public verb projection static, expand each immutable
command schema once at activation, route authenticated direct verbs through a
token-bound `SessionHost` facade, and consolidate the walking-skeleton setup
without collapsing distinct wire, identity, commit-race, adapter, or renderer
proofs. The Pi adapter now reuses unchanged registrations, coalesces refresh
bursts to current plus one trailing refresh, makes post-shutdown settlements
inert, detects name collisions, preserves non-Tend active tools, backs stream
reconnect off from 250 ms through 5 s, and uses a 128-bit lowercase name
suffix. Focused Pi failures pinned the old 40-bit suffix, redundant
registration, 22-refresh burst, and stale post-shutdown registration before
the corrected adapter/source suite passed **7 / 0 (32 expectations)**.

The authorization review found a more important retry-law correction. A
credential-scoped namespace — one-way credential epoch, exact procedure, and
invocation id, with no raw token or session id — may recover an exact stored,
completed, or in-flight answer before active identity resolution. Only a miss
may start new work, and it synchronously resolves durable current identity and
scope immediately before dispatch. This preserves safe retry after a
successful self-kill while preventing a stale credential from changing
procedure, entering with a new invocation, or causing a new write. It also
leaves Arc C's user invocation ids and retained reload/acknowledgement/atomic
activation paths unchanged. The corrected RED was **0 / 3**: replay lookup
followed identity, revived exact old replay refused, and a lost self-kill
response could not be recovered. GREEN is **3 / 0 (26 expectations)**,
including literal abandoned UDS bytes, exact old replay after revive, and
stale/unknown no-new-work pins. This checkpoint supersedes the earlier tracer
wording that required identity before every replay lookup and treated every
old-token replay as invalid; §7 now records the precise law.

Final verification: the full daemon suite is **36 / 0 (644 expectations)**,
including retained answer, acknowledgement, restart, pruning, store-failure,
and atomic `host.reload` coverage; all directly adjacent Arc D suites total
**225 / 0**; the complete repository suite is **609 / 0 (2,556 expectations
across 36 files)**. Core and UI TypeScript are clean. The sidecar build embeds
the exact tested adapter source, the renderer build transforms 1,803 modules
with only the existing >500 kB advisory, and Cargo is **63 / 0** using a
temporary target. `git diff --check` is clean. Ticket 14 is resolved with its
answer recorded.

Branch/HEAD remain `claude/fresh-canvas` at exact Arc-C base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. There was no
commit, push, dependency install, config/profile access, cutover, Arc E,
UI/copy, settings, native bridge, public adapter module, or unrelated-file
action. The untracked `HANDOFF.md` remains unread, untouched, and excluded.

## Arc D ticket 14 — independent adversarial final review (2026-08-04, uncommitted)

**NO-GO: 5 MUST, 0 SHOULD.** The exact simplified uncommitted diff was
reviewed independently against the plan, spec, ticket, replay/retention law,
SDK/procedure/schema agreement, credential and ownership boundaries, embedded
Pi lifecycle, raw UDS joins, and 0.1.7 visual face. The authoritative report
is `/private/tmp/tend-arc-d-final-go-review.md`.

The five blockers are: (1) raw user invocation ids share a colliding durable
namespace with computed agent replay keys, allowing a tokenless retained
`host.reload` receipt to be replayed and acknowledged as authenticated
`sessions.kill` without running kill; (2) the public strict SDK schemas are
not the runtime validator — notably `launch.env` advertises an object but an
array is accepted and recorded with numeric keys, while schema-valid empty
display names are refused later; (3) a legal computed `__proto__` command
field is advertised as required but mutates the decoded object's prototype
and disappears from own keys; (4) Pi discovery calls receive no abort signal,
so shutdown leaves a stalled `session_start` pending; and (5) one transient
move-refresh failure is swallowed without retry, leaving old-owner tools
active and new-owner tools absent indefinitely while the stream remains open.

Required gates are otherwise green after authorized reruns of sandbox-only
UDS/build EPERMs: focused Bun **241 / 0 (1,411 expectations)**; complete Bun
**609 / 0 (2,556 expectations)**; core and UI typecheck; sidecar and production
renderer builds; Cargo **63 / 0**; embedded-source identity; static
token/public-surface/scope audit; and `git diff --check`. Agent-browser smoke
of `cards` light 1440×900, `cards-dark` 1440×900, and responsive 720×900
found the context print plus agent hand intact, all semantic controls present,
no horizontal overflow, no page errors, and no visible light/dark regression.
Screenshots are under
`/tmp/agent-browser-smoke/tend-arc-d-review/screenshots/`.

Branch/HEAD remain `claude/fresh-canvas` at exact Arc-C base
`2de86005e39d139810372458b2cf83f609d89d81`; the index remains empty. No
production/test code, commit, push, dependency, Tend/user config, cutover,
Arc E, or unrelated file was touched. The unrelated untracked `HANDOFF.md`
remained unread, untouched, untracked, and excluded. Ticket 14 must not be
marked GO until all five MUST findings are corrected and the adversarial
reproductions and full gates are rerun.

## Arc D final-review repair — M1 replay namespaces (2026-08-04, uncommitted)

MUST-01 is repaired test-first. The invariant is that every stored, in-flight,
completed, retained, and acknowledged invocation identity is disjoint by
caller kind; agent identities are additionally disjoint by one-way credential
epoch and exact procedure, for every non-empty caller id including delimiters
and prototype names.

RED: the review's real-UDS collision was made permanent. A tokenless retained
`host.reload` used the old computed agent-kill key as its raw id; the
authenticated `sessions.kill` acknowledgement returned that reload receipt
instead of `{}` and consumed its lease. GREEN: user and agent identities are
now injective JSON tuples with distinct first elements. The user tuple carries
the raw id; the agent tuple carries only the one-way epoch, exact procedure,
and raw id, never the credential. The same regression now proves the agent
cannot see or acknowledge the user receipt, the kill executes exactly once,
and the user still replays the retained reload exactly.

The full daemon suite passes **40 / 0 (671 expectations)** over real temporary
Unix sockets. It also pins identical user/agent raw ids for `toString`,
`constructor`, and `__proto__`, while the existing cross-procedure, lost
self-kill, revive-epoch, restart, pruning, store-failure, and atomic retained
reload matrices remain green. No migration is added: cutover remains the
plan's fresh start. No commit, staging, push, config access, cutover, Arc E,
UI/copy, or unrelated-file action occurred; `HANDOFF.md` remains unread and
untouched.

## Arc D final-review repair — M2 executable tool schemas (2026-08-04, uncommitted)

MUST-02 is repaired test-first. The invariant is one executable built-in input
contract: the adjacent nine-entry `TEND_TOOL_DEFINITIONS` data is both the
standard JSON Schema served to programs and the decoder used before verb
implementation, including context-side SDK calls that do not traverse RPC.

RED 1: `sessions.spawn` accepted `launch.env: ["array-value"]`, recorded a
numeric environment key, and resolved. GREEN 1: a small deep decoder for the
existing `ToolJsonSchema` subset now distinguishes arrays from plain records,
recurses through properties/items/typed additional properties, rejects unknown
keys, returns null-prototype records, and leaves only opaque draw/card values
unread. RED 2: the advertised display-name node lacked its non-empty, 80-
character, trimmed-one-line constraints and executable lacked non-empty.
GREEN 2: standard `minLength`, `maxLength`, and `pattern` constraints now state
and enforce those existing laws. RED 3: all seven nested launch failures used
new generic decoder messages. GREEN 3: the one decoder reuses the established
launch/display refusal sentences exactly.

All nine implementations are constructed by walking that same list and are
pinned against missing/extra/duplicate/prototype names. Verb arms receive
decoded input and retain only authority/business work; the former manual key
and type lists are gone. `SessionHost` projects only credential/context-implied
targets from the same spawn schema, so in-process context code cannot pass an
env array that the wire refuses. Hostile parity coverage includes empty,
padded, multi-line and 81-character names; empty executable; array launch/env;
record/bad-item args; bad cwd/env values; unknown root/nested keys; and inert
prototype-named environment keys. The combined SessionHost/procedure/interface
matrix passed **117 / 0 (314 expectations)** before the final exact-copy pins;
those pins pass **7 / 0**. No product behavior or copy was added.

## Arc D final-review repair — M3 inert command fields (2026-08-04, uncommitted)

MUST-03 is repaired test-first. The invariant is that every legally declared
command field name remains inert own data at every depth: expansion and
decoding must agree for `__proto__`, `constructor`, and `toString`, without
prototype mutation or inherited lookup.

RED: a schema and input with all three names at the root and in a nested
object were advertised, but the decoded root had `Object.prototype`; assigning
`__proto__` into `{}` discarded the own value. GREEN: command decoding and
schema-property expansion now use null-prototype accumulators recursively.
The direct grammar regression proves both expanded property maps and both
decoded records have null prototypes, identical own keys, and identical JSON
data. A hosted context regression proves the exact schema is advertised from a
real activation and the command's `run` closure receives both records intact.
The focused prototype matrix passes **5 / 0 (14 expectations)**, including
the existing inherited-command refusal pins. No command language, route, copy,
or public module was added.

## Arc D final-review repair — M4/M5 Pi ownership refresh (2026-08-04, uncommitted)

MUST-04 and MUST-05 are repaired test-first. The lifecycle invariant is that
one Pi session/connection owns one discovery request and at most one retry
timer; shutdown or restart aborts and invalidates both. The ownership invariant
is that a canvas snapshot may represent a move, so the old Tend surface fails
closed immediately while non-Tend tools remain active, then bounded retry must
converge without another snapshot.

M4 RED: a never-settling injected `listTools` observed no signal; after
shutdown its `session_start` remained pending. GREEN: each connection owns a
real `AbortController`, every initial and refresh discovery receives its
signal, shutdown/restart abort it, stop the watcher, clear its timer, and make
late settlements inert. An abort-aware pending startup settles without a
registration. The default HTTP UDS POST path also removes its abort listener,
destroys response/request resources, and exposes only the existing generic,
token-free unavailable outcome.

M5 RED: after a move snapshot, one failed refresh left the Workers tool active
and never made the Reviewers tool available. GREEN: a snapshot immediately
removes Tend-owned active names while preserving non-Tend names. Failure
retries at 250 ms, 500 ms, 1 s, 2 s, 4 s, then a 5 s cap; success resets the
delay. Bursts coalesce into the current request plus at most one trailing
refresh, or the one already-owned retry timer. Deterministic tests pin the cap,
one-request/one-timer bound, failure→retry→new surface, success reset, burst
coalescing, shutdown request/timer cancellation, restart invalidation, and
stale settlement. The real daemon/stream move and embedded-source seam remain
green. Focused Pi/adapter/real-move evidence is **15 / 0 (96 expectations)**;
core and UI typechecks are clean. No dependency, profile/installer, route,
public module, UI/copy, or config change was made.

## Arc D final-review repair — resolved gate (2026-08-04, uncommitted)

All five independent-review MUST findings are repaired and permanently pinned.
The final nine-suite Arc C/D adjacency matrix is **257 / 0 (1,503
expectations)**: daemon replay/retention, strict built-in schemas and all nine
implementation arms, context-side SDK parity, null-prototype command fields,
Pi abort ownership, fail-closed retry convergence, exact embedded source, real
move refresh, and the raw agent/default-card join all remain green. The full
repository suite is **642 / 0 (2,682 expectations across 36 files)**. Core and
UI TypeScript checks pass. The exact tested adapter source builds into the
sidecar; the production renderer build transforms 1,803 modules with only the
existing >500 kB advisory; Cargo passes **63 / 0** with a temporary target;
and `git diff --check 2de86005e39d139810372458b2cf83f609d89d81` is clean.

The final static audit is clean. The approved 30-second and five-second
sentences, `Reload all contexts` visible/ARIA/tooltip text, empty-pending
reload refusal, draw/view/session refusals, and both retired-adapter console
prefixes remain exact; both retired product sentences are absent from
production. The raw credential lives only as the plan-required durable internal
session identity and at its process-environment and Bearer-header boundaries;
replay keys carry only its one-way epoch, and public snapshots and logs carry
neither. The adapter remains internal-only and byte-identical to the embedded
source. No package/dependency/lockfile, renderer source, native bridge,
public route/module/specifier, installer/profile, settings, UI/copy, cutover,
or Arc E scope changed.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config access, cutover, Arc E, or unrelated-file
action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded. Ticket 14 is resolved with the corrected
architecture and exact final evidence recorded.

## Arc D mandatory simplification and repair-quality gate (2026-08-04, uncommitted)

A fresh full-diff reuse/quality/efficiency review leaves zero known MUST or
SHOULD findings. It found two additional runtime boundary defects test-first:
a hosted command correctly received null-prototype `__proto__` data, but its
returned JSON lost those own fields because `toJsonPaint` copied objects into
`{}`. The hosted regression went red at both root and nested depth; the JSON
normalizer now copies into a null-prototype record and the exact echoed shape
stays intact recursively. Separately, a cyclic command result entered the
shared JSON copy without draw's preflight and overflowed the stack. The shared
copy now detects recursive ancestry and answers the same root-named cycle
sentence; direct BigInt/function paths, thrown `toJSON` errors, and draw's
existing preflight semantics are pinned unchanged. JSON-faithfulness pins also
prove each encountered value invokes `toJSON` at most once: a self-return or a
replacement object carrying its own hook serializes that replacement's body,
while nested values still receive their own hook normally.

Three behavior-preserving simplifications landed. The three-segment dynamic
command route and agent-token forwarding now have one resolver shared by the
daemon entry and real-wire fixture, with the grammar pinned directly. The two
raw HTTP fixtures share one exact request-byte builder. The unused
`isSessionDisplayName` implementation left after executable JSON Schema took
over that law was removed. The command decoder remains deliberately separate
from the generic built-in schema decoder: the attempted unification changed
the established root/nested refusal sentences, unknown-key precedence, and
schema-defined decoded key order. Those laws are now exact regression pins.
Likewise, the atomic reload-receipt transform remains local to hosting because
it must join activation publication inside one writer callback, while the
ordinary daemon store owns asynchronous no-op detection, bounded pruning, and
retention recovery. Sharing those functions would merge distinct transaction
laws rather than remove duplication.

Two apparent authority/efficiency opportunities were also rejected after
checking the plan's laws. Authenticated `sessions.attach` and
`sessions.archived` remain reads because §7 makes every read open to any socket
holder; refusing only the authenticated spelling would not narrow access. A Pi
snapshot continues to fail closed for every Tend-owned tool because the
snapshot may carry a move, deletion, or credential invalidation; retaining a
previously stable direct tool would advertise a surface that is no longer
known current. Non-Tend tools stay active and bounded retry converges the new
surface.

Final evidence: the nine-suite Arc C/D adjacency matrix passes **260 / 0
(1,527 expectations)** and the complete Bun suite passes **649 / 0 (2,712
expectations across 36 files)**. Core and UI TypeScript checks pass. The
sidecar build embeds the exact tested adapter bytes; the production renderer
build transforms 1,803 modules with only the existing >500 kB advisory; Cargo
passes **63 / 0** from a temporary target. `git diff --check
2de86005e39d139810372458b2cf83f609d89d81` and the approved/retired-copy,
credential, adapter-source, public-surface, and scope audits are clean.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config access, cutover, Arc E, or unrelated-file
action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded.

## Arc D repair final independent adversarial review — NO-GO (2026-08-04, uncommitted)

The authoritative independent verdict is **NO-GO: 2 MUST, 0 SHOULD**. First,
global Bearer parsing rejects malformed/unknown credentials before dispatching
`sessions.archived` and `sessions.attach`, so an irrelevant header gates reads
that §7 explicitly makes open to every socket holder. Second, production
command-result normalization calls `toJSON` without JSON's property-key
argument; valid root, nested, and array results that serialize natively with
keys `""`, `"nested"`, and `"0"` instead refuse because the hook receives
`undefined`. Ticket 14 is therefore reopened to `ready-for-agent`; its prior
Answer/history is retained.

All five prior MUST repairs independently pass. The focused matrix is **260 / 0
(1,527 expectations)**; the full Bun suite is **649 / 0 (2,716 expectations
across 36 files)**; core/UI typechecks, sidecar and renderer builds, Cargo
**63 / 0**, diff/copy/credential/public-surface/scope audits, and required
light/dark/responsive browser smoke all pass. Branch/HEAD remain
`claude/fresh-canvas` at `2de86005e39d139810372458b2cf83f609d89d81`; the
index is empty. No implementation, commit, push, config/profile access,
cutover, Arc E, or unrelated-file action occurred. The authoritative report is
`/private/tmp/tend-arc-d-repair-final-go-review.md`.

## Arc D second independent-review repair — resolved (2026-08-04, uncommitted)

Both MUST findings in the authoritative report
`/private/tmp/tend-arc-d-repair-final-go-review.md` (SHA-256
`3ccf2b4a16194a0b6362ebd45ac6184b29a00cfa3e8a7c6ba36f481560fa20bd`)
are repaired test-first. Ticket 14 is resolved again with both defects and all
previous Arc D laws green.

- **MUST-01 — globally open reads:** the real temporary-UDS regression was
  RED because malformed, unknown, and stale bearer values returned the
  credential refusal on `sessions.archived`. The daemon now classifies the
  exact `sessions.archived` and `sessions.attach` routes before reading an
  irrelevant Authorization header and always uses the open/user replay
  namespace. GREEN proves identical success and procedure-refusal behavior
  for absent, valid, malformed, wrong-scheme, unknown, and stale bearers; both
  reads replay through one header-independent invocation namespace. `tools`
  plus representative direct, command, and host writes remain fail-closed,
  and neither read responses nor invocation keys disclose either credential.
- **MUST-02 — JSON `toJSON` keys:** direct and hosted REDs threw
  `the command result.rootKey is a undefined, which JSON cannot carry.`; the
  real-wire RED returned 400 for the same otherwise-valid result. The existing
  single JSON walk now passes `""` at its root, the object property name, and
  `String(index)` for arrays. GREEN is exact at direct, real-hosted, and
  real-UDS command boundaries. Self-return, distinct hook-bearing replacement,
  Date, prototype-named fields, true cycles versus shared references,
  BigInt/function path errors, thrown hooks, and draw's blanket
  `JSON.stringify` preflight/refusal copy all remain pinned. A replacement
  hook is not re-entered at its replacement root; nested and repeated shared
  encounters each receive their own key exactly once.

Final evidence: the focused ten-file Arc C/D adjacency matrix passes **278 / 0
(1,592 expectations)**; the complete Bun suite passes **654 / 0 (2,755
expectations across 36 files)**. Core and UI TypeScript checks pass. The
sidecar build embeds the exact tested adapter source; the production renderer
build transforms 1,803 modules with only the existing 612.01 kB advisory;
Cargo passes **63 / 0** with clean zero-test main/doc targets from a temporary
target. `git diff --check 2de86005e39d139810372458b2cf83f609d89d81`
and the approved/retired-copy, credential/log, adapter-source, public-surface,
and scope audits are clean.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config/profile access, cutover, Arc E, UI/copy,
settings, native bridge, public adapter module/specifier, or unrelated-file
action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded.

## Arc D second-repair mandatory simplification and repair-quality gate — resolved (2026-08-04, uncommitted)

The required fresh reuse / quality / efficiency review is complete over the
entire repaired Arc D diff. One additional JSON-faithfulness defect family was
reproduced RED and repaired surgically. `toJsonPaint` first collected every
property value and only then serialized them, so a later getter could observe
state from before an earlier property's `toJSON` hook; the focused RED saw `0`
where native JSON and the required walk saw `1`. A distinct replacement also
had its hidden `toJSON` getter read even though replacement-root hook
suppression required zero reads; that RED threw the getter's sentinel error.

GREEN keeps ancestry and the root refusal path in one local recursion closure,
snapshots only `Object.keys`, and reads each property immediately before its
recursive serialization. When a hook returns a distinct replacement, the walk
does not inspect that replacement's hidden or inherited hook; an enumerable
`toJSON` key is still reached in ordinary key order, with a function omitted
and data preserved. This both restores JSON's observable order and removes the
intermediate entries allocation. The two new pins pass alongside exact root /
property / array-index keys, one hook call per encounter, self-return,
distinct replacement, nested and shared hooks, arrays, Date, prototype fields,
true ancestry cycles, BigInt/function path refusals, thrown hooks, and draw's
unchanged blanket `JSON.stringify` preflight and refusal copy.

The separate auth audit remains clean: only exact `sessions.archived` and
`sessions.attach` classify as globally open before bearer parsing, and all
absent, valid, malformed, wrong-scheme, unknown, and stale headers share their
open/user replay namespace. `tools`, direct writes, commands, and host writes
remain strict. Exact three-segment command routing cannot be reached through a
name or prefix lookalike, and `agentMayCall` has no dead read branch. The nine
write definitions remain the single built-in procedure/schema taxonomy;
command declarations remain their own live schema source. No public read
registry or speculative abstraction was added.

The original five repairs, the second review's two repairs, dynamic routing,
atomic reload publication and durable replay, schema/runtime parity, inert
prototype fields, Pi abort ownership and bounded retry convergence, exact
embedded-source custody, and the raw agent/default-card join all remain green.
The command decoder and atomic reload transform remain deliberately separate
from helpers whose error-order and transaction/pruning laws differ. The plan
and existing Arc D placement need no new law or Arc-G entry.

Final evidence: the focused ten-file Arc C/D adjacency matrix is **280 / 0
(1,594 expectations)**; the full suite is **656 Bun / 0 fail (2,758
expectations across 36 files)**. Core and UI TypeScript checks pass. The
sidecar build embeds the exact tested Pi source; the production renderer build
transforms 1,803 modules with only the existing 612.01 kB advisory. Cargo is
**63 / 0** with clean zero-test main/doc targets from a temporary target.
`git diff --check 2de86005e39d139810372458b2cf83f609d89d81` and the
approved/retired-copy, credential/log, embedded-source, public-surface, scope,
Arc-placement, and custody audits are clean.

Ticket 14 remains resolved with zero known MUST or SHOULD findings. Branch and
HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config/profile access, cutover, Arc E, UI/copy,
settings, native bridge, public adapter module/specifier, or unrelated-file
action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded.

## Arc D second-repair final independent adversarial review — NO-GO (2026-08-04, uncommitted)

The authoritative verdict is **NO-GO: 2 MUST, 0 SHOULD**. First, direct agent
self draw and kill retain the context captured at pre-dispatch identity
resolution as an ownership wall. If the same session/token moves before the
serialized commit, a queued draw refuses at the destination and a held kill
kills the external process but refuses removal, leaving the moved record dead.
Agent self authority must follow its unchanged session/token/incarnation;
only command reach follows the durable current owner. Second, command-result
normalization still diverges from JSON: boxed Number/Boolean/String results
lose their primitive values, boxed BigInt silently becomes `{}` instead of
refusing, and an array's user-overridable `.map` can replace the serialized
answer. Ticket 14 is reopened to `ready-for-agent`; its Answer/history is
retained.

All original and intervening repair findings remain green. The focused
ten-file matrix is **280 / 0 (1,595 expectations)**; the full Bun suite is
**656 / 0 (2,758 expectations across 36 files)**. Core/UI typechecks, sidecar
and 1,803-module renderer builds, Cargo **63 / 0**, diff/copy/credential/log/
embedded-source/public-surface/scope/placement audits, and required
light/dark/responsive browser smoke all pass. The visual artifacts are under
`/private/tmp/agent-browser-smoke/tend-arc-d-second-repair-final/screenshots/`
and were inspected.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No
implementation or test code, commit, push, dependency install, Tend
config/profile, cutover, Arc E, UI/copy, settings, native bridge, public
adapter module/specifier, or unrelated file was changed. The unrelated
untracked `HANDOFF.md` remains unread, untouched, untracked, and excluded.
The authoritative report is
`/private/tmp/tend-arc-d-second-repair-final-go-review.md`.

## Arc D third independent-review repair — resolved (2026-08-04, uncommitted)

Both MUST findings in the authoritative report
`/private/tmp/tend-arc-d-second-repair-final-go-review.md` (SHA-256
`44797dc922967cdaf1c8134f0d62d77e7fd179da28c428c5c904d60d4f3e90d7`)
are repaired test-first. Ticket 14 is resolved again with zero known MUST or
SHOULD findings and every prior Arc D law still green.

- **MUST-01 — direct self authority follows a move:** deterministic RED
  enqueued a user move before an authenticated self draw. The move fulfilled,
  but the draw rejected because the agent facade reused its pre-dispatch
  `workers` context as an ownership wall. A second RED held the terminal
  adapter's kill, moved the session, then released it: external kill succeeded
  but record removal rejected and compensation left the destination record
  dead. GREEN removes only that captured context wall from `agentVerbs`.
  Session id plus the token rechecked against the current record, and kill's
  existing terminal-incarnation CAS, remain the self authority. The queued
  draw now writes the destination record's agent slot and the held kill removes
  the moved record. Context `verbsFor` still supplies and rechecks its owner
  wall; hosted commands still resolve the durable current owner. Mismatched
  tokens and revived credential/incarnation epochs remain closed.
- **MUST-02 — native boxed values and intrinsic array walking:** direct RED
  returned `{}` for boxed Number/Boolean/String, silently accepted boxed
  BigInt, and threw a hostile array's `map` getter. The real hosted command
  threw `array map was read`; the unrestricted real-UDS command returned 400
  instead of the valid result's 200. GREEN applies the original value's
  `toJSON` once and then uses captured Number/Boolean/String/BigInt
  `prototype.valueOf` intrinsics to read genuine internal slots. Cross-realm
  wrappers work, spoofed `valueOf` is irrelevant, replacement-root hook
  suppression remains exact, and boxed BigInt reaches the existing path-named
  refusal. Arrays snapshot `length` once and walk indices with a plain loop;
  they never read public `map`, iterators, or species, while sparse holes and
  inherited indices keep their prior behavior. A final focused RED used an
  actual-array proxy whose second length read changed the bound; the
  single-snapshot walk is GREEN.

Final evidence: the focused ten-file Arc C/D adjacency matrix is **289 / 0
(1,631 expectations)**; the full suite is **665 Bun / 0 fail (2,793
expectations across 36 files)**. Core and UI TypeScript checks pass. The exact
tested Pi source builds into the sidecar; the production renderer build
transforms 1,803 modules with only the existing 612.01 kB advisory. Cargo is
**63 / 0** with clean zero-test main/doc targets from the temporary target
`/private/tmp/tend-arc-d-third-cargo.dETeRz`. Sandboxed real-UDS, renderer,
and Cargo attempts encountered only the expected Unix-socket or generated-file
EPERM; each was rerun unrestricted against the same source and passed.

`git diff --check 2de86005e39d139810372458b2cf83f609d89d81` and the
approved/retired-copy, credential/log, exact embedded-source, public-surface,
scope, Arc-placement, and custody audits are clean. The repair changes no
plan law and needs no new ADR: it implements §5's existing direct-reach and
current-owner command rules and §7's JSON answer contract. No package,
dependency, lockfile, renderer source, native bridge, public route/module/
specifier, installer/profile, settings, UI/copy, cutover, or Arc E change was
made.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config/profile access, cutover, Arc E, or unrelated-
file action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded.

## Arc D third-repair mandatory fresh simplification gate — resolved (2026-08-04, uncommitted)

A mandatory fresh simplification/repair-quality pass re-read the authoritative
Arc D plan and exact baseline-to-working-tree implementation, including all
untracked adapter source and tests. Ticket 14 remains resolved with **0 MUST,
0 SHOULD**. The pass found two concrete parity edges test-first and repaired
both without changing an Arc law or adding a public surface.

- **RED — array paint observed a non-native public hook:** an actual-array
  proxy with valid numeric values and a throwing `has` trap serialized under
  native JSON but failed in `toJsonPaint`, because presence was tested before
  each indexed read. **GREEN:** the walk reads the value first and consults
  presence only when the read yields `undefined`. Ordinary present entries no
  longer touch `has`; sparse holes still remain holes, while Tend's deliberate
  refusal of explicit `undefined` stays intact.
- **RED — schema/runtime arrays still trusted `map`:** a context-side spawn
  could run a hostile launch-args `map` getter, and the command decoder did the
  same. Sparse typed command input also skipped the hole instead of refusing
  its `undefined` value. **GREEN:** one private `decodeArrayItems` primitive
  snapshots length, reads every index, and feeds both built-in-tool and command
  decoders. It invokes no public `map`, iterator, or species hook and reports a
  sparse typed hole at the exact indexed path.
- **Simplification — brand selection and direct authority:**
  `boxedPrimitiveOf` now uses Node's cross-realm, spoof-resistant
  boxed-primitive predicates before calling the one captured intrinsic it
  needs, instead of catching four expected brand errors for every ordinary
  object. Boxed non-finite Number, BigInt, and Symbol behavior is pinned.
  `SessionHost.agentVerbs` now accepts only session id plus credential; context
  id remains routing data for context verbs, scoped tool discovery, and hosted
  commands, not direct self-write authority.

The three focused REDs failed as intended (**116 pass, 3 fail, 330
expectations**) and turned GREEN at **119 / 0 (337 expectations)**. The final
ten-file Arc C/D adjacency matrix is **292 / 0 (1,642 expectations)** and the
complete suite is **668 Bun / 0 fail (2,804 expectations across 36 files)**.
Core and UI TypeScript checks pass. The exact tested Pi source builds into the
sidecar; the production renderer transforms 1,803 modules with only the
existing 612.01 kB advisory. Cargo is **63 / 0** with clean zero-test main/doc
targets from `/private/tmp/tend-arc-d-third-repair-simplify-cargo`.

Sandboxed real-UDS, renderer, and Cargo attempts encountered only Unix-socket
or generated-file EPERM and were rerun unrestricted against the same source.
`git diff --check 2de86005e39d139810372458b2cf83f609d89d81` and the
approved/retired-copy, credential/log, exact embedded-source, public-surface,
scope, Arc-placement, and custody audits are clean. The required prior report
still hashes to
`44797dc922967cdaf1c8134f0d62d77e7fd179da28c428c5c904d60d4f3e90d7`.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No commit,
push, dependency install, config/profile access, UI/copy, settings, native
bridge, public adapter module/specifier, cutover, Arc E, or unrelated-file
action occurred. The unrelated untracked `HANDOFF.md` remains unread,
untouched, untracked, and excluded.

## Arc D third-repair final independent GO review (2026-08-04, uncommitted)

The mandatory brand-new adversarial review is complete with **GO: 0 MUST,
0 SHOULD**. Intent reconstruction was confirmed before the audit continued.
The exact base-to-working-tree implementation, all untracked adapter source,
the complete prior report chain, and every historical defect family were
reviewed independently. No new correctness, security, architecture,
lifecycle, or quality defect was reproduced.

Fresh evidence is green: the ten-file Arc C/D matrix passed **292 / 0** in two
confirmation runs; the full suite passed **668 / 0** across 36 files; core and
UI TypeScript checks passed; the exact tested Pi source built into the
sidecar; the renderer built 1,803 modules with only the existing 612.01 kB
advisory; Cargo passed **63 / 0** with clean main/doc targets; and
`git diff --check 2de86005e39d139810372458b2cf83f609d89d81` is clean.
Sandboxed Unix-socket attempts encountered only EPERM and passed against the
same source once local-socket permission was granted.

A fresh compiled-sidecar probe joined the production executable, hosted
context bundle, and raw UDS route. Root `toJSON` replacement,
null-prototype data, cross-realm boxed Number/Boolean/String, and an array with
a throwing public `map` getter produced the exact expected JSON; nested boxed
BigInt was refused at `command result.nested[0]`. The approved/retired-copy,
credential/log, exact embedded-source, public-surface, scope, placement, and
custody audits are clean.

Required browser smoke passed and was visually inspected at light 1440×900,
dark 1440×900, and light 720×900. The labelled Tend canvas, both labelled
regions/headings, search, and all 19 buttons remain exposed; no horizontal or
out-of-bounds overflow, page error, or unexpected console error was present.

The authoritative report is
`/private/tmp/tend-arc-d-third-repair-final-go-review.md`. Branch/HEAD remain
`claude/fresh-canvas` at exact base
`2de86005e39d139810372458b2cf83f609d89d81`; the index is empty. No
implementation, commit, push, dependency install, config/profile access,
cutover, Arc E, UI/copy, settings, native bridge, public module/specifier, or
unrelated-file action occurred. The unrelated untracked `HANDOFF.md` remains
unread, untouched, untracked, and excluded.

## Arc D root gate and commit readiness (2026-08-04)

Root independently accepted the fresh adversarial **GO: 0 MUST, 0 SHOULD**
report at SHA-256
`21316c04c0d4083ea0ea38f799c2cd5cf1ebd762af84918e3b827b99e5e28343`.
The complete suite passed **668 / 0** across 36 files; focused embedded Pi
adapter/source identity passed **12 / 0**; core and UI TypeScript checks,
sidecar and renderer production builds, Cargo **63 / 0**, and base-relative
`git diff --check` all passed.

Root browser smoke and visual inspection passed for `cards` light and dark at
1440x900 and light at 720x900. The labelled canvas, two regions/headings,
search, all 19 buttons, three context-print slots, and three agent-hand slots
remain present with no clipping, horizontal overflow, page errors, or
unexpected console errors. Evidence is under
`/private/tmp/agent-browser-smoke/tend-arc-d-root/screenshots/`; the complete
gate is `.scratch/rebuild/gate-arc-d.md`.

Arc D is ready for an explicit-path commit. Branch and HEAD remained
`claude/fresh-canvas` / `2de86005e39d139810372458b2cf83f609d89d81` and the
index remained empty through the gate. No push, cutover, dependency install,
Tend/user configuration access, or Arc E implementation occurred. The
unrelated untracked `HANDOFF.md` remained unread, untouched, and excluded.

## Arc E builder start — tickets 15–16 (2026-08-04)

The dedicated Arc E builder started from exact committed HEAD `798c8f5b` on
`claude/fresh-canvas`. Ticket 15 is claimed; ticket 16 remains
`ready-for-agent` and blocked by 15. Repository law, the two tickets, the
base-developer / TDD / test-writing / testing-strategy / frontend-design
guidance, and the React guidance have been read. The first active tranche is
analysis only: inventory every visible string and consequential template
behavior, inspect archive donors with `git show`, and ask Brian for one compact
approval before any wording lands. No template source, UI copy, dependency,
config, install, cutover, commit, stage, or push has changed.

The exact Arc E visible-copy and consequential-behavior proposal has now been
sent to Brian through the root agent. Implementation is holding at the
required approval boundary with the goal active; shipped source and tests
remain unchanged while awaiting Brian's decision.

Brian approved one proposal change: the former `starter` template is now
directory/context id `shells` with visible title `Shells`. Its proposed
`Open shell` button, `Shell` session name, and `No shell sessions.` empty
state remain unchanged. No other Arc E copy or product choice is approved
yet, so implementation remains paused.

Brian approved the complete proposal with that rename. The archive-proven
`SessionCard.trailing` seam went RED at **37 / 38** and GREEN at **38 / 38**.
Shells went RED on its absent owned source/view and GREEN at **3 / 3**;
Workers went RED on its absent Linear/context/view modules and GREEN at
**7 / 7**. The examples TypeScript project is clean. Ticket 15 is resolved:
both directories contain full source, living behavior tests, and rendered
visual assertions. Ticket 16 is now claimed. No install, config access,
cutover, commit, stage, push, or unrelated-file action occurred.

Planner, PR Babysitters, and PR Reviewers are complete. Their focused REDs
named the absent source/view modules; the first GREEN passes were **8 / 8**,
**7 / 7**, and **10 / 10**. A fresh regression exposed the review-requested
feed's post-review drop: the existing reviewer session was killed before its
PR merged. That regression went RED with two failures and GREEN after the loop
began resolving already-known PRs by number, retaining open/closed work and
cleaning up only `MERGED` work. The final Arc E focused matrix is **80 / 0**
with 208 expectations across 17 files.

The complete Bun suite is **711 / 0** with 2,944 expectations across 52 files.
Core, UI, and examples TypeScript checks pass; the sidecar build passes; the
production renderer builds 1,803 modules with only its existing 612.02 kB
advisory; Cargo is **63 / 0** with clean zero-test main/doc targets; and
`git diff --check` is clean. Initial full-suite, sidecar, and Cargo attempts
hit only sandbox Unix-socket or atomic-rename EPERM; the identical commands
passed unchanged once granted the required local permission.

Browser smoke and visual inspection passed against the actual five example
views in the production Tend CSS at light 1440x900, dark 1440x900, and empty
light 720x900. A dedicated dense PR Reviewers viewport also passed: the
failing-CI card stays contained, Review transitions to disabled/reviewing,
document width equals viewport width, and there are no page errors or
unexpected console errors. Evidence is under
`/tmp/agent-browser-smoke/tend-arc-e-builder/`.

Tickets 15 and 16 are resolved. No install, Tend/user configuration access,
cutover, commit, stage, push, or unrelated-file action occurred. The unrelated
untracked `HANDOFF.md` remains unread, untouched, untracked, and excluded.

## Arc E simplifier pass — tickets 15–16 (2026-08-04, uncommitted)

The mandatory fresh simplifier reviewed the complete uncommitted Arc E diff,
preserving Brian's approved copy, the five template behaviors, the 0.1.7 face,
and the intentional §9 full-source boundary between independently copyable
templates. A separate read-only reuse/quality lens also inspected the complete
scope before implementation changes began.

Test-first regressions reproduced and fixed the following concrete defects:
concurrent Planner commands could spawn duplicate sessions; PR sessions could
be discarded when GitHub's list feeds briefly omitted an open PR; failed review
checkout cleanup killed its only retry handle; checkout symlinks could escape
the state root; partial `gh pr checkout` failures could leave a false-ready
workspace; PR-controlled files could collide with review control markers;
GitHub decoders accepted mismatched or fractional PR identities, unsafe URLs,
and unknown states; Linear decoders accepted unsafe URLs; a real project named
`No project` collided with the null-project lane; and a fork head could be
mistaken for a same-repository stack parent. CTA pending/failure recovery now
has living view coverage for Shells, Planner, and PR Reviewers.

The Arc E focused matrix is now **102 / 0** with 257 expectations across 17
files. The complete Bun suite passed **733 / 0** with 2,990 expectations across
52 files; core, UI, and examples TypeScript checks passed; the sidecar and
production renderer builds passed with only the existing 612.02 kB chunk-size
advisory; Cargo passed **63 / 0** with clean main/doc targets; and
`git diff --check` is clean. Initial sandboxed full-suite, sidecar, and Cargo
attempts hit only Unix-socket, tmux, generated-file, or Cargo-lock EPERM; the
same commands passed unchanged with the required local permission.

Targeted browser smoke passed at the actual template harness for populated,
empty, and dark states. Planner's project/no-project lanes, both PR stack
lanes, approved empty states, HTTPS links, and control availability were
present with no page or console error. Evidence is under
`/tmp/agent-browser-smoke/tend-arc-e-simplifier/`; the exact fork-collision
edge is covered by both PR view regressions.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the index is empty. No commit,
push, dependency install, Tend/user configuration access, cutover, or
unrelated-file action occurred. The unrelated untracked `HANDOFF.md` remains
unread, untouched, untracked, and excluded.

## Arc E final independent GO/NO-GO review (2026-08-04, uncommitted)

Decision: **NO-GO — 9 MUST, 0 SHOULD, 0 COULD**. The exact review target was
branch `claude/fresh-canvas` at base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`, with an empty index and the
simplified Arc E worktree diff. The authoritative report is
`/private/tmp/tend-arc-e-final-go-review.md`, SHA-256
`8856e06586c6d634a7d0c37c488b4455a152a618ba318241246c7a664c573f7a`.

Fresh adversarial probes found: reviewer control/root symlinks can truncate or
recursively delete outside data; forgeable ready markers trust stale or foreign
checkouts; Workers immediately archives a live worker after a successful
omitting feed; all Linear/GitHub children are unbounded and can wedge loop
shutdown; external identities/URLs lack repository/workspace provenance;
unbounded external titles violate Tend's 80-character display-name contract;
unknown CI enum values fail open as passing; copied living view tests retain a
private `ui/src/test-dom` dependency; and the populated PR Reviewers card has
severe action/content overlap at Tend's 780 px minimum width. The Workers
omission residual is explicitly **MUST and not acceptable**: the unpaginated
`first: 100` feed plus immediate negative reconciliation can kill a 101st or
temporarily omitted live worker before its ticket is done.

Fresh verification otherwise passed: the focused matrix is **110 / 0** with
380 expectations across 18 files; the complete Bun suite is **733 / 0** with
2,993 expectations across 52 files; core/UI/examples type checks, sidecar
build, renderer build, Cargo **63 / 0**, and `git diff --check` pass. Browser
smoke verified all five regions, exact approved copy, Plan/Review pending
states, links, stacks, CI chips, empty states, desktop light/dark, and console
cleanliness. The minimum-width failure is captured at
`/tmp/agent-browser-smoke/tend-arc-e-final/screenshots/populated-responsive-bottom-780x900.png`;
the complete browser evidence is in that screenshots directory.

This review changed no production code or tests. It wrote only this factual
progress entry and the report. No stage, commit, push, dependency install,
configuration access, cutover, or Arc F work occurred. The unrelated untracked
`HANDOFF.md` remained unread, untouched, untracked, and excluded.

## Arc E final-review repair active (2026-08-04, uncommitted)

Repair is active against the authoritative nine-MUST report at
`/private/tmp/tend-arc-e-final-go-review.md` (SHA-256
`8856e06586c6d634a7d0c37c488b4455a152a618ba318241246c7a664c573f7a`).
Tickets 15 and 16 have been returned from resolved to claimed while the
adversarial regressions and fixes are in progress. The branch remains
`claude/fresh-canvas` at base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the index remains empty.
No production implementation has changed yet. No stage, commit, push,
dependency install, Tend/user configuration access, cutover, Arc F work, or
unrelated-file action has occurred. The unrelated untracked `HANDOFF.md`
remains unread and untouched.

## Arc E final-review repair complete — tickets 15–16 (2026-08-04, uncommitted)

All nine MUST findings in the authoritative final review are repaired and
covered by focused regressions. Reviewer workspaces now use a private
repository-namespaced root, reject symlink/control-file substitution, pin and
revalidate filesystem identity around external commands and mutation points,
quarantine before bounded contained deletion, and trust only fresh atomic
readiness metadata after exact origin and PR-head verification. Workers exhaust
Linear pagination and archive an omitted session only after a point read
positively proves unassignment or completion. Every copied external-command
path now uses the same bounded, draining, TERM-then-KILL, always-reaped runner.

Linear and GitHub feeds now decode bounded hostile input fail closed, enforce
the configured Tend/TEN and GitHub repository provenance, reject duplicates,
and classify the complete allow-listed CI state matrix without treating future
states as passing. All external-work display names retain the full stable
ticket/PR identity and deterministically fit Tend's 80-code-unit contract,
including Unicode boundaries and title changes. Each of the five template
directories carries its own living DOM-test helper; the template proof copies
every directory outside the source tree, builds and loads the copied context,
bundles its view and living tests, and rejects imports back into the Tend
repository. At the 780 px minimum width, wide session grids collapse to one
column and authored/Tend actions wrap without covering content.

Test-first evidence includes the original adversarial failures for symlink and
mutation swaps, stale/foreign/wrong-head checkout reuse, paginated omission and
ambiguous disposition, hung/noisy/TERM-ignoring children, hostile external
records and unknown CI enums, 80/81+/Unicode names, independently copied test
imports, and the crowded reviewer layout. The repaired focused Arc E/runtime
matrix passes **241 / 0** with 999 expectations across 25 files. The complete
Bun suite passes **767 / 0** with 3,391 expectations across 55 files; aggregate
core/UI/examples TypeScript checks pass; Cargo passes **63 / 0** with clean
main/doc targets; sidecar and production renderer builds pass (the existing
612.10 kB chunk advisory remains); and `git diff --check` is clean. Initial
sandboxed attempts hit only tmux/socket, Cargo-lock, Bun temporary-rename, or
Vite temporary-file EPERM; each unchanged command passed with the required
local permission.

Real-browser verification at 780 px changed the populated wide grid from two
298 px columns with visible collisions to one 650 px column. The crowded #42
reviewer card has zero independent-control overlaps, zero overflow, every
control inside its card, and actual keyboard order `Open`, `Review`, `GitHub`,
`Rename`, `Archive`, `Kill`. Review pending is disabled with
`aria-busy="true"` and remains collision-free. Populated and empty states pass
at 1440 and 780 px in light and dark; clean reload has no page errors or
unexpected console errors. RED/GREEN and state-matrix evidence is under
`/tmp/agent-browser-smoke/tend-arc-e-m9/`.

Tickets 15 and 16 are resolved. Branch/HEAD remain `claude/fresh-canvas` at
exact base `798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the authoritative report
still hashes to
`8856e06586c6d634a7d0c37c488b4455a152a618ba318241246c7a664c573f7a`; the
index is empty. No commit, stage, push, dependency install, Tend/user
configuration access, cutover, Arc F work, or unrelated-file action occurred.
The unrelated untracked `HANDOFF.md` remains unread, untouched, untracked, and
excluded.

## Arc E managed-work and remaining review repair checkpoint (2026-08-04, uncommitted)

The public context SDK now has activation-owned `tend.manage`: `start` runs
synchronously, each admitted result has exactly one teardown, reload/removal/
shutdown close admission synchronously, and teardown drains within a fixed
five-second bound. Fulfilled work reports a generic teardown failure; rejected
or retired work preserves its primary outcome and emits only a sanitized
secondary diagnostic. The nine existing verbs and procedure/tool projection
remain unchanged.

All four copied command runners are bound to `tend.manage`; they drain stdout
and stderr, reap descendants, and escalate TERM to KILL without exposing a
public `AbortSignal`. Both GitHub list feeds now use explicit GraphQL cursor
pagination to exhaustion, cover 101-item snapshots, and reject later-page
failures, GraphQL errors, malformed/repeated cursors, incomplete nodes, and
partial check-rollup pages. Reviewer state roots canonicalize ancestor aliases
but require the final configured root and every Tend-owned repository namespace
component to be private, owner-held, actual directories; symlinked namespace
and outside-victim regressions pass.

The current focused lifecycle/runner/data/root matrix is **149 / 0** with 614
expectations across 9 files. The dedicated pagination matrix is **24 / 0**, the
workspace matrix is **17 / 0**, the copied process-lifecycle matrix is **6 / 0**,
and aggregate core/UI/examples TypeScript checks pass. Documentation/type-copy
ratchets and the final full gate/browser pass remain in the active final slice.
No commit, stage, push, dependency install, Tend/user configuration access,
cutover, Arc F work, or unrelated-file action occurred. The unrelated untracked
`HANDOFF.md` remains unread and untouched.

## Arc E managed-work final builder checkpoint (2026-08-04, uncommitted)

The approved activation-owned lifecycle is now implemented and documented as
public `tend.manage` without adding a tenth verb, tool, or procedure. Starts are
synchronous; cross-realm promises are assimilated; async starts are rejected;
and multiple, nested, reentrant, fulfilled, rejected, retired, and racing work
items each receive exactly one teardown. Reload, removal, and shutdown close
admission synchronously. Teardown is bounded at five seconds: fulfilled work
rejects with the generic speakable teardown failure, while rejected or retired
work preserves its primary outcome and emits only a sanitized secondary
diagnostic. A failing diagnostic sink cannot replace or stall that outcome.

All four copied external-command runners use that lifecycle and remain
byte-identical. They bound normal execution, drain both output streams with
caps, send TERM to the process group, escalate to KILL, and await drain and
reaping without exposing a public `AbortSignal`. Both GitHub list feeds use
explicit GraphQL cursor pagination to exhaustion and fail closed on later-page
failures, GraphQL errors, missing, malformed, empty, or repeated continuation
cursors, duplicate or incomplete nodes, non-open list results, and incomplete
status-rollup connections. Point reads remain `gh pr view`. Reviewer state-root
handling canonicalizes aliases above the configured boundary while requiring
the final configured root and every Tend-owned namespace component to be
private, owner-held, actual directories, with identity revalidation around
external commands and mutations.

The final unchanged full Bun command passes **799 / 0** with 3,498 expectations
across 56 files. Aggregate core/UI/examples TypeScript checks pass; the sidecar
and production renderer builds pass (with the existing 612.10 kB advisory);
Cargo passes **63 / 0** with clean main/doc targets; and `git diff --check` is
clean. Initial sandboxed runs encountered only the expected Unix-socket/tmux,
Cargo-lock, Bun atomic-rename, and Vite temporary-file permission boundaries;
the same commands passed unchanged with the required local permission. No
product failure was hidden or waived. The final targeted regression rerun
passes **168 / 0** with 824 expectations across 11 lifecycle, hosting, SDK,
documentation, copied-template, GitHub-pagination, process-runner, and
workspace-root files.

Real-browser verification covers all five context IDs, populated and approved
empty states, light and dark themes, and 1440 x 900 and 780 x 900 viewports.
At 780 px, the crowded PR #42 card has document, canvas, and viewport widths of
exactly 780 px; all six controls remain inside the card with zero overlap and
keyboard order `Open`, `Review`, `GitHub`, `Rename`, `Archive`, `Kill`. Pending
review is disabled with `aria-busy="true"` while retaining its label. Browser
errors are empty; the console contains only expected Vite/React development
messages. Evidence is under
`/tmp/agent-browser-smoke/tend-arc-e-managed-work/`.

A final reuse, quality, and efficiency audit found no additional repair: the
only production `Bun.spawn` calls are the four identical managed runners; no
template production path retains `processRunner`, a public `AbortSignal`, or
the old bounded `gh pr list` snapshot; and the independent full-source template
copies intentionally retain their local implementations. Tickets 15 and 16
carry the resolved answers and this result is ready for fresh independent
review.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`. The authoritative report still
hashes to
`8856e06586c6d634a7d0c37c488b4455a152a618ba318241246c7a664c573f7a`; all four
managed command runners hash to
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`; and the
index remains empty. No commit, stage, push, dependency install, Tend/user
configuration access, cutover, Arc F work, or unrelated-file action occurred.
The unrelated untracked `HANDOFF.md` remains unread, untouched, untracked, and
excluded.

## Arc E post-managed-work fresh simplification checkpoint (2026-08-04, uncommitted)

The mandatory brand-new simplifier reviewed the complete uncommitted Arc E
diff through separate reuse, quality, and efficiency/correctness lenses. The
five independently copyable contexts, optional `SessionCard.trailing` seam,
managed-work lifecycle and hosting integration, four copied command runners,
external decoders and pagination, reviewer workspace ownership, public type /
tool ratchets, documentation, responsive repair, and visual harness were all
included. Two concrete defects were reproduced RED and repaired surgically:

- A completed reload discarded the superseded activation's still-pending
  managed-work drain. A shutdown beginning in that window could therefore
  resolve before the old teardown, despite the public law that shutdown drains
  every admitted teardown. Hosting now keeps every retired managed drain
  reachable until settlement and includes that set in the final shutdown
  barrier. The deterministic reload-then-stop regression failed when stop won
  the next event-loop turn, then passed only after the old teardown was
  released.
- Both GitHub cursor loops rejected repeated cursors but admitted an unbounded
  sequence of unique continuation cursors. A faulty or hostile feed could keep
  one activation spawning bounded children forever. Both copied PR feeds now
  exhaust normal results within the same fixed 1,000-page safety bound already
  used by the Linear feeds, reject an over-bound traversal with the established
  invalid-response error, and check duplicate PR identities as pages arrive.
  Each regression previously reached a forbidden 1,001st runner call and now
  fails closed after exactly 1,000 calls. The plan and ticket 16 record the
  bound.

The pass deliberately retained the activation-local managed-work state
machine, five-second teardown/error-precedence boundary, copied runner state
machine, independent full-source template implementations, strict external
decoders, workspace identity/revalidation machinery, stack rendering, and the
responsive trailing-action layout. Those structures encode approved lifecycle,
copy-ownership, hostile-data, filesystem-safety, or visible-product behavior;
collapsing them would remove correctness facts rather than simplify the diff.
The four command runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`.
No visible, title, ARIA, tooltip, action, or product copy changed, and no UI
source changed in this pass, so the builder's complete browser matrix remains
applicable without a redundant browser rerun.

Fresh evidence: the 11-file lifecycle/hosting/SDK/docs/template/runner/feed/
workspace matrix passes **171 / 0** with **837 expectations**; the unchanged
full command passes **802 / 0** with **3,514 expectations across 56 files**
after the expected sandbox-only Unix-socket/tmux rerun; aggregate core/UI/
examples TypeScript checks pass; sidecar and production renderer builds pass
with only the existing 612.10 kB chunk advisory; Cargo passes **63 / 0** with
clean main/doc targets; and `git diff --check` is clean. The initial sandboxed
full-suite, sidecar, renderer, and Cargo attempts failed only at their known
Unix-socket/tmux, atomic-rename, Vite temporary-file, or Cargo-lock permission
boundaries; every unchanged command passed with the required local permission.

Tickets 15 and 16 remain resolved. Branch/HEAD remain `claude/fresh-canvas` at
exact base `798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the index remains empty.
No commit, stage, push, dependency install, Tend/user configuration access,
cutover, Arc F work, or unrelated-file action occurred. The unrelated untracked
`HANDOFF.md` remains unread, untouched, untracked, and excluded.

## Arc E managed-work fresh independent final review (2026-08-04, uncommitted)

The mandatory brand-new independent reviewer completed the complete
base-relative Arc E review after the managed-work simplification and issued
**NO-GO: 2 MUST / 2 SHOULD**. The two reproduced MUST findings are: (1) an
async-rejecting managed-work diagnostic sink escapes as an unhandled rejection
and can terminate the process, contrary to the law that secondary diagnostics
cannot alter the primary outcome; and (2) both Workers and Planner accept a
control-bearing Linear continuation cursor and send it into a second page call,
contrary to ticket 16's malformed-cursor fail-closed answer. The two SHOULD
findings are: (1) `TendVerbName` projects only a manual `Pick<Tend, "draw" |
"sessions">`, so a future top-level SDK verb can evade the type/tool/procedure
coverage ratchet; and (2) Workers treats any session named `prefix · suffix` as
a Linear-owned worker, so an unrelated manual or moved session can trigger a
point read, wedge reconciliation, or be archived.

The reviewer independently confirmed that all nine findings from the previous
authoritative review are closed at their intended level: workspace symlink
safety, repository provenance/marker binding, worker omission point reads,
bounded/reaping runners, strict provenance decoders, deterministic bounded
names, fail-closed CI enums, physical full-source copy independence, and the
responsive trailing-action layout. Exploratory layout, narrower checkout-race,
runner-edge, GraphQL number-width, and duplicate-scan-complexity candidates
were dismissed because they did not establish a concrete approved-contract
violation.

Fresh evidence is green: `bun test` passes **802 / 0** with **3,514
expectations across 56 files**; the lifecycle/hosting/runner subset passes **71
/ 0** with **370 expectations**; the template/data/workspace/UI subset passes
**153 / 0** with **715 expectations**; aggregate core/UI/examples TypeScript
checks pass; the sidecar and production renderer builds pass with only the
existing 612.10 kB advisory; Cargo passes **63 / 0** with clean main/doc
targets; and the base-relative `git diff --check` is clean. The builder's
retained browser matrix under
`/tmp/agent-browser-smoke/tend-arc-e-managed-work/` was visually inspected and
remains applicable because the simplification did not change UI source. The
four managed command runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`.

The authoritative report is
`/private/tmp/tend-arc-e-managed-work-final-review.md`, SHA-256
`c51e22138c24a3a4c1e7df61c0bcb3e07750fbae753a64b9945ee1cb26ef7272`.
Branch/HEAD remained `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the final pre-report inventory
was 18 modified tracked paths and 66 in-scope untracked paths, and the index
remained empty. No production/test repair, commit, stage, push, dependency
installation, Tend/user configuration access, cutover, Arc F work, or
unrelated-file action occurred. The unrelated untracked `HANDOFF.md` remained
unread, untouched, untracked, and excluded. Arc E remains blocked until a fresh
review finds exactly **0 MUST / 0 SHOULD**.

## Arc E managed-work review repair checkpoint (2026-08-04, uncommitted)

All four findings in the authoritative independent report at
`/private/tmp/tend-arc-e-managed-work-final-review.md`, SHA-256
`c51e22138c24a3a4c1e7df61c0bcb3e07750fbae753a64b9945ee1cb26ef7272`,
are repaired test-first without changing visible product copy or UI source.
This is a repair checkpoint, not Arc E GO; the complete diff is ready for a
brand-new simplifier and then a brand-new independent review.

The initial four-file RED run was **35 pass / 18 fail** with 137 expectations.
One child-process probe handled the primary managed-work rejection but exited 1
after the async diagnostic sink became an unhandled `arbitrary sink failure`.
Sixteen copied Linear cases — NUL, C0 boundary, DEL, U+0085, C1 boundary,
U+2028, U+2029, and whitespace-only in both Planner and Workers — incorrectly
requested a second page and resolved. Workers point-read `server` from the
manual session name `server · logs`. The independent core type RED failed with
TS2315 because `TendVerbName` could not project a synthetic future top-level
verb. The already-correct non-stalling diagnostic behavior and 1,024/1,025
cursor length boundaries remained pinned during RED.

GREEN keeps each fix local. Managed-work diagnostics now observe a returned
thenable rejection without awaiting it, retain synchronous-throw containment,
and cannot leak arbitrary sink or teardown errors into the primary outcome.
Both Linear copies use the same trimmed, control-free, 1,024-code-unit cursor
predicate before reuse; their living suites cover every hostile class above,
both length boundaries, normal exhaustion, repeated cursors, and refusal after
exactly 1,000 unexhausted pages. `TendVerbName<Handle = Tend>` derives paths
from the full handle after omitting the explicit lifecycle-only key `manage`;
the synthetic future-method assignment and existing exact-nine runtime check
ratchet the projection while `manage` remains excluded. Workers accepts a
display-name identity only when the existing `isLinearIdentifier` grammar
accepts it, so manual or moved separator names receive no point read or archive
while genuine workers still spawn, draw, rename, revive, and reconcile.
Tickets 15 and 16 now state those proven ownership and cursor laws precisely.

The final focused lifecycle/hosting/SDK/docs/copy/Linear/Workers matrix is
**178 pass / 0 fail** with **912 expectations across 12 files**. The unchanged
full Bun command passes **829 / 0** with **3,574 expectations across 56
files**. Its first
sandboxed attempt failed only because Unix-socket listen and real-tmux access
were denied; the exact command passed with local permission. Aggregate core,
UI, and examples TypeScript checks pass. The sidecar and production renderer
builds pass after unchanged reruns across their known Bun atomic-rename and Vite
temporary-file permission boundaries; the existing 612.10 kB chunk advisory
remains. Cargo passes **63 / 0** with clean main and doc targets after the same
known target-lock permission rerun. Base-relative `git diff --check` is clean.
No browser rerun was required because this repair changes no UI source or
visible copy.

All four copied command runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`;
the two Linear decoder copies remain byte-identical at SHA-256
`0d34999b2a411778888f8098aac00ed7decfaed75b38b2b03b2b7701ea7ee1e3`,
the two locally owned cursor predicates are text-identical, and the full-source
copy/build tests pass. Branch/HEAD remain `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the scoped inventory is 18
modified tracked paths and 66 in-scope untracked paths, and the index is empty.
No commit, stage, push, dependency installation, Tend/user configuration
access, cutover, Arc F work, or unrelated-file action occurred. The unrelated
untracked `HANDOFF.md` remains unread, untouched, untracked, and excluded from
every operation.

## Arc E post-review-repair fresh simplification (2026-08-04, uncommitted)

A brand-new simplification pass independently inspected the complete repaired
Arc E diff through separate reuse, quality, and efficiency/correctness lenses.
The audit covered managed-work settlement and hosting drain, the four copied
process runners, both Linear and both GitHub pagination/provenance paths, all
five copy-owned templates and living tests, reviewer workspace custody, the
nine-verb type/tool/procedure ratchets, documentation/tickets, and the existing
responsive trailing-action UI. The authoritative report at
`/private/tmp/tend-arc-e-managed-work-final-review.md` still hashes to
`c51e22138c24a3a4c1e7df61c0bcb3e07750fbae753a64b9945ee1cb26ef7272`.

No surviving defect or worthwhile simplification was reproduced, so this pass
changed no production code or tests. In particular, an additional process
probe covered a cross-realm rejecting diagnostic thenable, a throwing `then`
getter, and a throwing `then` method: all three preserved the primary managed
failure, emitted no secondary detail, and exited 0. The repaired async and
never-settling diagnostic tests remain green. Planner and Workers retain the
same trimmed, control-free 1,024-code-unit cursor law before reuse, including
repeat and 1,000-page refusal. `TendVerbName` derives recursively from the full
handle minus explicit lifecycle-only `manage`, with exact current-nine and
future-top-level coverage pins. Workers admits a parsed display-name identity
only through the existing canonical Linear grammar, leaving unrelated
separator names outside point reads and archival.

Fresh verification is green: the 12-file lifecycle/hosting/SDK/docs/copy/
Linear/Workers matrix passes **180 / 0** with **868 expectations**; the full Bun
suite passes **829 / 0** with **3,574 expectations across 56 files**; aggregate
core/UI/examples TypeScript checks pass; sidecar and production renderer builds
pass with only the existing 612.10 kB chunk advisory; and Cargo passes
**63 / 0** with clean main and doc targets. Initial full-suite, sidecar,
renderer, and Cargo attempts failed only at the known sandbox Unix-socket/tmux,
Bun atomic-rename, Vite temporary-file, and Cargo-lock boundaries; every
unchanged command passed with the required local permission. No browser rerun
was required because this pass changed no UI source or visible copy.

The intentional independent full-source template copies and the lifecycle,
hostile-data, filesystem-ownership, and responsive state machines were left
intact because they encode approved behavior rather than accidental
complexity. The four command runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`.
Tickets 15 and 16 remain resolved. Branch/HEAD remain `claude/fresh-canvas` at
exact base `798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`, and the index remains empty.
This checkpoint is ready for a second independent final review; it is not an
Arc E GO. No commit, stage, push, dependency installation, Tend/user
configuration access, cutover, Arc F work, or unrelated-file action occurred.
The unrelated untracked `HANDOFF.md` remained unread, untouched, and excluded
from every operation.

## Arc E managed-work second-final independent review — GO (2026-08-04, uncommitted)

A fresh independent second-final review of the complete base-relative Arc E
diff and every in-scope untracked file finds exactly **0 MUST / 0 SHOULD**.
The signed authoritative report is
`/private/tmp/tend-arc-e-managed-work-second-final-review.md`, SHA-256
`6e096636d6490ac237830fac30dc790d7c7a1a7bebffb72c7465b393ed64cef1`.
**Arc E is GO.**

The review independently verified all four repaired findings: async diagnostic
thenables and synchronous throws cannot escape or stall managed-work settlement;
both Linear feeds validate trimmed, control-free, maximum-1,024-code-unit
cursors before reuse; `TendVerbName` projects the full public handle minus only
the lifecycle-only `manage` key and is pinned by exact-nine plus future-method
tests; and Workers performs point reads only for canonical Linear identifiers,
never arbitrary separator names. It also rechecked the prior nine MUST classes,
including lifecycle drain, process reaping, hostile provenance, bounded names,
fail-closed CI, physical copy independence, reviewer-workspace containment,
and responsive trailing actions. No new defect was reproduced.

Fresh verification is green: the 26-file focused matrix passes **303 / 0**
with 1,260 expectations; two exact full-suite runs each pass **829 / 0** across
56 files with 3,571 `expect()` calls; aggregate core/UI/examples TypeScript
checks pass; sidecar and production renderer builds pass with only the existing
612.10 kB advisory; Cargo passes **63 / 0** with clean main/doc targets; the
hostile diagnostic process probe exits 0 with the primary failure preserved and
no secondary stderr; and base-relative `git diff --check` is clean. The earlier
3,574-versus-fresh-3,571 aggregate expectation count is non-semantic: Bun counts
assertions inside retrying `waitFor`/`eventually` polling callbacks, whose failed
attempt count varies with scheduling, while all 829 test cases and both fresh
verdicts are stable.

The four process runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`;
the two Linear decoder copies remain byte-identical at SHA-256
`0d34999b2a411778888f8098aac00ed7decfaed75b38b2b03b2b7701ea7ee1e3`;
and the prior review report remains byte-stable at SHA-256
`c51e22138c24a3a4c1e7df61c0bcb3e07750fbae753a64b9945ee1cb26ef7272`.
Pre-report custody recorded tracked-diff SHA-256
`288dbf2b06d411a2643db0e7ab3d5e848b0de2c36dc1e14550b6dffec7c9f2ac`
and sorted in-scope untracked-content manifest SHA-256
`9dd2a55ecd6b5638a92ea3536f8f81e9e51c56b507a49c5107cdf9fe37df431d`.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the scoped inventory remains 18
modified tracked paths and 66 in-scope untracked paths, and the index remains
empty. This review changed only this factual progress entry and its external
report—no production/test edits, stage, commit, push, dependency installation,
Tend/user configuration access, cutover, Arc F work, or unrelated-file action
occurred. The unrelated untracked `HANDOFF.md` remained unread, untouched, and
excluded from every operation.

## Arc E root gate and commit readiness (2026-08-04)

Root independently accepts the second-final signed review at exactly **0 MUST /
0 SHOULD**. The authoritative report is
`/private/tmp/tend-arc-e-managed-work-second-final-review.md`, SHA-256
`6e096636d6490ac237830fac30dc790d7c7a1a7bebffb72c7465b393ed64cef1`.
The complete root gate is recorded in `.scratch/rebuild/gate-arc-e.md`.

Root verification passes: full Bun **829 / 0** with 3,574 expectations across
56 files; aggregate core/UI/examples TypeScript; sidecar; renderer after 1,803
modules with only the existing 612.10 kB advisory; Cargo **63 / 0** with clean
main/doc targets; and `git diff --check`. The four copied managed command
runners remain byte-identical at SHA-256
`74fc7dc83034077f3c55c14690f15e46a1a60713f6cebe1a59cca5fadc57b9d2`, and the
two Linear decoder copies remain byte-identical at SHA-256
`0d34999b2a411778888f8098aac00ed7decfaed75b38b2b03b2b7701ea7ee1e3`.

Root browser verification covers all five templates in populated and approved
empty states, light and dark, at 1440x900 and 780x900. Every state has document
width equal to viewport width, no page error, and no unexpected console
message. The crowded #42 reviewer card keeps Open, Review, GitHub, Rename,
Archive, Kill in DOM/keyboard order; all six controls are inside the card with
zero pairwise overlap. Pending Review retains its label, is disabled with
`aria-busy="true"`, and remains collision-free. Representative captures were
visually inspected under `/tmp/agent-browser-smoke/tend-arc-e-root/`.

Branch/HEAD remain `claude/fresh-canvas` at exact base
`798c8f5bbcbd1f09e05a67e76b81aa1d20bfa8dc`; the index is empty before
explicit-path staging. No push, dependency install, Tend/user configuration
access, cutover, Arc F work, or unrelated-file action occurred. The unrelated
untracked `HANDOFF.md` remains unread, untouched, untracked, and excluded.

## Arc F builder start — ticket 17 (2026-08-04)

The dedicated Arc F builder claimed ticket 17 from exact committed HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e` on branch
`claude/fresh-canvas`. The starting tree is clean in tracked paths; the known
unrelated untracked `HANDOFF.md` remains unread, untouched, and excluded from
every operation.

The architecture at claim time has the public `ssh({ host, terminal })`
declaration but deliberately refuses it during context hosting. SessionHost
records every new session as machine `local`; the daemon server already owns
the reusable strict Unix-socket health/stream/RPC framing and invocation store;
explicit reload already owns atomic fingerprint activation receipts; and the
shipped tmux/zellij adapters still transport the injected session credential
through `/usr/bin/env` argv, the inherited security debt this ticket must
remove before remote hosting ships.

Work will proceed in vertical RED-to-GREEN slices: secure shipped-adapter
credential transport; strict SSH identity and shared-master/channel lifecycle;
strict remote sync/activate hosting; merged snapshots and routed RPC/view/attach;
carried linux-x64 provisioning and reconnect supervision; then full local gates
and a bounded `dev-brian` smoke. No user-visible copy is added by this start
checkpoint, and no stage, commit, push, install, cutover, or Tend/user
configuration access occurred.

## Arc F secure terminal-environment slice (2026-08-04, uncommitted)

The inherited ticket-07 credential debt is removed test-first. tmux now uses
its required >=3.2 `new-session -e NAME=value` surface and launches the authored
executable directly; `/usr/bin/env NAME=value ...` is absent from the launched
process argv. zellij now creates one deterministic session-owned private
wrapper under an actual uid-owned mode-0700 directory, writes it exclusively
with no symlink following, and serializes only that wrapper path plus the
authored executable/arguments into KDL. The credential is absent from zellij's
argv and resurrection layout. The wrapper persists with an accepted session
across daemon retirement and is removed only after kill/revive/retirement has
proved the zellij identity absent; failed creation removes it too.

Adversarial coverage pins quote/newline fidelity, private file permissions,
post-kill cleanup, no secret in KDL/argv, and refusal of a symlink-substituted
wrapper directory without touching its target. The full terminal suite passes
**35 / 0** (including the real tmux lifecycle when allowed its private socket),
the copied-source/context-build/type-install adjacency passes **27 / 0**, and
core TypeScript is clean. No product copy, UI, route, install, config access,
stage, commit, push, or external machine action occurred.

## Arc F SSH identity and shared-channel slice (2026-08-04, uncommitted)

Strict SSH identity resolution now accepts only a bounded host alias and the
exact `ssh -G -- <host>` result shape needed to derive canonical
`user@hostname`; option, whitespace, control-character, and path-shaped input,
ambiguous output, and hostile stderr are refused without reflection. Aliases
that resolve to one canonical identity share one supervised ControlMaster,
one actual uid-owned mode-0700 short ControlPath directory, and one
single-flight Unix-socket forward. Master exit drives bounded reconnect with
backoff and reinstalls the forward; shutdown closes admission before draining.
Remote argv and takeover attach argv are shell-quoted by the transport rather
than interpolated by callers.

The exact approved failure sentences are pinned as
`The SSH host could not be resolved.` and
`The machine "<canonical user@hostname>" is unreachable.`. The focused
SSH suite passes **18 / 0** with 45 expectations, including hostile config and
output, alias collapse, shared-master/shared-forward laws, path substitution,
automatic reconnect, shutdown ordering, and hostile command/attach arguments;
core TypeScript is clean. Public authoring types now expose `Machine` and
`DaemonChannel`, and assigned hosting/session snapshots carry the canonical
machine identity. No stage, commit, push, install, config access, or external
machine action occurred.

## Arc F carried Linux daemon and provisioning slice (2026-08-04, uncommitted)

The sidecar build plan now emits both the native macOS Tauri external binary
and the second daemon Tend carries as `bun-linux-x64`. Tauri bundles that ELF
as the stable `tend-daemon-linux-x64` resource; the native shell resolves the
packaged resource directory and passes its absolute path to the local daemon.
The real build succeeds and `file` identifies the carried output as an x86-64
Linux ELF; this build's SHA-256 is
`64fc35365c101415d22cc1ff838fa55dfce017aeb72ee509095e0a0ab60c297c`.
The focused Rust launch-argument contract passes **1 / 0**.

Remote provisioning is one single-flight transaction per canonical machine:
join the shared master; require Linux x86-64 and a strict numeric remote uid;
probe exact protocol/build health; upload the carried bytes through stdin into
an exclusive mode-0700 incoming file; atomically activate and detach the
daemon; wait for this build's health; then install the one Unix-socket tunnel.
A matching daemon never reads the artifact. A present but malformed socket is
never overwritten or signalled. Build mismatch retirement accepts only the
daemon's exact compact lock JSON and requires the lock uid, `/proc` owner uid,
and `/proc/<pid>/exe` to agree with the expected account and daemon path before
TERM and bounded KILL escalation. The provisioning suite passes **6 / 0** and
the artifact/package suite passes **3 / 0**; their combined focused run with
sidecar argument coverage is **11 / 0**, and core TypeScript is clean.

The initial sandboxed build could not replace the already generated native
binary (`EPERM`); the approved build command outside that filesystem boundary
succeeded immediately, so there is no toolchain blocker. No remote command or
devbox access occurred; all lifecycle behavior so far used a fake SSH
transport. No stage, commit, push, install, cutover, or Tend/user configuration
access occurred.

## Arc F remote hosting and reading-daemon merge slice (2026-08-04, uncommitted)

`host.sync` now returns the requested fingerprint together with the currently
active fingerprint (or null). That makes the two-procedure protocol sufficient
across reading-daemon restarts: null means first activation, equality means an
idempotent join, and a different active fingerprint means the uploaded edit
must remain staged until explicit `host.activate`. The remote controller keeps
complete bounded transfers inside actual uid-owned mode-0700 roots, atomically
swaps active/staged directories with rollback, reloads the exact accepted
fingerprint, and replays an already activated receipt without advancing the
remote revision. Controller coverage passes **4 / 0** and the strict procedure
arm passes **1 / 0**.

The reading-daemon snapshot source now owns its own monotonic revision while it
deterministically combines the local source with remote machine sources. It
ignores duplicate/out-of-order revisions and publications from a retired
stream generation. A disconnected machine retains its last accepted contexts
and sessions under `reconnecting` with the approved unreachable sentence; a
new stream may begin at a lower remote revision and atomically replaces that
last-good state. Staged remote fingerprints overlay `pendingVersion` until
activation. Merger laws pass **3 / 0** and the daemon's merged-source stream
contract passes **1 / 0**; core TypeScript remains clean. Tunneled client,
declaration delegation, call/view/attach routing, and real-machine smoke remain
open.

## Arc F tunneled client, declaration delegation, and routed calls (2026-08-04, uncommitted)

The forwarded Unix socket is now the one daemon channel for RPC, immutable
views, and the remote canvas stream. Its client strictly verifies content
types, stream/build/daemon identity, sequence, exact snapshot envelopes, and
monotonic remote revisions; malformed or transport failures expose only the
approved `The machine "<canonical user@hostname>" is unreachable.` sentence.
The tunneled-client suite passes **4 / 0**.

Local ContextHosting now evaluates and fingerprints `ssh()` declarations but,
when its remote delegate is present, never activates their code or terminal in
the local writer. It sends the complete logical directory tree discovered on
the user's computer to the canonical machine; first sync explicitly activates,
an unchanged active fingerprint joins idempotently, and an edit remains a
reading-daemon `pendingVersion` until exact activation. Remote immutable view
source is fetched and cached through the tunnel before its referencing snapshot
is published. Coordinator/delegate coverage passes **4 / 0**.

User verbs and authored commands route by context or durable session machine;
local calls stay local. A retained invocation id is propagated to the hosting
daemon so its generic invocation store accepts/replays the same remote call as
the reading daemon. Remote history is merged and a restore routes back to the
archive's machine. Take-over fetches the hosting daemon's strict AttachCommand,
then wraps it in the already authenticated ControlMaster argv, so it opens a
new channel without a connection or authentication. Route coverage passes
**4 / 0**. The exact unreachable sentence is separately pinned by client and
connection tests; remote view/attach/replay semantics are all green, and core
TypeScript is clean. Cross-machine move hardening, lifecycle races, full gates,
and real devbox smoke remain open.

## Arc F adversarial lifecycle hardening (2026-08-04, uncommitted)

An exit-255 channel failure now retires the stale shared master before bounded
reconnect creates its replacement. Provisioning no longer treats a cached
channel as permanent proof of daemon liveness: every later ensure re-probes
health and restores the exact build when needed, and the remote stream loop
re-enters that path on reconnect. Global restore discovers a remote archive by
querying the hosting daemons even when no prior archived draw populated the
route cache. The established same-machine move behavior remains intact and a
local-to-remote or remote-to-local move is refused with the existing labeled
machine-boundary sentence.

The focused procedure correction passes **27 / 0**. The consolidated Arc F
matrix passes **335 / 0** with **1,628** expectations across 15 files, including
strict SSH identity/master transport, provisioning, hosted sync/activation,
merged streams, tunneled RPC/view/stream decoding, declaration delegation,
routing/attach/history, terminal credential transport, daemon integration, and
the real tmux lifecycle. No remote machine action has occurred yet. Full
type/build/Rust/diff gates are next; only a completely green local tree will be
used for the bounded `dev-brian` smoke.

## Arc F full local gate and devbox boundary (2026-08-04, uncommitted)

The repository-wide Bun gate passes **887 / 0** with **3,746** expectations
across 64 files. Core, UI, and example TypeScript checks pass; the native
macOS and carried Linux-x64 daemon artifacts build; the production UI bundles;
Rust passes **63 / 0**; and `git diff --check` is clean. The first sandboxed UI
build could not create Vite's ordinary `node_modules/.vite-temp` file, while
the approved rerun outside that filesystem boundary passed immediately. This
was a sandbox boundary, not a source failure.

The bounded read-only devbox preflight resolved the canonical identity as
`brian_theoai_ai@dev-brian` and confirmed Linux x86-64, uid 2077308452, with
the normal Tend daemon root absent. An optional, strictly validated
`/tmp/tend-*` provision root is now pinned **11 / 0** across the provisioner
and coordinator suites; the production default is unchanged. It exists so the
real smoke can own a unique `/tmp/tend-arc-f-smoke-<nonce>` root and clean up
without touching any existing Tend state. The execution approval was rejected
before launch because the exact smoke uploads and executes the 100 MiB carried
sidecar, syncs a synthetic context, exercises routed draw/fake
spawn/attach/kill, then validates lock uid plus `/proc` executable before TERM
and targeted recursive cleanup. No remote mutation occurred. Direct approval
for that disclosed operation is pending; no workaround or indirect retry will
be attempted.

## Arc F completion-audit hardening and fresh gate (2026-08-05, uncommitted)

The requirement-by-requirement audit reproduced four more concrete failures
before changing production code. The complete context transfer rejected an
empty ordinary file; a malformed remote 400 envelope leaked the internal word
`refused`; a first `machine.daemon()` outage rejected the hosting pass instead
of preserving its declared context under `reconnecting`; and an activation
whose response was lost could be cached as synced before it was known active.
All four are now fixed. Empty files cross as exact zero bytes, malformed remote
responses use only the approved machine-unreachable sentence, initial outages
retain a last-known declaration and retry, and ambiguous activation is
re-synced so the hosting daemon's active fingerprint settles the result. The
focused client/hosting/coordinator matrix passes **14 / 0** with 45
expectations.

The post-audit full gate passes **891 / 0** Bun tests with **3,757**
expectations across 64 files. Core, UI, and example TypeScript checks pass;
both the arm64 macOS daemon and carried Linux-x64 daemon rebuild; the latter is
confirmed as an x86-64 ELF with SHA-256
`64fc35365c101415d22cc1ff838fa55dfce017aeb72ee509095e0a0ab60c297c`;
the production UI bundles with only the existing chunk-size warning; Rust
passes **63 / 0**; and diff hygiene is clean. The real `dev-brian` write smoke
is still the sole unverified acceptance step. Its approval has not been
inferred from automatic goal continuation, and no remote mutation occurred.

## Arc F authorization blocker after three goal turns (2026-08-05)

The same external blocker has now repeated in the original Arc F builder turn
and two automatic continuations: the approval reviewer rejected the exact
`dev-brian` write smoke before execution, and Brian's explicit approval has not
been relayed. No remote mutation occurred. Every safe local action is complete:
the completion audit fixes are green, the post-audit full gate is green, the
current Linux artifact is built and identified, ticket/progress evidence is
current, the index is untouched, and the committed Arc-E base remains the
branch HEAD. The remaining smoke cannot be weakened, simulated, retried, or
performed indirectly because the objective explicitly requires real-machine
evidence and the reviewer prohibited circumvention. The Arc F goal and ticket
are therefore blocked solely on explicit authorization for the previously
disclosed unique-root upload, execution, routed exercise, verified TERM, and
targeted cleanup. Resume from `/tmp/tend-arc-f-smoke.ts` after that approval.

## Arc F cached-runtime replan (2026-08-05, uncommitted)

Brian rejected the 104,401,795-byte monolithic Linux daemon and approved the
smaller package boundary: a compressed content-addressed Bun Linux/x64
launcher/runtime cached across Tend builds, plus a separately versioned and
minified daemon bundle. The measured daemon bundle is 133,382 bytes; the Bun
runtime, not Tend code, accounts for almost all of the rejected artifact.
Native macOS packaging remains compiled in this arc.

Builder custody resumed under goal
`019fd1d6-b87a-7f02-bb39-c543af1fdd44`. Work is again vertical TDD. The first
artifact-plan test is RED and observably requires the native daemon, compressed
Linux runtime, and Linux daemon bundle while forbidding the old monolithic
Tauri resource. Provisioning will then pin first install, repeat join,
same-runtime Tend upgrade, corruption/symlink/owner ambiguity, exact-pair
activation, and exact runtime-plus-bundle retirement identity one behavior at
a time. No remote command or write smoke will run during builder custody.

## Arc F cached-runtime package and provisioner (2026-08-05, uncommitted)

The approved split is implemented locally. `build:sidecar` now produces the
native macOS daemon plus a deterministic gzip Linux/x64 Bun launcher/runtime
and a minified external daemon bundle. Real output sizes are **40,227,794
bytes** compressed from **104,272,771 bytes** (61.4% smaller) and **133,382
bytes** for Tend's daemon bundle. Tauri carries only those two Linux payloads;
the obsolete generated **104,401,795-byte** monolithic daemon was removed.
The launcher test proves an externally loaded bundle still has `Bun.build`,
which remote context compilation requires. Rust and the local daemon now pass
and require stable absolute paths for both resources.

Remote provisioning keeps only a content-addressed expanded runtime executable,
keyed by its exact raw SHA-256 and Bun version. The deterministic gzip is
verified, expanded in a private incoming directory, checked against the
expected raw digest, deleted, and only then atomically moved into the cache; no
compressed duplicate remains remotely. The build-specific daemon bundle has
its own content-addressed cache directory. A stable active directory hard-links
the exact pair before launch. First install transfers both payloads, a healthy
repeat transfers neither, and a same-runtime Tend upgrade transfers only the
small bundle. Any symlink, wrong owner, corruption, or digest mismatch in an
existing cache entry fails closed before upload or signal.

Mismatch retirement now requires the compact lock and uid laws plus the exact
active runtime executable, owned regular bundle, and byte-exact full
`/proc/<pid>/cmdline`; another same-user Bun process cannot be mistaken for the
daemon merely because `/proc/<pid>/exe` names Bun. Artifact, launcher, and
daemon-argument coverage passes **8 / 0**; provisioning passes **11 / 0** with
49 expectations; the focused native resource-path contract passes **1 / 0**;
and core TypeScript is clean. The real split build succeeds. No remote command,
configuration access, stage, commit, push, install, cutover, or smoke occurred.

## Arc F cached-runtime builder closure (2026-08-05, uncommitted)

Builder custody for the approved split package is complete. The final focused
Arc F matrix passes **345 / 0** with **1,672** expectations across 16 files,
including the real tmux lifecycle; the full Bun suite passes **897 / 0** with
**3,790** expectations across 65 files. Core, UI, and example TypeScript
checks, `build:sidecar`, the production UI build, **63 / 0** Rust tests, and
`git diff --check` are green. The focused post-simplification rerun passes
**19 / 0** with 67 expectations, plus the exact native resource-path test at
**1 / 0**.

The final deterministic runtime gzip is **40,227,794 bytes**, restores exactly
to the **104,272,771-byte** Linux x86-64 ELF, and has SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`.
The **133,382-byte** daemon bundle has SHA-256
`6a894ef71b1180ac24034190bd4ab139b9ec73d09a38a502132ddff67aa889d6`.
The rejected monolithic resource is absent and is not recreated by the build.
No remote mutation, configuration access, stage, commit, push, install,
cutover, or smoke occurred during custody. The ticket is `ready-for-agent` for
fresh simplification/review; a revised split-artifact `dev-brian` smoke still
requires its own explicit approval afterward.

## Arc F fresh simplification (2026-08-05, uncommitted)

Fresh simplifier custody ran under goal
`019fd1f5-649f-7d23-b56e-b957a03dac65`. The reuse pass removed duplicate
daemon-server imports and centralized zellij wrapper cleanup. The quality pass
reproduced and fixed four lifecycle failures: failed forward setup leaked its
new SSH master; failed wrapper persistence left a private credential file;
provisioning trusted a matching socket before validating its `/tmp/tend-*`
root; and remote context deletion or relocation forgot the declaration without
retiring the old hosting activation. The latter now uses an internal tombstone
shape on the existing strict `host.sync`/`host.activate` protocol, retries
while the old host is unreachable, and preserves retained remote sessions until
they disappear. Declared remote calls also fail with the approved unreachable
sentence instead of executing locally.

The efficiency pass reduced remote pending context storage to one validated
stage per machine/context and removes an obsolete staged edit when the active
fingerprint wins. It deliberately kept the content-addressed split artifact
boundary: the 40 MiB runtime archive is read and expanded locally only when its
exact remote cache entry is missing, while normal Tend upgrades transfer only
the small bundle.

The focused Arc F matrix passes **355 / 0** with **1,698** expectations across
16 files, including the real tmux lifecycle, and the full Bun suite passes
**907 / 0** with **3,817** expectations across 65 files. A first sandboxed
focused matrix produced only 42 expected Unix-socket and tmux `EPERM` failures;
the identical approved rerun outside the sandbox was fully green. Core, UI, and
example TypeScript checks, `build:sidecar`, the production UI build, **63 / 0**
Rust tests, and `git diff --check` are green.

The rebuilt deterministic runtime gzip remains **40,227,794 bytes** with
SHA-256 `e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`
and expands to the same **104,272,771-byte** Linux x86-64 ELF. The simplified
daemon bundle is **135,766 bytes** with SHA-256
`b1bc49dfbd11cf0d33c3a5d172e74e4c2b775b3815d362b77e66b06f5872e5fe`;
the obsolete monolith remains absent. No remote mutation, configuration access,
stage, commit, push, install, cutover, or smoke occurred during simplifier
custody. The ticket is ready for a fresh independent deep review.

## Arc F cached-runtime independent deep review (2026-08-05, uncommitted)

Independent reviewer goal `019fd21a-0c53-7842-8341-70b1e81f879a` completed
with a strict **NO-GO: 7 MUST / 4 SHOULD**. The blockers are the missing
production-order SSH forward; failed-edit tombstoning of the last-good remote
activation; non-durable ownership across reading-daemon restart/offline
deletion or rename; transferred bytes not bound to their fingerprint; absent
global duplicate-id arbitration; absent cross-process provisioning lock; and
absent interrupted-transaction recovery/GC. The SHOULD set covers unbounded
RPC/view shutdown, retained-session reconnect narration, unprobed GNU/Linux
tool prerequisites, and the regenerated 40 MiB runtime gzip being unignored.
The focused read-only review matrix passed **123 / 0** with **534** expectations,
confirming that current tests omit these production-order, restart, race, and
global-world cases. Signed report:
`/private/tmp/tend-arc-f-cached-runtime-final-review.md`, SHA-256
`32ee8ab8ec01176f6a6d96309da239b96fefbb5e76697e3fab263da74b4c8bcb`.
No implementation/test edit, remote access or mutation, configuration access,
stage, commit, push, install, cutover, or smoke occurred; `HANDOFF.md` was not
read or touched. Arc F must repair and re-review all 11 findings before the
separately approved real-machine smoke.

## Arc F independent-review repairs — first RED/GREEN tranche (2026-08-05, uncommitted)

Repair-builder custody is active under goal
`019fd22c-b989-7211-9741-dcd3062cb0d9`, with explicit Sol/xhigh subgoals
`019fd22d-febf-7a42-8f51-4fc3f0ca3cb1` for transport and
`019fd22e-2993-7f42-a0bc-398a5e7a188a` for transfer/remote-host recovery.
The first behavior-level REDs reproduced the missing ready-master forward,
unbounded daemon request/body waits, missing retained-session reconnect frame,
mutation before Linux capability proof, and unignored generated runtime
archive. The transport slice is GREEN at **32 / 0**, plus **1 / 0** for the
real provisioner/pool composition with a reachable fake Unix-socket channel.
The capability/lock slice is GREEN at **4 / 0**, including two independent
provisioners serializing different builds and re-probing under their shared
remote owner/liveness lock. Sidecar artifact custody is GREEN at **6 / 0**.

The isolated unsupported-target copy is
`The machine "<canonical user@hostname>" does not support Tend's Linux/x64 runtime.`;
Brian's explicit copy approval is pending, so it remains centralized for a
surgical change. Remote ownership, global duplicate arbitration,
provisioning/hosting recovery and GC, and final integrated gates remain in
progress. No remote access or mutation, Tend configuration access, staging,
commit, push, install, cutover, or smoke occurred.

### Provisioning crash-recovery hardening

The provisioning repair goal now also has a passing restart regression for the
case where a healthy daemon socket outlives its missing or invalid durable
`active` pair. Locked recovery reports active-pair validity independently of
health; Tend retires the old process only after exact private-lock, uid,
`/proc/<pid>/exe`, and complete-argv identity checks, discards only the
validated owner-held broken shape, restores a valid prior generation when one
exists, and otherwise rebuilds the pair before restarting. Both the invalid
and absent-active cases are GREEN. A real local shell test also proves the
foreground lock holder handles `SIGTERM` within its portable one-second wait
quantum and removes both hard-link names; release has bounded process waiting
and a three-second exact-ownership poll, with no lease or time-based theft. The
focused provisioning invariant suite is
**8 / 0** with **92** expectations; the broader provisioning suite is
**18 / 18** outside the one production Unix-socket composition test that the
workspace sandbox rejects with the already-known `EPERM` and that remains for
the approved unsandboxed final gate.

Ownership/arbitration builder custody is active under explicit goal
`019fd24e-a920-7730-9c5b-f6e6cbb6d679`. Its completed tranche covers the
last-good reload-failure overlay, durable ownership restart/retirement, and
canonical-machine-id restoration; direct bounded/atomic-ledger custody tests,
rename metadata persistence, and global duplicate-id arbitration are still
being completed. No remote access or mutation, Tend configuration access,
staging, commit, push, install, cutover, or smoke occurred.

## Arc F independent-review repair closure (2026-08-05, uncommitted)

Repair goal `019fd22c-b989-7211-9741-dcd3062cb0d9` completed every finding
from the signed **7 MUST / 4 SHOULD** review test-first. Explicit Sol/xhigh
builder goals were `019fd22d-febf-7a42-8f51-4fc3f0ca3cb1` for transport,
`019fd22e-2993-7f42-a0bc-398a5e7a188a` for transfer/remote-host recovery,
and `019fd24e-a920-7730-9c5b-f6e6cbb6d679` for ownership/arbitration.

- Ready-master publication now includes every registered SSH forward, even
  registration racing the startup install check. RPC/view work is bounded
  through response bodies, composes caller cancellation, and coordinator stop
  aborts pending view work before stream drainage. Unregistered records with
  retained sessions keep their machine reconnect narration.
- A failed edit no longer tombstones working remote code: the exact last-good
  record stays published under `reload-failing` until a valid edit clears it.
  Remote ownership survives reading-daemon restart in a strict bounded
  mode-0600 ledger with synced atomic replacement; canonical machine identity,
  offline deletion/retirement, alias drift, live/offline directory rename, and
  pending-edit restart/resync are pinned.
- Context transfers carry a canonical digest over exact ordered paths,
  lengths, and bytes, and the remote recomputes it before staging. Global
  local/remote and remote/remote duplicate-id arbitration runs before side
  effects, freezes the exact running claimant including the zero-session case,
  closes context/session/view/command routes, and resumes after removal.
- Provisioning is serialized across app processes by a foreground, no-lease
  hard-link owner with exact `/proc` stale recovery. A real local shell test
  proves bounded signal-to-cleanup behavior. Six separately acknowledged
  activation boundaries, durable manifests, active-pair validity independent
  of daemon health, exact interrupted-stage/owner cleanup, and two-generation
  inactive cache GC make restart converge after every injected loss.
- Linux x86-64, uid, `/proc`, and the exact GNU/Linux command/option surface are
  proved before mutation; unused `head`/`date` requirements were removed and
  `sync -f` is actually exercised. Every generated sidecar, including the
  runtime gzip, is ignored.

Focused ownership/arbitration passes **128 / 0** with **559** expectations;
activation/provisioning/SSH invariants pass **38 / 0** with **191**
expectations; transfer/hosting recovery passes **58 / 0**; split-artifact
checks pass **7 / 0**. The integrated unsandboxed Bun suite passes **960 / 0**
with **4,082** expectations across 70 files. Core, UI, and example TypeScript,
`build:sidecar`, the production UI build, **63 / 0** Rust tests, and
`git diff --check` are green. The Vite build retains only its established
greater-than-500-KiB chunk advisory.

The deterministic runtime gzip is **40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
and expands to the **104,272,771-byte** Linux x86-64 ELF with SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The daemon bundle is **166,915 bytes**, SHA-256
`81c4f801d529f4c8384a47d13f7770e5e222a00e22d99fdfbf88bcf7decb9f49`.
The rejected monolith is absent.

Product copy remains explicitly pending Brian's approval: the proposed
unsupported-target sentence and the recommended duplicate context/session
refusals are centralized for surgical replacement but are not final. Repair
closure is therefore a handoff to a fresh simplification pass and then a fresh
independent **0 MUST / 0 SHOULD** review, not permission for real-machine
smoke. No remote access or mutation, Tend configuration or `HANDOFF.md` access,
stage, commit, push, install, cutover, or smoke occurred during repair custody.

## Arc F fresh simplification closure (2026-08-05, uncommitted)

Fresh simplifier goal `019fd27a-7fce-7052-8ae7-3b6404b96b05` reviewed the
entire uncommitted Arc F diff against the approved plan in three passes: reuse,
quality/correctness, and efficiency. Seven behavior-level regressions were
pinned RED before their surgical fixes:

- SSH-pool shutdown now closes admission across the asynchronous path-setup
  yield, so an admitted master cannot spawn after `stop()`.
- A provisioning holder that never publishes its exact hard-link ownership is
  terminated, escalated through a bounded `SIGKILL` fallback when needed, and
  fails closed without spawning a second holder under the same token.
- Duplicate-context arbitration owns an immutable clone of the exact running
  claimant, so title, draw, sessions, and version remain frozen until the
  collision clears.
- A retained remote session whose machine channel is absent refuses with the
  existing unreachable sentence instead of falling through to local execution.
- Active hosted generations and their manifests are revalidated as private,
  owner-held non-links before replay; a symlink substitution cannot redirect
  reads or cleanup into its victim.
- A session route is ambiguous when its owning context is ambiguous, including
  duplicate claims on one machine; session verbs therefore execute on neither
  claimant.
- A retained remote reload whose activation response is transport-ambiguous
  now returns an unretained 500 instead of storing a definitive 400. The exact
  invocation id may re-enter recovery; pending ownership and durable
  `confirmed: false` remain unchanged until a decoded matching activation
  receipt clears pending, writes `confirmed: true`, and retains the success.

The simplification pass also removed a duplicated remote-client presence
branch through the existing fail-closed helper and normalized the repaired SSH
forward path for direct readability. A proposed manifest-validator reuse was
rejected by its focused tests because missing generations deliberately mean
“not present” while the shared validator means “refused”; the final code keeps
that semantic boundary explicit. No further clear reuse, quality, or efficiency
finding remains in the Arc F diff. The pending centralized product-copy strings
remain unchanged.

The focused Arc F matrix passes **124 / 0** with **461** expectations, and the
strengthened real-coordinator retained-reload integration passes **1 / 0** with
**10** assertions over HTTP status, retry count, pending state, durable
confirmation, and retained-answer custody. The final unsandboxed Bun gate
passes **967 / 0** with **4,108** expectations across 70 files. Core, UI, and
example TypeScript checks are green; `build:sidecar` and the production UI
build are green; Rust passes **63 / 0**; split-artifact custody passes **7 / 0**;
and `git diff --check` is clean. The production build retains only the existing
greater-than-500-KiB Vite advisory.

Artifact custody is unchanged for the deterministic runtime: the gzip is
**40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
and expands to the **104,272,771-byte** Linux x86-64 ELF with SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The repaired daemon bundle is **167,878 bytes**, SHA-256
`72f2362a668d19f9ca08364035db78a89dddc7c6d9df12be11a3acdd1d77d595`.
Only the native macOS daemon and the two split Linux artifacts exist; the
rejected monolith remains absent.

No remote access or mutation, Tend configuration or `HANDOFF.md` read/write,
stage, commit, push, install, cutover, or smoke occurred during simplifier
custody.

## Arc F cached-runtime second final deep-review custody (2026-08-05, uncommitted)

Independent review goal `019fd299-4984-7381-9c53-9ff450ce4b04` completed with
a signed **NO-GO: 7 MUST / 1 SHOULD** verdict. The seven reproduced correctness
gaps are: SSH startup can install/publish a forward after pool shutdown;
durable ownership accepts duplicate source names that reconciliation cannot
address independently; hosted activation promotes staged bytes without
revalidating their transfer digest; transfer collection omits transitive
siblings behind a supported external linked entry; a lost activation response
becomes an unrecoverable “no update” after reading-daemon restart; retained
remote contexts with sessions are omitted from global context arbitration; and
duplicate archived session IDs restore by iteration order rather than failing
closed. Remote immutable-view caching is the one SHOULD because its
process-lifetime map has no history or byte bound.

The focused Arc F suite passed **325 / 0** with **1,822** expectations. The
complete unsandboxed Bun suite passed **967 / 0** with **4,107** expectations
across 70 files. Core, UI, and example TypeScript checks, the production UI
build, **63 / 0** Rust tests, and `git diff --check` passed. Repository-wide
`cargo fmt --check` remains non-green on existing formatting debt spanning
unchanged Rust files and changed daemon-shell files; no formatting rewrite was
performed. The Vite build retained only its existing greater-than-500-KiB
advisory.

Two fresh `build:sidecar` runs produced identical artifacts. The runtime gzip
is **40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
and expands to **104,272,771 bytes**, SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The daemon bundle is **167,878 bytes**, SHA-256
`72f2362a668d19f9ca08364035db78a89dddc7c6d9df12be11a3acdd1d77d595`;
the native macOS daemon is **60,050,544 bytes**, SHA-256
`5b42960153f7732e98ea795574527739034f9000079eaf1491d70840c62ec579`.
Only the native daemon and the two split Linux artifacts exist, generated
artifacts remain ignored, and the rejected monolith remains absent.

The signed report is
`/private/tmp/tend-arc-f-cached-runtime-second-final-review.md`, SHA-256
`529beec8fcd380bf0d893a9a1f4f4d5f3b6fe2ad5ba6232564df66123cd06b4f`.
No `ui/` or `examples/` file changed. The unsupported-target and duplicate
context/session sentences remain centralized but explicitly pending Brian's
approval; this review does not approve them. No remote/configuration access,
dependency installation, smoke, stage, commit, push, or implementation/test/
architecture-doc/product-copy mutation occurred. Untracked `HANDOFF.md` was
not opened, modified, or included. The only repository mutation in this review
was this required final custody/result append, performed after the report was
signed and hashed.

## Arc F second-final review repairs — integrated closure (2026-08-05, uncommitted)

Repair lead goal `019fd2b5-fa8b-7a53-b730-15341464c341` verified the complete
signed report at
`/private/tmp/tend-arc-f-cached-runtime-second-final-review.md`, SHA-256
`529beec8fcd380bf0d893a9a1f4f4d5f3b6fe2ad5ba6232564df66123cd06b4f`,
and coordinated exactly two fresh Sol xhigh builders in the shared worktree.
Builder goal `019fd2b7-0801-7962-aad5-425ccb0c0208` owned SSH, hosting, and
transfer boundaries and completed with **226,178 tokens / 1,158 seconds**.
Builder goal `019fd2b7-41b6-79b1-85e7-237a0e32b131` owned durable ownership,
coordinator recovery, merge/routing arbitration, and view-cache custody and
completed with **224,375 tokens / 1,191 seconds**.

Every review finding and integration seam was repaired through behavior-level
RED → GREEN:

- **M1 SSH lifecycle:** the admitted-startup RED resolved after shutdown and
  the late-forward RED launched `ssh -O forward` after admission closed.
  Lifecycle/master-generation revalidation plus joined start/forward drains
  made both green. Integration then pinned a third RED: a concurrent second
  `stop()` returned before the first drain. The pool now memoizes one shutdown
  promise for every caller; targeted GREEN is **1 / 0** with 3 expectations and
  the complete SSH suite is **27 / 0** with 71 expectations.
- **M2 durable source identity:** duplicate `sourceName` replacement resolved
  instead of rejecting. The durable decoder now makes both context id and
  source name unique. A coordinator RED then proved a distinct-directory
  duplicate still resolved the gateway before rejection; preflight plus a
  post-resolution guard now leave no merger/RPC/ownership ghost, while a real
  same-directory declared-id migration retires then registers safely.
- **M3 staged-byte custody:** mutating staged `tend.context.ts` after sync still
  activated. `host.activate` now re-inspects the exact staged generation for
  owner, private mode, no links, file/byte bounds, manifest identity, and the
  canonical transfer digest immediately before promotion.
- **M4 complete linked graphs:** transfer omitted `nested.ts` behind an external
  linked helper. Fingerprinting and transfer now consume one Bun-resolved graph
  implementation and project each external component beside its own logical
  anchor. The primary reconstructed-tree build, logical collision, independent
  multi-root, and `..` escape cases each went RED → GREEN; collision/escape
  refuse deterministically without narrowing local build acceptance.
- **M5 lost activation acknowledgement:** restart exposed
  `pendingVersion: null` after a lost success response. Sync-reported active
  equality no longer confirms durable ownership. Wrong receipts preserve pending/unconfirmed;
  only an exact decoded idempotent activation receipt clears pending and marks
  ownership confirmed.
- **M6 retained claim arbitration:** a retained remote session plus a new local
  same-id context reported non-ambiguous and cross-merged. Retained session-owning
  contexts now remain machine claims until their last session and never donate
  sessions across machines.
- **M7 archived arbitration:** local plus two remote records with one archived
  id returned all three and restore selected by iteration order. Global
  collection now queries local and sorted known remotes, returns one stable
  representative, keeps complete owner sets, refreshes stale ownership, and
  refuses restore unless exactly one owner can be proved. Restore's archive
  probes stay `{}`; its retained invocation id reaches only the actual restore.
- **S1 immutable-view bounds:** unreferenced `view-10` remained readable.
  Machine/context/fingerprint cache entries now retain only current, active,
  pending, collision-frozen last-good, and retained-session semantic slots.
  Superseded snapshots, collision release, retirement/relocation, redeclaration,
  and shutdown prune everything else without an arbitrary LRU.

The post-integration focused Arc F matrix passes **364 / 0** with **1,683**
expectations across 20 files. The complete unsandboxed Bun gate passes
**981 / 0** with **4,176** expectations across 70 files. Core, UI, and example
TypeScript checks pass. `build:sidecar` passes; the production Vite build passes
with only the existing greater-than-500-KiB advisory; Rust passes **63 / 0**;
split-artifact custody passes **9 / 0**; `git diff --check` is clean. Initial
sandboxed attempts at the Unix-socket focused test, sidecar rename, Vite temp
write, and Cargo target lock failed only with local `EPERM`; their exact
approved reruns outside that restriction passed.

The deterministic runtime gzip remains **40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
and expands to **104,272,771 bytes**, SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The repaired daemon bundle is **171,377 bytes**, SHA-256
`f01abc2e554d35cfd091f8ed1dc7c541b0f52e3dc1bfeed3c08927ec3812e97b`;
the rebuilt native daemon is **60,050,544 bytes**, SHA-256
`e1432aeef7e8f715a4e4cc0655d63d864cd42e1139da24c38268d9fd2e586952`.
The artifact directory contains exactly the ignored native daemon, runtime
gzip, and Linux daemon bundle; the rejected monolith is absent.

No `ui/` or `examples/` source changed, and the 0.1.7 face is preserved. The
unsupported-target and duplicate-context/session draft strings remain
centralized and byte-for-byte unchanged; Brian's product-copy decision is
still pending. No remote access/mutation, Tend configuration access, dependency
installation, staging, commit, push, cutover, smoke, or `HANDOFF.md` read/write
occurred. A new full-diff simplification and a fresh independent **0 MUST / 0
SHOULD** review are owed before the separately approved real-machine smoke.

## Arc F second-repair fresh simplification closure (2026-08-05, uncommitted)

Fresh simplifier goal `019fd2d3-c587-7bf1-9cce-222211219cbc` reviewed the
complete Arc F diff from base `7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e` in
the required reuse, quality/correctness, and efficiency passes. Five additional
behavioral defects were pinned RED before surgical fixes:

- A provisioning lock-holder survived when ownership inspection threw before
  returning a state. Every unretained holder now crosses one `finally` cleanup
  path; only exact `mine` ownership transfers its lifecycle to the caller.
- A durable declaration on an unreachable machine disappeared from the
  coordinator's known-machine set, so archived-session arbitration omitted it.
  Known machine ids are now the stable union of live channels and durable
  declarations; the existing missing-client path refuses unreachable custody.
- A supported linked external helper whose relative sibling was itself linked
  was falsely rejected as an ambiguous transfer layout. The shared Bun graph
  now keeps physical modules plus logical resolver edges and projects each
  uniquely resolved sibling beside its logical importer, preserving exact
  selected bytes, cycles, aliases, and escape/collision refusals.
- Hosted activation validated a pathname before reading it, allowing its inode
  to be swapped in the gap. Manifest and source reads now use `O_NOFOLLOW`
  descriptor custody and prove the same private owner-held inode and metadata
  before, after, and at the final pathname check.
- A second concurrent coordinator `stop()` returned before the first gateway
  drain. All callers now share one memoized abort, stream join, gateway stop,
  and view-cache clear promise.

No further clear reuse, quality/correctness, or efficiency finding remains in
the full Arc F diff. The final focused Arc F matrix passes **433 / 0** with
**2,070** expectations across 21 files. After the last metadata-consistency
tightening, its targeted activation test passes **1 / 0** with 6 expectations
and the final complete unsandboxed Bun gate passes **985 / 0** with **4,189**
expectations across 70 files. Core, UI, and example TypeScript checks pass;
`build:sidecar` and the production UI build pass; Rust passes **63 / 0**;
split-artifact custody passes **6 / 0**; and `git diff --check` is clean. The
production build retains only the existing greater-than-500-KiB Vite advisory.

The deterministic runtime gzip remains **40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
and expands to **104,272,771 bytes**, SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The final daemon bundle is **173,137 bytes**, SHA-256
`f9eba21587d38b9a763082c43d331d8bef967834c6fbb6f9be1227f09d5d13a8`;
the rebuilt native daemon is **60,050,544 bytes**, SHA-256
`93338dd627f14a27115120f00998ffa5dbb4c6a7066d6213768606506eccb800`.
The artifact directory contains exactly the ignored native daemon, runtime
gzip, and Linux daemon bundle; the rejected monolith remains absent.

No `ui/` or `examples/` source changed, and the 0.1.7 face is preserved. The
unsupported-target and duplicate context/session draft strings remain
centralized and unchanged; Brian's product-copy decision remains pending. No
remote access or mutation, Tend configuration access, dependency installation,
staging, commit, push, cutover, smoke, or `HANDOFF.md` read/write occurred. A
fresh independent **0 MUST / 0 SHOULD** review remains owed before the
separately approved real-machine smoke.

## Arc F cached-runtime third final deep review (2026-08-05, uncommitted)

Independent reviewer goal `019fd2f1-006f-76f3-8699-3c23647f41c6` completed a
fresh review of the complete accumulated Arc F surface from base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked files and 28
Arc-F-scoped untracked files. The signed result is **NO-GO — 9 MUST / 0
SHOULD**:

- the fixed `bun-linux-x64` artifact's AVX2/loader/glibc prerequisites are not
  proved by the read-only preflight before remote mutation;
- release rejects a legitimate validated successor transaction lock after a
  successful provision;
- a locally accepted direct out-of-tree relative dependency is omitted from
  the remote transfer;
- required package resolver metadata such as `package.json` exports is omitted
  from the remote transfer;
- the staged root pathname can be swapped after exact reinspection and before
  promotion/hosting;
- live and archived session owners are never unioned into one global
  arbitration set;
- durable remote context owners keyed by a missing/renamed source are absent
  from the pre-activation collision set;
- admitted SSH commands/channels are not bounded/abortable/joined, and daemon
  shutdown awaits hosting before triggering the remote abort owner;
- an orphan socket inode is classified unreachable before transaction-locked
  dead-daemon recovery can run.

Focused Arc F tests pass **433 / 0** across 21 files; the complete Bun gate
passes **985 / 0** with **4,189** expectations across 70 files; core, UI, and
examples type checks pass; the production Vite build passes with only the
existing size advisory; Rust tests pass **63 / 0**; and `git diff --check` is
clean. `cargo fmt --check` remains non-green from long-standing baseline
formatting debt, with no Arc-F-added changed hunk in its rustfmt diff.

Exact temporary artifact reproduction byte-matched the package: native daemon
**60,050,544 bytes**, SHA-256
`93338dd627f14a27115120f00998ffa5dbb4c6a7066d6213768606506eccb800`;
Linux runtime gzip **40,227,794 bytes**, SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`;
Linux daemon bundle **173,137 bytes**, SHA-256
`f9eba21587d38b9a763082c43d331d8bef967834c6fbb6f9be1227f09d5d13a8`.
The artifact directory contains exactly those three files and no obsolete
monolith. Temporary evidence files were removed. UI/Cargo remain 0.1.7 with no
UI source diff; Brian's three centralized strings remain a separate pending
copy decision.

The signed report is
`/private/tmp/tend-arc-f-cached-runtime-third-final-review.md`, SHA-256
`1b9f23ff1579a84b1a66c1305646ec1c884b329fcd64732c31406e01b3b85e13`.
No remote host or user configuration was accessed or mutated; no dependency
installation, smoke/cutover, staging, commit, push, or deployment action was
performed. The unrelated expressly excluded untracked file was not read,
modified, or included. Arc F remains blocked until all nine MUST findings are
corrected and a fresh independent review reaches exactly **0 MUST / 0 SHOULD**.

## Arc F third-final review repair closure (2026-08-05, uncommitted)

Lead goal `019fd323-cdd4-7f90-b980-2a755e231485` integrated exactly two fresh
Sol/xhigh builder goals: runtime/lifecycle goal
`019fd324-55c0-7761-bdec-93b74b516e97` completed in 247,962 tokens / 1,240s,
and graph/hosting goal `019fd324-a62e-7f71-a81c-8058c84d9dca` completed in
251,596 tokens / 1,223s. Inputs were the signed third-final review SHA-256
`1b9f23ff1579a84b1a66c1305646ec1c884b329fcd64732c31406e01b3b85e13`
and measured baseline-runtime feasibility SHA-256
`862c7222475e246c91dd791ff89784464aa9501162646bb6cf3d2ceeee26b502`.

All nine MUST findings were pinned RED and repaired GREEN:

- M1: split-artifact target coverage moved **5 / 1 → 6 / 0** and exact
  preflight coverage **0 / 1 → 1 / 0**. The carried launcher is the measured
  baseline-glibc build, and read-only Linux/x64, kernel >= 3.10, SSE4.2, exact
  loader, and glibc >= 2.25 checks precede preparation.
- M2: validated successor release moved **0 / 1 → 1 / 0**; malformed ownership
  remains fail-closed at **1 / 0**.
- M3: direct relative graph escape refusal moved **0 / 1 → 1 / 0**, and the
  caller-side no-gateway/no-owner/no-machine-effects barrier moved **0 / 1 →
  1 / 0**.
- M4: package exports, main/unrelated-module exclusion, and bounded ancestor
  manifests each moved **0 / 1 → 1 / 0**; nested package boundaries remain
  **1 / 0**. Discovery finished **48 / 0** and carries only Bun-loaded modules
  plus required resolver manifests.
- M5: promotion pathname-swap coverage moved **0 / 1 → 1 / 0**. The hosted
  tree now binds exact promoted digest, generation, and device/inode identity
  before activation begins.
- M6: local-live/remote-archive restore arbitration moved **0 / 1 → 1 / 0**;
  remote-live/local-archive user-route refusal moved **0 / 1 → 1 / 0**. The
  complete restore matrix and unavailable-owner cases are green, and every
  session-addressed route refreshes the global live-plus-archive claim set.
- M7: restarted unreachable durable owner versus differently named local
  claimant moved **0 / 1 → 1 / 0**. Durable context-id claims now join complete
  discovery before activation and defer collided-owner retirement.
- M8: admitted short-command shutdown moved **0 / 1 → 1 / 0**, admitted spawned
  channel shutdown moved **0 / 1 → 1 / 0**, and the daemon shutdown-order
  lifecycle test was added GREEN at **1 / 0**. All admitted SSH work is bounded
  or abortable, registered, and joined.
- M9: transaction-locked proved orphan-socket recovery moved **0 / 1 → 1 / 0**;
  live and unprovable socket occupants remain untouched at **1 / 0**.

The integrated unsandboxed Arc F adversarial matrix passes **435 / 0** with
**2,105** expectations across 21 files. The complete unsandboxed Bun gate
passes **1,007 / 0** with **4,279** expectations across 70 files. Core, UI, and
example TypeScript checks pass. The production UI build passes with 1,803
modules and only the existing greater-than-500-KiB advisory. Rust tests pass
**63 / 0**. `cargo fmt --check` remains non-green only from documented baseline
formatting debt in unchanged Rust files. Diff hygiene is clean.

Two complete sidecar builds produced byte-identical outputs. The native daemon
is **60,050,544 bytes**, SHA-256
`8db2159933530d560af20531d4e4674e5c4fee7b9171e68f082e663d5c2ad2fd`; the
baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`, and
expands to **103,699,331 bytes**, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`; the
daemon bundle is **179,506 bytes**, SHA-256
`a8eccb781b4e7cfbd0f65df248011a47f04d4f4404307013f6260776f2e80884`.
Artifact custody contains exactly those three ignored split resources, no
symlinks or extras, and no rejected monolith.

Custody remained on branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`; the index stayed empty. There was
no remote or user-configuration access, dependency installation, staging,
commit, push, cutover, or smoke, and the expressly excluded untracked file was
not read, modified, or included. No `ui/` or `examples/` source changed; the
0.1.7 face and all three centralized product-copy drafts remain byte-unchanged.

Remaining obligations are explicit: Brian's decision on the three copy drafts,
a brand-new full-diff simplifier, and a brand-new independent review returning
exactly **0 MUST / 0 SHOULD**. Only then may the separately approved real-machine
smoke run; no smoke authorization was inferred here.

## Arc F third-repair fresh simplification closure (2026-08-05, uncommitted)

Fresh simplifier goal `019fd342-1603-74c2-bf28-06445c9eca63` audited the
complete accumulated Arc F surface from base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e` through the required reuse,
quality/correctness, and efficiency lenses. Five additional hardening changes
were made:

- SSH master check/forward/exit commands now use the same bounded, abortable,
  joined command owner as remote execution. RED check and forward cases proved
  shutdown had previously left admitted short commands outside lifecycle
  custody; GREEN cases prove abort propagation and underlying-runner drain.
- Canonical `ssh -G` identity resolution is now bounded before pool ownership
  and is aborted and joined by pool shutdown. Its RED case observed no signal;
  GREEN observes the abort and keeps shutdown pending until the underlying
  runner actually settles.
- Production subprocess output overflow now escalates from TERM to a bounded
  KILL and joins the real child exit. A real TERM-ignoring subprocess pinned the
  prior shutdown hang before the fix and now settles after escalation.
- The remote glibc loader-version preflight now parses a streamed, C-locale,
  4,096-byte-bounded first line with exact version grammar, control-byte,
  component-length, leading-zero, and >= 2.25 checks. Ten adversarial parser
  cases cover accepted and rejected boundaries. This was audit hardening rather
  than a locally executable Linux RED.
- Global archive refresh now starts sorted-machine reads concurrently, then
  consumes their results in the same canonical order. A barrier test proves all
  reads are admitted before any is released without using wall-clock timing;
  fail-closed unavailable-owner behavior is unchanged.

The remaining graph/package transfer, stage-to-promote identity/digest and
rollback, transaction-successor and stale-socket recovery, durable source
claims/reconciliation/rename, live-plus-archive arbitration, unavailable-owner,
and remote-view-cache surfaces were re-audited without another confirmed
correctness finding.

The final focused Arc F matrix passes **442 / 0** with **2,112** expectations
across 20 files. The complete unsandboxed Bun gate passes **1,021 / 0** with
**4,296** expectations across 70 files. Core, UI, and example TypeScript checks
pass. The production Vite build passes after transforming 1,803 modules, with
only the existing greater-than-500-KiB advisory. Rust behavior tests pass
**63 / 0**. Post-rebuild launcher/artifact custody passes **7 / 0** with 15
expectations, and `git diff --check` is clean. `cargo fmt --check` remains
non-green from the documented repository baseline formatting debt visible in
untouched Rust files; no unrelated mass-formatting rewrite was made. Initial
sandboxed sidecar, Vite, and Cargo writes failed only with local `EPERM`; their
exact approved reruns outside that restriction passed.

Two complete sidecar builds produced byte-identical outputs. The native daemon
is **60,050,544 bytes**, SHA-256
`40eba0d12464ea7531c79a3d0523506f30b5a95c8b2a1f30bcbf9e576e9fd4b3`;
the baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and expands to a **103,699,331-byte** ELF x86-64 executable with interpreter
`/lib64/ld-linux-x86-64.so.2`, maximum referenced glibc symbol **GLIBC_2.25**,
and SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`;
the daemon bundle is **180,096 bytes**, SHA-256
`edebc410ad4d53c9a0c6c6c3a42e1e2f709d06a2a6973ccb2824e59af333d9da`.
Artifact custody contains exactly those three ignored regular files, with no
symlinks, tracked generated binaries, extras, or rejected monolith.

Custody remains on branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked files, 28
Arc-F-scoped untracked files, and an empty index. No `ui/` or `examples/` source
changed; the 0.1.7 face and all three centralized product-copy drafts remain
byte-unchanged. There was no remote or user-configuration access, dependency
installation, staging, commit, push, cutover, or smoke, and the expressly
excluded untracked file was not read, modified, or included.

Remaining obligations are Brian's decision on the three copy drafts and a
brand-new independent full-diff review returning exactly **0 MUST / 0 SHOULD**.
Only then may the separately approved real-machine smoke run; no smoke
authorization was inferred here.

## Arc F cached-runtime fourth-final independent review (2026-08-05, uncommitted)

Independent reviewer `/root/arc_f_cached_runtime_fourth_final_review` completed
goal `019fd35f-f90e-7e03-8dbb-1ba863e4b40a` against branch
`claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`. The signed result is
**NO-GO — 5 MUST / 0 SHOULD**. The report is
`/private/tmp/tend-arc-f-cached-runtime-fourth-final-review.md`, SHA-256
`c892e69f7832c1f0d25d1b84a44082a4599a4f9c712bf58eebf45f9ce4a43532`.

The five confirmed MUST findings are:

1. SSH shutdown has a shared lifecycle-custody defect: spawned channels may
   survive TERM/KILL while `close()` returns, the master can hang forever after
   TERM without escalation, and startup failure terminates without joining.
2. A direct absolute out-of-root import can build locally but is silently
   omitted from context transfer, leaving the transferred context unbuildable.
3. Distinct archived context/source ownership claims on the same machine
   collapse into one machine claim, so an ambiguous `sessions.restore` is
   routed instead of rejected.
4. The glibc loader-version preflight applies `LC_ALL=C` only to `awk`; the
   loader itself inherits the ambient locale despite the exact English parser.
5. A rejected zellij runner promise leaves the private credential wrapper and
   its session token on disk.

The complete Bun suite initially produced 958 pass / 63 sandbox `EPERM`
failures; the exact approved unsandboxed rerun passed **1,021 / 0** with 4,295
expectations across 70 files. Core, UI, and example type checks passed. The
isolated production Vite build passed after transforming 1,803 modules, with
only the existing >500 KiB advisory. An isolated full sidecar rebuild passed
and reproduced byte-identical outputs. Rust initially produced 58 pass / 5
Unix-socket sandbox `EPERM` failures; the exact approved unsandboxed rerun
passed **63 / 0**. `git diff --check` passed. `cargo fmt --check` remains
non-green only for the documented repository baseline formatting debt and was
not counted as a new finding.

Artifact custody still contains exactly the three ignored regular files: the
60,050,544-byte native daemon (SHA-256
`40eba0d12464ea7531c79a3d0523506f30b5a95c8b2a1f30bcbf9e576e9fd4b3`),
the 40,044,453-byte runtime gzip (SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`),
and the 180,096-byte daemon bundle (SHA-256
`edebc410ad4d53c9a0c6c6c3a42e1e2f709d06a2a6973ccb2824e59af333d9da`).
The runtime expands to a 103,699,331-byte ELF x86-64 executable, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
interpreter `/lib64/ld-linux-x86-64.so.2`, maximum referenced glibc symbol
`GLIBC_2.25`. The obsolete monolith remains absent.

Version `0.1.7` remains aligned, no UI face source changed, and the unsupported
target, ambiguous-context, and ambiguous-session copy drafts remain unchanged
and pending Brian's decision. The approved canonical reconnect rule was
honored and was not treated as a finding.

This review made no implementation, test, copy, or architecture-document
change. Its only repository write was this required custody/result append. It
did not access remote or user configuration, install dependencies, stage,
commit, push, cut over, or smoke-test. The expressly excluded untracked
`HANDOFF.md` was not read, touched, or included. The five MUST findings require
repair and another brand-new independent full-diff review; there is no GO or
smoke authorization.

## Arc F fourth-final review repair closure (2026-08-05, uncommitted)

Lead goal `019fd37d-acbb-7383-8b7f-333547d01224` integrated exactly two fresh
Sol/xhigh builder goals. M1/M4 goal
`019fd37e-571a-76f0-8af1-e45e4027e742` completed in 228,834 tokens / 952s;
M2/M3 goal `019fd37e-8170-7be3-943e-a41c94c6d823` completed in 271,210 tokens /
646s. The signed input was fourth-final review SHA-256
`c892e69f7832c1f0d25d1b84a44082a4599a4f9c712bf58eebf45f9ce4a43532`.

All five MUST findings were repaired through vertical RED to GREEN slices:

- M1 master-shutdown RED was blocked after TERM; GREEN escalates TERM to KILL
  and joins actual exit. A remote surviving KILL changed resolved to bounded
  rejected retirement; failed startup changed TERM-only to TERM/KILL plus join;
  a retirement failure now waits for every registered drain before reaching
  every repeated/concurrent stop caller. The production runner's real
  TERM-ignoring child proves KILL and actual exit.
- M2 an absolute out-of-root import built locally while transfer unexpectedly
  resolved; GREEN rejects through the centralized ambiguous-layout law. Its
  caller records zero gateway resolves, daemon starts, remote RPCs, or ownership
  claims.
- M3 distinct same-machine archive context claims initially routed; GREEN makes
  all session-addressed routes and restore ambiguous. Same-identity duplicates
  initially selected an input-order representative; GREEN selects the same
  complete wire-row representative across reversed input and restores once.
- M4 a localized loader producer initially observed no C locale and made the
  pipeline fail; GREEN observes `LC_ALL=C` in the producer while the streamed,
  exact, 4,096-byte-bounded parser remains intact.
- M5 a rejected zellij runner initially left a wrapper containing the session
  token; GREEN propagates the identical rejection object and leaves no wrapper,
  preserving established cleanup-error precedence.

The integrated 21-file Arc F adversarial matrix passes **479 / 0** with
**2,212** expectations. The complete Bun gate passes **1,031 / 0** with
**4,331** expectations across 70 files. Core, UI, and example TypeScript are
clean. The production Vite build passes after 1,803 modules with only the
existing >500 KiB advisory. Rust passes **63 / 0**; `cargo fmt --check` remains
non-green only for documented formatting debt in Rust files outside this
repair. Initial restricted test/socket, sidecar-write, and Vite-temp failures
were local `EPERM`; each exact approved rerun outside that restriction passed.

Two complete sidecar builds are byte-identical. The native daemon is
**60,067,056 bytes**, SHA-256
`a4c815c84cbd5354e4e2a22f282b543016f21e0c0faa594a235876c44ea9912e`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and expands to the **103,699,331-byte** ELF x86-64 runtime with interpreter
`/lib64/ld-linux-x86-64.so.2`, maximum symbol `GLIBC_2.25`, and SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`;
the daemon bundle is **180,979 bytes**, SHA-256
`b3b07d4b91f340c21608888d179821fe5ce74bd717a21466d695f3b7679950de`.
Artifact custody contains exactly those three ignored regular files with no
symlinks, extras, or obsolete monolith.

Custody remains on branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`; the index stayed empty. Version
0.1.7, the UI face, and the unsupported-target, ambiguous-context, and
ambiguous-session draft strings remain unchanged. No remote or user
configuration was accessed, no dependency installed, and no stage, commit,
push, cutover, or smoke action occurred.

Remaining obligations are Brian's decision on the three centralized copy
drafts, a brand-new full-diff simplifier, and a brand-new independent review
returning exactly **0 MUST / 0 SHOULD**. Only then may the separately approved
real-machine smoke run; no smoke authorization was inferred here.

## Arc F fourth-repair fresh simplification closure (2026-08-05, uncommitted)

Fresh simplifier goal `019fd394-e24d-71e1-91ed-b461ba8d9fe7` audited the
complete accumulated Arc F diff against rebuild-plan custody, ownership,
activation, routing, transfer, receipt, cache, process-retirement, and shutdown
laws. Seven additional lifecycle/resource defects were pinned RED and repaired
GREEN with surgical reuse:

- SSH pool shutdown now joins every connection even when an earlier retirement
  rejects, and provisioning reuses the same truthful TERM/KILL/actual-exit
  process retirer as the SSH pool. A lock holder that survives KILL is never
  reported stopped.
- Zellij removes its credential wrapper before awaiting rejected terminal
  cleanup, so a hung cleanup cannot retain the token-bearing file.
- Daemon shutdown observes every owner, preserves the server/hosting/session/
  remote/snapshot/writer drain order, and reports the first failure only after
  all owners have settled.
- Remote-coordinator stop joins an admitted durable-ownership restore before
  clearing sources; context-host stop likewise joins every activation drain
  before reporting a loop-stop failure. Non-blocking post-publication
  retirements use settled aggregation so one rejection cannot become
  unhandled or abandon observation of its paired drain.
- A refused or handler-failed remote snapshot stream now cancels its accepted
  response body, preventing unread forwarded channels from accumulating across
  reconnects.

The graph-escape and hosting-bound audits also added retained adversarial pins:
a locally buildable dynamic absolute dependency outside the context root is
refused before delegation, and exactly 4,096 hosted files remain accepted while
4,097 are refused by the shared sync/activation bound. Archive identities and
routing, glibc producer locale/banner bounds, active-pair recovery, durable
ownership, receipt/cache laws, and the remaining nested owners required no
semantic change. No further clear reuse, quality, or efficiency finding remains
in the reviewed Arc F diff.

The final focused 21-file Arc F matrix passes **488 / 0** with **2,236**
expectations. The complete unsandboxed Bun gate passes **1,040 / 0** with
**4,354** expectations across 70 files. Core, UI, and example TypeScript checks
pass. The production Vite build passes after 1,803 modules with only the
existing >500 KiB advisory. Rust behavior passes **63 / 0**; the known
repository-wide `cargo fmt --check` debt remains outside this surgical repair.
Post-build launcher/artifact custody passes **7 / 0** with 15 expectations, and
diff hygiene is clean. Restricted socket/tmux, Vite-temp, and Cargo-target
writes initially failed only with local `EPERM`; their exact approved reruns
outside that restriction passed.

Two complete sidecar builds produced byte-identical artifacts. The native
daemon is **60,067,056 bytes**, SHA-256
`f356310783ac8a2a1de8a833cd349d324570d97302e34503f58eacf048a542bb`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and expands to the **103,699,331-byte** ELF x86-64 runtime with interpreter
`/lib64/ld-linux-x86-64.so.2`, maximum referenced symbol `GLIBC_2.25`, and
SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`;
the daemon bundle is **181,611 bytes**, SHA-256
`f0f6ab7f21870b5c1e6e6bb0e700496521a89b1aa3023e49004388aa9e0d0f22`.
Artifact custody contains exactly those three ignored regular files, with no
symlinks, tracked generated outputs, extras, or obsolete monolith.

Custody remains on branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`; the index remains empty. Version
0.1.7, the UI face, and the unsupported-target, ambiguous-context, and
ambiguous-session draft strings are unchanged. No remote or user-configuration
access, dependency installation, staging, commit, push, cutover, smoke, or
`HANDOFF.md` read/write occurred.

Remaining obligations are Brian's decision on the three centralized copy
drafts and a brand-new independent full-diff review returning exactly **0 MUST
/ 0 SHOULD**. Only then may the separately approved real-machine smoke run; no
smoke authorization was inferred here.

## Arc F cached-runtime fifth-final independent review (2026-08-05, uncommitted)

Fresh independent reviewer goal `019fd3b5-59f8-75b3-a76a-4d42335fbf89`
audited the complete 51-path accumulated Arc F diff against the fixed rebuild
plan and returned **NO-GO — 13 MUST / 0 SHOULD**. This is not a GO signature.

The blockers are: the production short-command SSH runner can wait forever
after SIGKILL; remote response-body cancellation is detached; one remote
retirement failure starves later removed sources; global archive collection
returns while sibling reads remain live; retained remote reload drops its
invocation id at the activation hop; the remote retirement shell promotes
after SIGKILL without proving actual exit; a hosted-generation cleanup fsync
failure can make rollback delete both old and new generations; retired old
loop stops are absent from shutdown custody; recovery inventories omit
Tend-pattern entries of the wrong filesystem type; transfer's later
fingerprint comparison admits ABA/hybrid bytes; transfer collection lacks the
host's pre-gateway file/byte bounds; provisioning reads or hashes unbounded
records/manifests/cache candidates before size validation; and SIGTERM/SIGINT
sidecar cleanup has neither one memoized owner nor an all-settled unlink drain.

Adversarial evidence reproduced the SSH never-exit wedge, detached stream
cancel, retirement starvation, archive early return, repeated retained remote
activation, dual-generation hosting loss, and old-loop shutdown escape. An
actual local Bun Unix-socket fixture showed `server.stop(true)` does wait for
an admitted handler, so that provisional concern was dismissed. The
accepted-session zellij wrapper concern was also dismissed because the fixed
contract retains it until terminal absence is proved.

The focused Arc F matrix passes **488 / 0** with **2,235** expectations across
21 files. The complete Bun suite passes **1,040 / 0** with **4,354**
expectations across 70 files. Core, UI, and example TypeScript checks pass.
Rust passes **63 / 0** on the exact approved unsandboxed rerun after five
sandbox-only Unix-socket `EPERM` failures. `cargo fmt --check` remains
non-green only for documented baseline formatting debt in unchanged Rust
files. Diff hygiene is clean. Isolated sidecar and Vite builds pass; Vite
transforms 1,803 modules with only the existing >500-KiB advisory.

The isolated sidecar build is byte-identical to custody. Exactly three ignored
artifacts stand: the **60,067,056-byte** native daemon SHA-256
`f356310783ac8a2a1de8a833cd349d324570d97302e34503f58eacf048a542bb`,
the **40,044,453-byte** runtime gzip SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and the **181,611-byte** Linux daemon bundle SHA-256
`f0f6ab7f21870b5c1e6e6bb0e700496521a89b1aa3023e49004388aa9e0d0f22`.
The gzip integrity check passes and expands to 103,699,331 bytes, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.

The signed report is
`/private/tmp/tend-arc-f-cached-runtime-fifth-final-review.md`, SHA-256
`ef6dfbfc049a3a20509f41196c782d702fff951903f0ab2a20e2e084350ae533`.
Version 0.1.7, the UI face, and the three centralized Brian-owned copy drafts
remain unchanged; copy approval stays external to the review counts. Branch
`claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, and the empty index are
unchanged. The review made no implementation, test, copy, or architecture-doc
edit. No remote/user-configuration access, dependency installation, stage,
commit, push, cutover, smoke, or `HANDOFF.md` read/write occurred. This final
custody append was the review's only repository write.

## Arc F fifth-final review repair closure (2026-08-05, uncommitted)

Lead repair goal `019fd3df-47e7-7180-ad25-cb8a4ddbed21` verified signed review
`/private/tmp/tend-arc-f-cached-runtime-fifth-final-review.md`, SHA-256
`ef6dfbfc049a3a20509f41196c782d702fff951903f0ab2a20e2e084350ae533`,
and integrated exactly two fresh Sol/xhigh builders. Machine/process/provision
goal `019fd3e0-1d58-7b41-a5c5-b8d1ba87fe18` completed in **254,412 tokens /
1,189 seconds**. Data/remote-transaction goal
`019fd3e0-6109-7fa0-ad96-67b11faf4472` completed in **244,675 tokens / 1,228
seconds**. Ownership stayed disjoint; the only coordinated seams were the
retained activation-id parameter and the sidecar's production use of the one
immutable transfer snapshot.

All **13 MUST / 0 SHOULD** findings were repaired through vertical RED→GREEN
behavior tests:

- **M1:** the never-exiting short SSH runner moved **0 / 1 → 1 / 0**; TERM,
  KILL, and the bounded post-KILL custody refusal now remain inside every
  registered drain.
- **M2:** detached response cancellation moved **0 / 1 → 1 / 0**; the expanded
  remote-stream matrix passes **4 / 0** and proves cancellation joins before
  return while a primary protocol/handler failure stays primary.
- **M3:** a failed `alpha` retirement previously left the file at **22 / 1**
  plus an unhandled rejection and never contacted `beta`; the complete
  retirement file passes **23 / 0**, removes successes, retains refusals, and
  reports only after every source settles.
- **M4:** fail-fast archive collection moved **0 / 1 → 1 / 0**; the archive
  subset passes **3 / 0**, keeping the invocation pending on its slow sibling
  before selecting the first stable machine-order failure.
- **M5:** retained reload replay moved **0 / 1 → 1 / 0** (synthetic revision 3
  becomes exact revision 2). The unsandboxed reader/coordinator/remote fixture
  also passes **1 / 0** with 12 expectations: two transport attempts carry the
  same retained id and the remote activation executes once.
- **M6:** daemon retirement without post-KILL identity polling moved **0 / 1 →
  3 / 0** across ordinary replacement and recovery. Promotion/start now waits
  for exact `/proc` uid/executable/argv disappearance or fails.
- **M7:** the injected prior-cleanup fsync that deleted both generations moved
  **0 / 1 → 1 / 0**. Parent fsyncs and rollback operations settle; promoted
  active stays until previous restoration succeeds, and hosting reconciles to
  the durable survivor while rollback failure remains visible.
- **M8:** replaced-loop shutdown escape moved **0 / 1 → 1 / 0**; the broader
  stop/shutdown subset passes **8 / 0**. Every loop has one memoized stop owner
  retained in the shutdown-visible ledger through pending/rejected settlement.
- **M9:** type-filtered crash inventory moved **0 / 1 → 1 / 0** with 18
  expectations. Exact Tend generation/stage/owner names are inventoried
  independent of type and fully validated before mutation.
- **M10:** the later-pass ABA/hybrid acceptance moved **0 / 1 → 1 / 0**; a
  separate changed→restored ABA test passes **1 / 0**. One producer-computed,
  recursively frozen snapshot now owns the resolved graph, exact bytes,
  whole/activation fingerprints, and transfer digest; no caller brand or later
  live fingerprint pass exists, and collection retries at most once.
- **M11:** package/shared count overflow and aggregate byte overflow each moved
  **0 / 1 → 1 / 0**. The inclusive 4,096-file/64-MiB budget is checked through
  per-file stat and running totals before retained reads, shared across ordinary
  files, package boundaries, and linked external graphs.
- **M12:** unbounded private manifest/lock/cache inspection moved **0 / 1 → 1 /
  0** with 20 expectations; the install/replacement/recovery subset passes **3
  / 0**. Every content read/hash is preceded by exact type/link/owner/mode/size
  proof, using locally carried runtime/bundle byte sizes where known.
- **M13:** the dual-signal shutdown fixture moved from missing export and **0 /
  1** to the full sidecar file at **6 / 0** with 28 expectations. SIGTERM and
  SIGINT share one memoized owner; component drains and both unlink outcomes
  settle before stable first-error selection and process exit.

The final unsandboxed 21-file Arc F adversarial matrix passes **501 / 0** with
**2,297** expectations. The complete unsandboxed Bun gate passes **1,053 / 0**
with **4,415** expectations across 70 files. Core, UI, and example TypeScript
checks pass. The explicit UI suite passes **227 / 0** with **856** expectations;
the production Vite build transforms 1,803 modules and has only the established
>500-KiB advisory. Rust behavior passes **63 / 0**. Post-build launcher/artifact
custody passes **7 / 0** with 15 expectations, and diff hygiene is clean.

Two complete sidecar builds are byte-identical. The native daemon is
**60,067,056 bytes**, SHA-256
`de046015ae96f102f5f5c34426ca79287b726aec8b6d07edfa64c1fb519c8a3f`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the daemon bundle is **189,528 bytes**, SHA-256
`c334f56c03bc60913ec8fd96df1410951c6f6c31fd71089eb9e925a578027038`.
The gzip integrity check passes and expands to the **103,699,331-byte** Linux
x86-64 ELF with interpreter `/lib64/ld-linux-x86-64.so.2`, maximum referenced
symbol `GLIBC_2.25`, and SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; no symlink, tracked
generated artifact, extra, or obsolete monolith exists.

Custody remains on branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`; the index remains empty. Version
0.1.7 agrees across Rust, Tauri, and wire vocabulary. No `ui/` or `examples/`
source changed. The unsupported-target, ambiguous-context, and
ambiguous-session centralized drafts remain byte-unchanged and await Brian's
decision. No remote or user-configuration access, dependency installation,
stage, commit, push, install, cutover, or smoke occurred.

Remaining obligations are explicit: Brian's decision on the three copy drafts,
a brand-new full-diff simplifier over this fifth-repair surface, and a brand-new
independent review returning exactly **0 MUST / 0 SHOULD**. Only then may the
separately approved real-machine smoke run; no smoke authorization was inferred
from repair custody.

### 2026-08-05 — sixth independent cached-runtime final review: NO-GO

The signed sixth review is `/private/tmp/tend-arc-f-cached-runtime-sixth-final-review.md`,
SHA-256 `326be101c8b8cfc91f07f071f85d469644d37bba27afd92c78fd3ca1d14be7e6`.
Its final independent result is **NO-GO — 9 MUST / 0 SHOULD** across all 23
tracked modifications and 28 Arc-F untracked files (51 files total), excluding
`HANDOFF.md` by path. The blockers are: rejected SSH exit observation accepted
as process retirement; packaged-artifact pathname custody plus unbounded gzip
expansion; malformed reserved transaction/cache names omitted from inventory;
signal ownership installed only after slow boot; emitted snapshot trees checked
for build success rather than exact resolver/fingerprint equivalence;
provision-lock cleanup replacing the primary error; failed-boot rollback
unlinking successor-owned endpoints; remote-context stop not draining admitted
operations/ownership writes; and retained activation acknowledgement preceding
durable local ownership confirmation.

The approved unsandboxed focused matrix passes **512 / 0** with **2,354**
expectations across 21 files, and the complete suite passes **1,064 / 0** with
**4,473** expectations across 70 files. Core/UI/example type checks, the **227 /
0** UI suite, isolated 1,803-module production build, isolated sidecar build,
`cargo check --locked`, **63 / 0** Rust tests, artifact byte-equivalence and
gzip integrity, and diff hygiene pass. `cargo fmt --check` remains non-green on
both base and current trees for the same broad baseline debt and is not a new
Arc-F finding. No implementation, test, product-copy, architecture-document,
remote/configuration, dependency, index, commit, push, install, cutover, or
smoke mutation occurred; this custody/result append is the review's only
repository write.

## Arc F sixth-final review repair closure (2026-08-05, uncommitted)

Lead repair goal `019fd44a-006f-77a3-8e48-d01364648f40` verified signed review
`/private/tmp/tend-arc-f-cached-runtime-sixth-final-review.md`, SHA-256
`326be101c8b8cfc91f07f071f85d469644d37bba27afd92c78fd3ca1d14be7e6`,
and integrated exactly two fresh Sol/xhigh builders. SSH/artifact/recovery goal
`019fd44a-f49b-70a3-b4cc-de7ce30399e1` completed in **323,482 tokens / 1,258
seconds**. Boot/resolver/endpoint goal
`019fd44b-1b9d-7d81-bf88-4a9bb002830e` completed in **304,112 tokens / 1,243
seconds**. Ownership stayed disjoint; the first builder explicitly handed
`remote-contexts` custody back before the lead repaired coordinator shutdown and
durable acknowledgement order.

All **9 MUST / 0 SHOULD** findings were repaired through vertical RED→GREEN
behavior tests:

- **M1 process retirement:** a rejected `exited` observation no longer counts as
  exit proof. TERM/KILL still run, then the rejection remains a joined custody
  failure.
- **M2 packaged artifacts:** pathname substitution and oversize/bomb fixtures now
  fail closed. Runtime and bundle reads are descriptor-first `O_NOFOLLOW`,
  stable-path, exact-read operations capped at 64 MiB and 1 MiB; gzip expands
  incrementally under a 256-MiB ceiling.
- **M3 recovery inventory:** malformed reserved transaction, owner, active, and
  cache names are discovered name-first independent of type and refused before
  mutation or GC.
- **M4 signal custody:** SIGTERM/SIGINT ownership is installed before asynchronous
  boot. A held boot is aborted, its already-created and late owners join the
  same rollback drain, and signal handling stays memoized.
- **M5 resolver equivalence:** source and emitted snapshot builds now compare a
  canonical transcript covering success, loaded logical/physical module
  identity, importer identity, resolve directory, specifier, and edge kind. A
  manifest swap that preserves build success is refused.
- **M6 error precedence:** transaction and provision-lock release are observed
  independently; dual failure is an aggregate ordered primary then cleanup, so
  release cannot replace the transaction error.
- **M7 endpoint ownership:** boot captures the published socket/lock device and
  inode. Rollback and final shutdown use the same compare-unlink owner and leave
  successor-published endpoints standing.
- **M8 coordinator stop:** every sync/reconcile/remove/activate operation is
  synchronously admitted under one abort signal, and stop joins those operations,
  the serialized ownership write, snapshot streams, and gateway. Awaited
  boundaries block post-stop RPC and publication.
- **M9 durable confirmation:** the exact activation receipt is persisted as
  confirmed before retained-answer acknowledgement or in-memory publication.
  A ledger-write failure keeps the answer retained and ownership pending; retry
  reuses the invocation and the remote activation still executes once.

The restricted focused run reached **483 / 45**, with every failure attributable
to the sandbox's Unix-socket/tmux `EPERM`. The exact approved 21-file rerun passes
**528 / 0** with **2,427** expectations. The complete Bun gate passes **1,080 /
0** with **4,546** expectations across 70 files. Core, UI, and example
TypeScript checks pass. The explicit UI suite passes **227 / 0** with **856**
expectations; the production Vite build transforms 1,803 modules and reports
only the established >500-KiB advisory. Post-build launcher/artifact custody
passes **7 / 0** with 15 expectations. Rust passes **63 / 0** and `cargo check
--locked`.

`cargo fmt --check` remains non-green baseline debt in the same five files on
base and current. Base has 41 reported hunks (attachment 21, daemon 11, lib 5,
settings 2, uds 2); current has 40 (attachment 21, daemon 11, lib 4, settings 2,
uds 2), so this repair adds no formatting debt.

Two complete sidecar builds are byte-identical. The native daemon is
**60,083,568 bytes**, SHA-256
`170daabde1b335d827e7bea0b5bf27198e4e6c7b0fd6444a2dfa682cabea2a0c`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the daemon bundle is **205,198 bytes**, SHA-256
`84af1176f27ca33476c8ea96b47ec57d30edc233de90a096cc088f5975701fda`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 runtime SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; no symlink, tracked
generated artifact, extra, or obsolete monolith exists.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. Diff hygiene is clean. Version
0.1.7 agrees across Rust, Tauri, and wire vocabulary. No `ui/` or `examples/`
source changed. The unsupported-target, ambiguous-context, and
ambiguous-session centralized drafts remain byte-unchanged and await Brian's
decision. No remote or user-configuration access, dependency installation,
stage, commit, push, install, cutover, smoke, or `HANDOFF.md` read/write occurred.

Remaining obligations are Brian's copy decision, a brand-new full-diff
simplifier over this sixth-repair surface, and a brand-new independent review
returning exactly **0 MUST / 0 SHOULD**. Only then may the separately approved
real-machine smoke run; no smoke authorization was inferred from repair custody.

## Arc F sixth-repair fresh simplification closure (2026-08-05, uncommitted)

Fresh Sol/xhigh simplifier goal `019fd46c-569c-7f90-bf76-5cb33c26edef`
reviewed the complete 51-path Arc F sixth-repair surface (23 modified tracked
paths and 28 Arc-F-scoped untracked paths), excluding unrelated `HANDOFF.md` by
path. The reuse, quality, and efficiency passes retained the explicit
security-boundary validation in provisioning, SSH, transfer, recovery, and
hosting code; consolidating those unlike checks would have hidden custody rather
than simplified it.

Five concrete simplifications landed without changing public API, product copy,
version, UI, or architecture:

- remote archive and tool discovery now share one ordered `Promise.allSettled`
  join; independent remote tool reads begin together, every admitted read
  settles, results retain machine order, and the first stable machine-order
  failure remains authoritative;
- a new tool-discovery concurrency test moved **0 / 1** with 2 expectations to
  green; the combined archive/tool ordering subset passes **3 / 0** with 6
  expectations;
- daemon boot no longer retains dead terminal state or destructures nine unused
  owners after the boot promise has already established custody;
- provisioner `ensure` uses one `finally` owner to clear its exact memoized
  transaction after either outcome; and
- terminal launch code removes a duplicated wrapper path expression and an
  unnecessary environment non-null assertion.

The affected five-file suite passes **115 / 0** with **477** expectations. The
approved unsandboxed 21-file Arc F adversarial matrix passes **529 / 0** with
**2,430** expectations. The complete Bun gate passes **1,081 / 0** with
**4,546** expectations across 70 files. Core, UI, and example TypeScript checks
pass. The explicit UI suite passes **227 / 0** with **856** expectations; the
production Vite build transforms 1,803 modules and reports only the established
>500-KiB advisory. Rust behavior passes **63 / 0**, and `cargo check --locked`
passes. `git diff --check` is clean.

`cargo fmt --check` remains broad baseline debt rather than an Arc F regression:
base reports 41 hunks and current reports 40. This TypeScript-only simplification
adds no Rust formatting debt.

Two complete post-simplification sidecar builds are byte-identical. The native
daemon is **60,083,568 bytes**, SHA-256
`395cca613d622ab33bf8713cbd51dc7bd8bd18d8bf1b4f65ffb4df14182d63d2`;
the baseline Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable Linux daemon bundle is **205,224 bytes**,
SHA-256
`c5aa4220bfaf3a14dddd0c694eb465c45c499c4331a1b1b349ae050bd3a1a359`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** runtime,
SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; no generated artifact is a
symlink or tracked, and no extra or obsolete monolith exists.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, with an empty index. Version 0.1.7
agrees across Rust, Tauri, and wire vocabulary. No `ui/` or `examples/` source
changed. The unsupported-target, ambiguous-context, and ambiguous-session
centralized drafts remain byte-unchanged and await Brian's decision. No remote
or user-configuration access, dependency installation, stage, commit, push,
install, cutover, smoke, or unrelated-file read/write occurred.

The fresh simplifier obligation is complete. Remaining obligations are Brian's
copy decision and a brand-new independent full-diff review returning exactly
**0 MUST / 0 SHOULD**; only then may the separately approved real-machine smoke
run.

## Arc F seventh-final review repair closure (2026-08-05, uncommitted)

Lead repair goal `019fd49b-4f9d-7822-9b2a-44e3e9bf7bd8` verified the signed
seventh review at
`/private/tmp/tend-arc-f-cached-runtime-seventh-final-review.md`, SHA-256
`96d8edc007037c3c6ae0fdf7830efc30fd0ca1dc6377853b080ddfc562e385b3`,
and integrated exactly two disjoint Sol/xhigh builders. SSH-custody goal
`019fd49b-ee5f-7c80-a8f4-b776360eec11` completed in **157,658 tokens / 496
seconds**; invocation/drain goal
`019fd49c-16b1-73f2-8bd9-5e4a1cd35d2c` completed in **179,676 tokens / 1,231
seconds**. No additional builders or overlapping file ownership were used.

All **6 MUST / 0 SHOULD** findings were repaired through behavior-level
vertical RED→GREEN cycles:

- **M1 caller cancellation:** the concrete SSH pool now composes the caller
  signal with its deadline/shutdown signal and joins the actual runner drain
  before reporting lock loss. The direct caller-cancellation test moved **0 / 1
  → 1 / 0**, and a concrete pool→provisioner fixture proves a held
  `tend-recover` mutation cannot escape foreground lock loss. The focused
  SSH/provisioner matrix passes **85 / 0** with 342 expectations.
- **M2 monotonic durable confirmation:** every ownership snapshot is derived
  inside one serialized state machine. Exact-generation confirmation mutates
  there, rolls memory back on persistence failure, and cannot be overwritten by
  a queued same-generation false snapshot after retained acknowledgement. The
  stale-write tracer moved **0 / 1 → 1 / 0**.
- **M3 first-generation rollback:** if the activation receipt cannot be made
  durable after first promotion, the exact unreceipted generation moves back to
  its staged slot and ordinary hosting reconciles to the pre-activation world.
  The live-but-unretryable reproduction moved **0 / 1 → 1 / 0**; an immediate
  activation retry converges without restart.
- **M4 remote invocation replay:** every replay-capable invocation carries one
  stable daemon-namespaced downstream identity. Post-request tunnel loss stays
  infrastructure-ambiguous instead of becoming a stored definitive error.
  Stable execution identity, downstream forwarding, and ambiguity each moved
  **0 / 1 → 1 / 0**; real two-daemon lost-response cases for spawn, session
  verb, and command in ordinary and retained forms all return 500 first, replay
  200, and execute the remote mutation once.
- **M5 shutdown ownership:** `DaemonServer.stop()` closes RPC admission,
  force-closes long-lived streams, and joins its admitted handler set.
  `RemoteHostingController.stop()` is memoized, closes admission synchronously,
  and drains the serialized sync/activate tail. Server and remote-hosting stop
  begin together; only after remote-hosting drains do hosting and sessions
  stop, and the writer remains last. Controller and lifecycle tracers each
  moved **0 / 1 → 1 / 0**; startup rollback uses the same dependency order.
- **M6 generation CAS:** activation captures context, canonical machine,
  source identity, fingerprint, and transfer digest. An obsolete retained F1
  receipt may be acknowledged as its own completed remote operation, but it
  cannot confirm F2, clear F2 pending state, or publish through the current
  generation. The held F1 versus completed F2 reproduction moved **0 / 1 → 1 /
  0** and restart still converges F2.

The exact approved nine-file repair matrix passes **261 / 0** with **1,504**
expectations. A retained full-run log at
`/private/tmp/tend-arc-f-seventh-repair-full.log` contains exactly **1,097 pass
/ 0 fail** records across **70** test files; Bun 1.3.5 emitted no aggregate
footer in plain, quiet, dots, JUnit, redirected, or PTY modes, so the record was
counted directly rather than inventing an expectation total. Core, UI, and
example TypeScript checks pass. The explicit UI suite passes **227 / 0** with
**856** expectations; the production Vite build transforms 1,803 modules and
reports only the established >500-KiB advisory. Rust passes **63 / 0** and
`cargo check --locked` passes. Post-build launcher/artifact custody passes **7
/ 0** with 15 expectations, and `git diff --check` is clean.

`cargo fmt --check` remains broad baseline debt rather than a regression. The
base has **41** reported hunks (attachment 21, daemon 11, lib 5, settings 2,
uds 2); current has **40** (attachment 21, daemon 11, lib 4, settings 2, uds 2).
This seventh repair changes no Rust source and adds no formatting debt.

Two complete sidecar builds are byte-identical. The native daemon is
**60,083,568 bytes**, SHA-256
`6fba3ba42113a91d15366a0dfa51b46d0d0273e7584fac8f6fb4c5bdb460db52`;
the unchanged baseline Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **207,404 bytes**, SHA-256
`ab75d82339b7d23f82dfa6321149b76fa6495d0a16efe80379b5c61c9a721a2e`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with interpreter `/lib64/ld-linux-x86-64.so.2` and maximum referenced symbol
`GLIBC_2.25`. Exactly those three ignored regular artifacts exist; none is a
symlink or tracked, and no obsolete monolith exists.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7 agrees across
Rust, Tauri, and wire vocabulary; no `ui/` or `examples/` source changed. The
approved SSH sentences and unsupported-target draft remain byte-exact. The
duplicate-context/session proposals remain deliberately absent and pending
Brian's decision; existing collision copy is unchanged. No remote or
user-configuration access, dependency installation, stage, commit, push,
install, cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

This repair tranche is complete. Remaining obligations are a brand-new
full-diff simplifier over the seventh-repair surface, then a brand-new
independent review returning exactly **0 MUST / 0 SHOULD**. Brian's three copy
decisions and any separately approved real-machine smoke remain later explicit
gates.

## Arc F seventh-repair fresh simplification closure (2026-08-05, uncommitted)

Fresh Sol/xhigh simplifier goal `019fd4c5-792c-7aa1-b09d-6d0b3325d06f`
reviewed the complete 51-path Arc F surface after all seventh-review repairs: 23
modified tracked paths and 28 Arc-F-scoped untracked paths. Unrelated
`HANDOFF.md` was excluded by path and was not read or changed.

The reuse, quality, and efficiency passes accepted one non-semantic production
simplification: `startDaemonSidecar` no longer returns dead
`localProcedures`, `localCommandResolver`, or `routedProcedures` fields after
using those owners to construct the server and routing graph. The returned
lifecycle still owns exactly the components needed for shutdown. Descriptor
reads, promise-tail admission, shell recovery validation, and rollback state
machines were deliberately left explicit because their trust and custody laws
differ; merging them would obscure rather than reduce the security surface.

The simplification introduced no public behavior and required no semantic
RED→GREEN test. Its focused daemon-sidecar suite passes **12 / 0** with **69**
expectations. During the complete gate, the adversarial provisioning fixture
failed **1** test under 70-file runner contention after its real shell holder
created the candidate owner but before it published the hard-link lock. The
fixed 150-iteration startup budget was test-harness scheduling debt, not a
production lock failure. The fixture now uses a bounded 10-second readiness
deadline and stops immediately if the child exits; production code and the
no-lease/no-clock-theft invariant are unchanged. The focused adversarial suite
then passes **27 / 0** with **163** expectations. The same-load repository gate
moved from **1,096 / 1** with 4,610 expectations to **1,097 / 0** with **4,613**
expectations across 70 files.

The final approved 21-file Arc F matrix passes **545 / 0** with **2,495**
expectations. Its retained JUnit record is **123,861 bytes**, SHA-256
`67e6f5b4a749e19b4f2b04e731b3b7cca696454f9dfb3532102c95524eaa31ea`.
The complete Bun JUnit record is **263,061 bytes**, SHA-256
`0f45df16006e7811f49f2e9034e84aba16af797967edc35ae1e3821276ff972d`,
and contains 1,097 cases with zero failures or errors. Core, UI, and example
TypeScript checks pass. The explicit UI suite passes **227 / 0** with **856**
expectations; the production Vite build transforms 1,803 modules and reports
only the established >500-KiB advisory. Rust passes **63 / 0**, and
`cargo check --locked` passes.

`cargo fmt --check` remains documented baseline debt in the same five files.
Base has 41 reported hunks (attachment 21, daemon 11, lib 5, settings 2, uds 2)
and current has 40 (attachment 21, daemon 11, lib 4, settings 2, uds 2), so this
closure adds no Rust formatting debt.

Two complete sidecar builds are byte-identical. The native daemon is
**60,083,568 bytes**, SHA-256
`7e88f721ee243c3bef8ed9f0d8e884a96f1605e668cac03fdca2704bdcc41ab4`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **207,344 bytes**, SHA-256
`832a26dbfe214d6d377a5555b70acb58179be036d1b600d3cbb48e43f1cbdbd2`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with interpreter `/lib64/ld-linux-x86-64.so.2` and maximum referenced symbol
`GLIBC_2.25`. Exactly those three ignored regular artifacts exist; none is a
symlink or tracked, and the obsolete monolith is absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. `git diff --check` is clean.
Version 0.1.7 agrees across Rust, Tauri, and wire vocabulary, with no `ui/` or
`examples/` source change. The approved SSH sentences and unsupported-target
draft remain byte-exact; existing ambiguous-context/session copy is unchanged,
and the proposed duplicate-context/session sentences remain deliberately
absent pending Brian's decision.

The seventh-repair fresh simplifier obligation is complete. A brand-new
independent full-diff review must still return exactly **0 MUST / 0 SHOULD**.
Brian's three copy decisions and any separately approved real-machine smoke
remain explicit later gates. No remote or user-configuration access, dependency
installation, stage, commit, push, install, cutover, smoke, or unrelated-file
read/write occurred.

## Arc F eighth-final review repair closure (2026-08-05, uncommitted)

Signed eighth-final review SHA-256
`72f23d2ee9639ad17aeef557f2e35155a766f0f5474d18fdf7e8b7f1aba1c9d2`
reported **5 MUST / 0 SHOULD** findings. Lead goal
`019fd4f6-214a-7152-9c78-4e399baf4c52` assigned two disjoint Sol/xhigh
builders and integrated their work without commits: provisioner goal
`019fd4f6-7b56-7b40-a164-ba4e250ed545` used 164,623 tokens over 812 seconds;
remote-hosting goal `019fd4f6-a01d-7071-bc33-b9990f6b5e76` used 105,506
tokens over 576 seconds.

All five findings were repaired through explicit RED→GREEN cycles:

- **M1 local artifacts before target mutation.** A damaged target paired with
  an unreadable carried artifact first observed target mutations
  `[tend-recover, tend-retire-recovery, tend-discard-invalid-active,
  tend-recover]` before failing (**0 / 1**). Local runtime and bundle proof is
  now memoized once per provision. Every prepare or mutation-capable recovery,
  orphan retirement, discard, and replacement requires that proof before its
  first target mutation, while a healthy exact daemon remains artifact-read
  free. The reproduction is **1 / 0** with 10 expectations; the provisioner
  pair passes **43 / 0** with 242 expectations.
- **M2 replacement receipt rollback.** A replacement whose post-receipt
  directory sync failed incorrectly left Version two active instead of Version
  one (**0 / 1**), and restart recovery left staged `activatedRevision: 42`
  (**0 / 1**). Rollback now restores, syncs, and reloads the last-good active
  generation while returning the replacement to receipt-free staging; recovery
  strips the same stranded receipt. First-generation post-rename failure remains
  idempotently acknowledged because it has no prior active to restore. Each
  reproduction is **1 / 0** and the remote-hosting suite passes **30 / 0** with
  97 expectations.
- **M3 retirement persistence ordering.** Injecting failure into the ownership
  removal write previously emptied the live claim set after a successful remote
  tombstone (**0 / 1**). The exact declaration generation now retains its
  tombstone receipt; its declaration, context snapshot, and ownership claim
  stay authoritative until ledger removal commits. Retry is persistence-only,
  and a different-directory competitor remains refused. The reproduction is
  **1 / 0** with 11 expectations and issues no second remote retirement.
- **M4 confirmed-owner liveness.** Removing the remote hosted root while the
  local ledger remained confirmed previously produced no remote proof or
  resync (**0 / 1**). An initial full-sync repair was rejected during quality
  review because it would transfer up to 64 MiB every 500 ms; its healthy-path
  test observed `[host.sync]` instead of the required minimal
  `[host.activate]` (**0 / 1**). The final design sends one exact idempotent
  activation proof. Only the exact unsynced-fingerprint refusal falls through
  to sync plus activation. Healthy unchanged ownership observes
  `[host.activate]`; a lost remote root observes
  `[host.activate, host.sync, host.activate]`. The reproduction is **1 / 0**
  with 6 expectations; remote contexts pass **39 / 0** with 164 expectations.
- **M5 local-to-SSH handoff ordering.** At the first remote delegate call, the
  local document, activation, and adapter all remained live (**0 / 1** with 4
  expectations). Publication now durably removes the local context record,
  commits adapter removal, and retires the captured activation before remote
  sync can publish. Once committed, an ambiguous remote failure leaves local
  ownership retired and the next tick retries remotely, avoiding split brain.
  The reproduction is **1 / 0** with 8 expectations.

The first repaired 21-file integration run found one stale concrete SSH test
fixture: the new read-only `tend-root-inspect` probe was not recognized, so the
matrix reported **551 / 1** with 2,545 expectations. Extending that fixture to
model `tend-root-inspect` and `tend-recovery-mutation-check` moved its focused
case to **1 / 0** with 3 expectations; no production workaround was added.

The final exact 21-file Arc F matrix passes **552 / 0** with **2,549**
expectations. Its retained JUnit record
`/private/tmp/tend-arc-f-eighth-repair-focused.xml` is **125,456 bytes**,
SHA-256 `79bebf08dd8badd580b55ceec5a07afccdaa5940cc6542108421e05cccc6dd17`.
The complete 70-file Bun gate passes **1,104 / 0** with **4,667** expectations.
Its retained JUnit record `/private/tmp/tend-arc-f-eighth-repair-full.xml` is
**264,608 bytes**, SHA-256
`309678cc6eb4b64e5746b88ad35e02f46175df2596d67da3ce332ca20cc3eccd`.

Core, UI, and example TypeScript checks pass. The explicit UI suite passes
**227 / 0** with **856** expectations. The production Vite build transforms
1,803 modules and reports only its established >500-KiB advisory. Post-build
launcher/artifact custody passes **7 / 0** with 15 expectations. Rust passes
**63 / 0** and `cargo check --locked` passes. `cargo fmt --check` remains
documented baseline debt: the base has 41 reported hunks and current has 40,
so this repair adds no Rust formatting debt.

Two complete sidecar builds are byte-identical. The native daemon
`src-tauri/binaries/tend-daemon-aarch64-apple-darwin` is **60,083,568 bytes**,
SHA-256 `88006b51f622072aa0b74024d8de8122007ded805d48e5098b7509bd0452f712`;
the baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **210,991 bytes**, SHA-256
`bf5a7972ee33af8546c4d60c7f9fa7a0e2568a0f9f9bcaaacc8ce21af6909730`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; none is tracked.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. `git diff --check` is clean.
Version 0.1.7 agrees across Rust, Tauri, and wire vocabulary, and no `ui/` or
`examples/` source changed. The approved host-resolution and unreachable copy
plus the unsupported-target draft remain byte-exact. The proposed duplicate
context/session copy remains deliberately absent; existing collision copy is
unchanged.

This repair tranche is complete. A brand-new full-diff simplifier, Brian's copy
approval, and a brand-new independent review returning exactly **0 MUST / 0
SHOULD** remain required before any separately approved real-machine smoke. No
remote or user-configuration access, dependency installation, stage, commit,
push, install, cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

## Arc F eighth-repair fresh simplification closure (2026-08-06, uncommitted)

Fresh Sol/xhigh simplifier goal `019fd515-d01a-7a32-a7db-a89e089f9db6`
reviewed the complete 51-path Arc F surface after the eighth-final review
repairs and completed in **404,863 tokens / 1,100 seconds**. The surface remains
23 modified tracked paths plus 28 Arc-F-scoped untracked paths. Unrelated
`HANDOFF.md` was excluded by exact path and was neither read nor changed.

The reuse, quality, and efficiency passes accepted two mechanical production
simplifications. `createSnapshotMerger().machine()` binds the already-narrowed
machine state once, removing 23 non-null assertions without changing the
generation or publication boundary. Daemon RPC admission now defines its
tracked deferred continuation with `const`, removing an unnecessary definite-
assignment escape; the `finally` callback still removes that exact promise
only after the response settles. Descriptor validators, rollback steps,
serialized lifecycle drains, protocol decoders, and shell quoting remain
explicit because their error ordering, trust, durability, and custody laws are
not interchangeable.

One semantic custody defect surfaced during the pass. A ready SSH master used a
fulfillment-only `spawned.exited` observer. If exit observation rejected, the
derived continuation became unhandled while `ready` stayed true, so callers
could reuse a master whose custody Tend could no longer prove. The new test
first failed at **43 / 1** with one unhandled `exit observation failed` error
and showed `ensureMaster()` resolving. The repaired connection records the
custody failure, clears ready/forward readiness, publishes the existing
unreachable state, refuses later control work, and retains the child for
shutdown retirement. Crucially, it neither clears the child nor schedules a
replacement because observer failure is not evidence that the process exited.
`stop()` still sends TERM then KILL and surfaces the retained custody failure.
The machine suite is now **44 / 0** with 117 expectations; the focused
machine/server/merger matrix is **95 / 0** with **836** expectations; all three
TypeScript projects pass.

The final exact 21-file Arc F JUnit matrix passes **553 / 0** with **2,554**
expectations. Its retained record
`/private/tmp/tend-arc-f-eighth-simplify-focused.xml` is **125,670 bytes**,
SHA-256 `6712440ce7b37f966794a2b669065301c2af59c9fb7bfe615c4f45bab020fd51`.
The complete 70-file Bun JUnit gate passes **1,105 / 0** with **4,671**
expectations. Its retained record
`/private/tmp/tend-arc-f-eighth-simplify-full.xml` is **264,870 bytes**,
SHA-256 `91d2a76167f6f1f279e0abd0d1de962572a1e79d5051aa653f5f7ccd397a351a`.
Neither XML contains a failure or error element.

Core, UI, and example TypeScript checks pass. The explicit UI suite passes
**227 / 0** with **856** expectations. The production Vite build transforms
1,803 modules and reports only its established >500-KiB advisory. Rust passes
**63 / 0**, and `cargo check --locked` passes. Post-build launcher/artifact
custody passes **7 / 0** with 15 expectations. `git diff --check` is clean.
The initial sandboxed daemon tests, Vite build, sidecar build, and Cargo test
could not bind or write their declared temporary/target paths due to `EPERM`;
the identical approved elevated reruns passed. `cargo fmt --check` remains
documented baseline debt and adds none: base reports 41 hunks, current 40.

Two complete sidecar builds are byte-identical by `cmp` for every artifact.
The native daemon is **60,083,568 bytes**, SHA-256
`1a04369bc8f4aa03698631228bab8e5bdd0cb0872fe041c3adcc4303c5d64ca6`;
the unchanged baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **211,090 bytes**, SHA-256
`db31b5a079db098ce1bce6d67a709803ab0fec0e391914fc46bbc5f936af507e`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with interpreter `/lib64/ld-linux-x86-64.so.2`, embedded Bun 1.3.5 baseline
provenance, and maximum referenced symbol `GLIBC_2.25`. Exactly those three
ignored regular artifacts exist; none is a symlink or tracked, and the obsolete
monolith is absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7 agrees across
Rust, Tauri, and wire vocabulary; no `ui/` or `examples/` source changed. The
approved host-resolution and unreachable sentences plus the unsupported-target
draft remain byte-exact. Existing ambiguous context/session copy is unchanged;
the proposed duplicate-context/session sentences remain absent pending Brian's
decision.

The eighth-repair fresh simplifier obligation is complete. A brand-new
independent full-diff review must still return exactly **0 MUST / 0 SHOULD**.
Brian's product-copy decision and any separately approved real-machine smoke
remain explicit later gates. No remote or user-configuration access,
dependency installation, stage, commit, push, install, cutover, smoke, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F stored-AbortError shutdown final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd80a-a8d2-71b0-8530-39658e562339` reconstructed the stored-error repair
before execution, then stopped at the mandatory Phase 1 boundary. The lead
explicitly confirmed the narrow temporal classification: if a body
independently produces the same `AbortError` object while the caller aborts in
the tiny interval, that stream is already errored and released, while without
the aborted caller signal the same stored error remains a failure. The lead
also confirmed Bun 1.3.5 as the relevant runtime and the intentional
fail-closed boundary for a cross-realm or non-Bun `DOMException` that is not an
`Error`.

Phase 2 verified that the client awaits cancellation of every accepted body
and normalizes only the complete proof: caller signal aborted, primary failure
exists, primary and cancellation errors are the identical object, that object
is an `Error`, and its name is `AbortError`. The shared error travels through
the existing intentional-abort branch. Distinct cancellation objects,
including another `AbortError`, remain `DaemonStreamCleanupError`; the same
object with any other name also remains a cleanup failure. Primary selection,
`onClosed`, retry behavior, coordinator stop ordering, public interfaces,
product copy, UI, and version are unchanged.

Fresh adjacent proof passes **53 / 0** with **229** expectations. The explicit
eleven-file Arc F union passes **384 / 0** with **1,634** expectations. Core,
UI, and example TypeScript pass. `git diff --check`, task-owned untracked
whitespace, empty-index custody, product-copy centralization, and the three-way
0.1.7 version agreement pass. Artifact-name custody finds exactly the three
ignored split sidecar outputs and no stale monolithic Linux artifact; no
generated artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation,
generated-artifact content read/write, stage, commit, push, install, cutover,
production/test/interface/copy/UI/version edit, or unrelated `HANDOFF.md`
read/write occurred during review.

## Arc F ninth-final review repair closure (2026-08-06, uncommitted)

The signed ninth independent review
`/private/tmp/tend-arc-f-ninth-final-review.md`, SHA-256
`56bca2ac1c135fe3cfe69da3b436a6d8ddb0110b97748554bcd7c462ad9597c1`,
reported **2 MUST / 0 SHOULD** findings. Lead goal
`019fd540-1fb9-7331-92dc-fdb6d7fcced2` integrated exactly two disjoint
Sol/xhigh builders. SSH-custody goal
`019fd540-667e-7440-b465-e672d1eb34de` used 110,573 tokens over 252 seconds;
session-handoff goal `019fd540-9374-7be1-8db2-19288a92c090` used 146,183
tokens over 678 seconds.

Both findings were repaired through vertical RED→GREEN evidence:

- **R1 rejected remote-channel exit observation.** The first focused test was
  **0 / 1** because later connection admission still succeeded after the
  child's `exited` observer rejected. The repaired connection retains the
  unproven child in `remoteProcesses`, records a custody poison for later
  admission, and neither mutates the healthy master nor schedules a
  replacement. Shared shutdown owns the child through TERM and KILL and
  rejects with the original observation failure. The tracer is **1 / 0** with
  7 expectations; the SSH suite is **45 / 0** with 124 expectations.
- **R2 session-bearing local-to-SSH handoff.** The first merger tracer was
  **0 / 1** because the durable local session-history record displaced the
  remote frame and made context ownership duplicate. A session-bearing local
  `context-unavailable` record is now non-owning only while an SSH declaration
  owns that id. The remote context, content, and commands project once;
  retained local sessions merge once by id and their verbs remain local. An
  active-local regression proves real duplicate claimants remain ambiguous and
  route nowhere. Those merger regressions are **2 / 0** with 7 expectations.

The existing walking-skeleton handoff regression carries one retained session
across StateWriter, SessionHost, ContextHost, `projectSnapshot`, the real
SnapshotMerger, and the real RemoteProcedureRouter. Its **1 / 0** run has 19
assertions: activation and adapter retirement precede the remote delegate; the
first unavailable attempt and retry each expose one local history record and
no duplicate frame; successful retry publishes one remote context with one
retained session; context spawn and command route remotely, while kill of the
pre-handoff session routes locally. The three-file hosting/merger/routing gate
passes **111 / 0** with 588 expectations. No product-visible provenance tag,
wire field, or new copy landed.

The final exact 21-file Arc F JUnit matrix passes **556 / 0** with **2,578**
expectations. `/private/tmp/tend-arc-f-ninth-repair-focused.xml` is **126,262
bytes**, SHA-256
`cfede8a984ea3844d193632901028c774bb74cea543ab089147a4bdec8c37ca5`.
The complete 70-file Bun JUnit gate passes **1,108 / 0** with **4,696**
expectations. `/private/tmp/tend-arc-f-ninth-repair-full.xml` is **265,456
bytes**, SHA-256
`773f7450dd0d29a65d3152c86b531c940575ec388f09941d5220878ffcac7bb4`.
Neither record contains a failure or error element. Initial restricted runs
failed only where Unix-socket fixtures were denied with `EPERM`; the identical
approved local reruns passed.

Core, UI, and example TypeScript checks pass. Explicit UI passes **227 / 0**
with **856** expectations. Vite transforms 1,803 modules and emits only its
established >500-KiB advisory. Post-build artifact custody passes **7 / 0**
with 15 expectations. Rust passes **63 / 0** and locked Cargo check passes.
The restricted Rust run's five socket fixtures failed only with `EPERM`; its
identical approved rerun passed. `cargo fmt --check` remains baseline debt and
adds none: base has 41 reported hunks and current has 40.

Two sidecar builds are byte-identical. The native daemon is **60,083,568
bytes**, SHA-256
`f2737a3206df051d921c6024056f5408c82c06021a3134babc298b99bed5e5c4`;
the unchanged runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the daemon bundle is **211,289 bytes**, SHA-256
`ca4282e90ce2d499de4fa70951affb40d9d2410a45b308d90b4c7a663762576b`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist, none is a symlink or
tracked, and the obsolete monolith is absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. `git diff --check` is clean.
Version 0.1.7 agrees across Rust, Tauri, and wire vocabulary; no `ui/` or
`examples/` source changed. Approved host-resolution and unreachable copy plus
the unsupported-target draft remain byte-exact. Proposed duplicate context and
session copy remains absent; existing collision copy is unchanged.

This ninth-review repair tranche is complete. A brand-new full-diff
simplification pass and then a brand-new independent review returning exactly
**0 MUST / 0 SHOULD** remain required. Brian's three copy decisions and any
separately approved real-machine smoke remain later gates. No remote or
user-configuration access, dependency installation, stage, commit, push,
install, cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

## Arc F ninth-repair fresh simplification closure (2026-08-06, uncommitted)

Sol/xhigh goal `019fd556-01a3-78b3-b347-db4ba44369e8` re-read the exact
51-path Arc F surface after the ninth-review repairs through separate reuse,
quality, and efficiency lenses. No semantic defect was found. One mechanical
reuse improvement remains: `machine-provisioner.ts` now centralizes raw
transaction-lock inspection and stale-lock recovery, removing duplicated
remote argv, decoding, and recovery code without moving those operations onto
the lock-scoped runner or changing fail-closed custody. Focused provisioner and
SSH proof passes **88 / 0** with 366 expectations.

The exact 21-file Arc F JUnit gate passes **556 / 0** with **2,578**
expectations. `/private/tmp/tend-arc-f-ninth-simplify-focused.xml` is **126,271
bytes**, SHA-256
`0b7720835fe34497b9d79835f1993bc133912d308d028e45e60c2344d76626d5`.
The complete 70-file Bun JUnit gate passes **1,108 / 0** with **4,697**
expectations. `/private/tmp/tend-arc-f-ninth-simplify-full.xml` is **265,428
bytes**, SHA-256
`2379f155c601792be397549ddaebd46232129e4fbce41e57aa654092962a983d`.
Neither record contains a failure or error element.

Core, UI, and example TypeScript checks pass. Explicit UI passes **227 / 0**
with 856 expectations. Vite transforms 1,803 modules and emits only its known
>500-KiB advisory. Post-build artifact custody passes **7 / 0** with 15
expectations. Rust passes **63 / 0** after the restricted run's five private
Unix-socket fixtures were rerun outside the sandbox; locked Cargo check passes.
`cargo fmt --check` remains inherited debt and improves from 41 reported base
hunks to 40 current hunks. `git diff --check` is clean.

Two fresh sidecar builds are byte-identical. The native daemon is **60,083,568
bytes**, SHA-256
`e8776d563960c58e9ae6a345f6cb789be6f2073937c8c2dbdfc5d638e6475a1e`;
the Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **211,243 bytes**, SHA-256
`20bd3673aad8f1247c6ec608c5b0bcd45eeba7874fa94fc674fc77f2944fa3e9`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 runtime, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; none is tracked, and the
obsolete monolithic Linux sidecar is absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7 agrees across
Rust, Tauri, and wire vocabulary; no `ui/` or `examples/` source changed.
Approved host-resolution and unreachable copy plus the unsupported-target
draft remain byte-exact. Proposed duplicate context/session copy remains
absent and established collision copy is unchanged. A brand-new independent
review returning **0 MUST / 0 SHOULD**, Brian's remaining copy decisions, and
any separately approved real-machine smoke remain later gates. No remote or
user-configuration access, dependency installation, stage, commit, push,
install, cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

## Arc F tenth-final review repair closure (2026-08-06, uncommitted)

The signed tenth review `/private/tmp/tend-arc-f-tenth-final-review.md`,
SHA-256
`a4cf0f8a58e7c9ab7b55642836847f9faf00bfe6c6b639c91b63642e2a2944f0`,
reported **2 required / 0 recommended**. Sol/xhigh goal
`019fd56e-1147-76e2-81ca-e3713cde57aa` repaired both findings through vertical
TDD. The initial-claim RED was **0 / 1** with 3 expectations reached: a rejected
`ownershipLedger.replace` left `workers` in `ownershipClaims`. The replacement
mutation-check RED was **0 / 1** with 3 expectations reached: rejected
persistence changed the live source from `workers-home` to `workers-renamed`.
Restored repair code passes both regressions **2 / 0** with 38 expectations;
the complete `remote-contexts` suite passes **41 / 0** with 202 expectations.

Declaration replacement is now one durable-first observer transaction inside
the existing `ownershipWrite` serializer. It revalidates source uniqueness and
derives confirmation from the exact current generation under that owner, builds
the stable replacement ledger image without touching live state, awaits the
durable replace, then synchronously publishes the declaration and merger
registration before yielding. Rejection exposes either no initial claim or the
exact prior durable declaration, source, terminal, machine, route, and snapshot
projection. Retry converges to the candidate generation. Existing obsolete
activation, confirmation-before-acknowledgement, queued ownership, retirement,
and shutdown proofs remain green, so the transaction does not weaken the
tombstone or confirmation queues. No architecture-plan change was necessary;
this enforces the durable ownership law already recorded by Arc F.

Focused coordinator/merger/routing/local-to-SSH handoff proof passes **152 /
0** with **791** expectations. The exact 21-file Arc F JUnit gate passes **558
/ 0** with **2,619** expectations. Retained report
`/private/tmp/tend-arc-f-tenth-repair-focused.xml` is **126,699 bytes** with
SHA-256
`5f8dae14f29ff2097516d3f911445d987f5732ef76f1cdccc53c5c76b077fa61`.
The complete 70-file Bun JUnit gate passes **1,110 / 0** with **4,734**
expectations. `/private/tmp/tend-arc-f-tenth-repair-full.xml` is **265,884
bytes** with SHA-256
`486397fde865f06bb13672afb10403eb51096c999a1cccc9620ef090b1c686ac`.
Neither report contains a failure or error element. Initial restricted routing
and Vite runs failed only at sandbox-denied private socket/temp writes; their
identical approved reruns passed.

Core, UI, and example TypeScript checks pass. Explicit UI passes **227 / 0**
with **856** expectations. Vite transforms 1,803 modules and emits only the
established >500-KiB advisory. Post-build launcher/artifact custody passes **7
/ 0** with 15 expectations. Rust passes **63 / 0** and `cargo check --locked`
passes. `cargo fmt --check` remains inherited debt in the same five files and
improves from 41 base hunks to 40 current hunks.

Two fresh sidecar builds are byte-identical. The native daemon is **60,083,568
bytes**, SHA-256
`b9956d4d7563bc26831630bb7d1764940ed6fd1e71a24c9acf668d41a5658a2e`;
the Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **211,508 bytes**, SHA-256
`51b0a965d7a71081fb04f52d18874829448f62d83e67bbe35d8fb6317a2ce05d`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with interpreter `/lib64/ld-linux-x86-64.so.2`, Bun 1.3.5 baseline provenance,
and maximum referenced `GLIBC_2.25`. Exactly those three ignored regular
artifacts exist, none is a symlink or tracked, and the obsolete monolith is
absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. `git diff --check` is clean.
Version 0.1.7 agrees across Rust, Tauri, and wire vocabulary; no `ui/` or
`examples/` source changed. Approved host-resolution and unreachable copy plus
the unsupported-target draft remain byte-exact. Proposed duplicate
context/session copy remains absent and established collision copy is
unchanged.

This tenth-review repair tranche is complete. A brand-new full-diff
simplification pass and then a brand-new independent review returning exactly
**0 MUST / 0 SHOULD** remain required. Brian's three copy decisions and any
separately approved real-machine smoke remain later gates. No remote or
user-configuration access, dependency installation, stage, commit, push,
install, cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

## Arc F tenth-repair fresh simplification closure (2026-08-06, uncommitted)

Sol/xhigh goal `019fd580-14ad-75f1-b0d1-ae73cd54459c` re-read all 51 Arc F
paths through separate reuse, quality, and efficiency lenses. It retained the
existing distinct persistence, confirmation, tombstone, transport, routing,
and stream-cleanup owners because merging them would erase lifecycle laws. The
only mechanical reuse change centralizes repeated directory-sync fault
injection in the ownership tests. No architecture-plan, UI, copy, or version
change was necessary.

The quality pass reproduced one durability defect test-first at **5 / 1**. A
ledger replacement renamed its candidate into the stable pathname before the
parent-directory sync; a rejected sync therefore left the candidate visible to
a restart even though the coordinator correctly retained the prior live
declaration. `openRemoteOwnershipLedger` now retains its last fully durable
generation and rolls the stable pathname back before rejecting. A rejected
first generation removes the uncommitted ledger, and a failed rollback answers
an `AggregateError` with the primary sync failure first. The expanded
ownership/context proof passes **49 / 0** with **228** expectations, covering
replacement restart state, first-write cleanup, no temporary residue, and
double failure.

The exact 21-file Arc F JUnit gate passes **561 / 0** with **2,631**
expectations. `/private/tmp/tend-arc-f-tenth-simplify-focused.xml` is **127,240
bytes**, SHA-256
`55c06bc549d344e71438b11c0d678f2361481f16ff6d069062fd20375902746a`.
The complete 70-file Bun JUnit gate passes **1,113 / 0** with **4,748**
expectations. `/private/tmp/tend-arc-f-tenth-simplify-full.xml` is **266,416
bytes**, SHA-256
`563a03476e20c3a17dd7cce3b7bdddea83da254896a0689f7e4da8c46716359f`.
Neither report contains a failure or error element. Core, UI, and example
TypeScript checks pass. Explicit UI passes **227 / 0** with **856**
expectations. Vite transforms 1,803 modules and emits only the established
>500-KiB advisory. Post-build launcher/artifact custody passes **7 / 0** with
15 expectations. Rust passes **63 / 0** and `cargo check --locked` passes.
`cargo fmt --check` remains inherited debt at 40 current versus 41 base hunks
in the same five files. Restricted test and Vite attempts failed only on
sandbox-denied Unix-socket/temp writes; identical approved reruns passed.

Two complete sidecar builds are byte-identical. The native daemon is
**60,083,568 bytes**, SHA-256
`f638e1b2d90407874de4189d9d1754f95d83be504144c3d27d78e8addbee938b`;
the unchanged baseline Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **212,024 bytes**, SHA-256
`26dabc174509e3638e29f13d113c9720e45570956f7f641b84a1ad4e5b864945`.
Gzip integrity passes and expands to the unchanged **103,699,331-byte** Linux
x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with interpreter `/lib64/ld-linux-x86-64.so.2` and maximum `GLIBC_2.25`.
Exactly those three ignored regular artifacts exist; none is a symlink or
tracked, and the obsolete monolith is absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`: 23 modified tracked paths, 28
Arc-F-scoped untracked paths, and an empty index. `git diff --check` is clean.
Version 0.1.7 agrees across Rust, Tauri, and wire vocabulary; no `ui/` or
`examples/` source changed. Approved host-resolution and unreachable copy plus
the unsupported-target draft remain byte-exact. Proposed duplicate
context/session copy remains absent and established collision copy is
unchanged.

This tenth-repair simplification tranche is complete. A brand-new independent
review returning exactly **0 MUST / 0 SHOULD**, Brian's remaining copy
decisions, and any separately approved real-machine smoke remain later gates.
No remote or user-configuration access, dependency installation, stage,
commit, push, install, cutover, smoke, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F eleventh independent final review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd58f-76f0-7f41-97f6-d151c8ffb9a1`
independently reconstructed the Arc F intent, reviewed the complete 51-path
worktree, and signed **GO with exactly 0 MUST / 0 SHOULD**. The signed report is
`/private/tmp/tend-arc-f-eleventh-final-review.md`, SHA-256
`4e57e7a2d1fe12b8244654a7bcf3f82d034e6c87c308aada48539b5d3b197c9c`.
Its deterministic 51-path reviewed-worktree manifest has SHA-256
`0ab366fe6c7df279ce1405d95d4c36d23d7b0f619eeca266eeb44201c36238e5`
against base/HEAD `7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e` and an empty index.

Fresh review evidence is green: full Bun **1,113 / 0** with 4,748
expectations across 70 files; core, UI, and example TypeScript; the
1,803-module Vite build; Rust **63 / 0** plus `cargo check`; diff hygiene;
version 0.1.7; copy and scope custody; and the exact split-artifact/runtime
contract. `cargo fmt --check` remains inherited debt at 40 current versus 41
base hunks. The reviewer reproduced the exact native/runtime/bundle hashes and
found no required or recommended code, test, documentation, architecture, or
quality change.

This GO approves the reviewed local Arc F software only. Brian's three product
copy decisions and a separately approved real-machine write smoke remain
external gates. No remote or user-configuration access, stage, commit, push,
install, cutover, or smoke was authorized or performed. This administrative
ledger/status append follows the signed manifest and must be included in the
next focused copy/documentation review before Arc F is committed.

## Arc F approved product-copy closure (2026-08-06, uncommitted)

Brian approved the three pending product sentences byte-exactly:

- `The machine "<canonical user@hostname>" does not support Tend's Linux/x64 runtime.`
- `The context "<id>" has duplicate declarations.`
- `More than one machine claims the session "<id>".`

The unsupported-target behavior was already exact and passed its existing
public provisioner proof **1 / 0** with 3 expectations, so its behavior was not
changed. Duplicate-context routing, duplicate-session routing, the standing
`duplicate-id` frame, explicit queued reload refusal, and the merger's fallback
frame were each driven through an observable RED→GREEN slice. Production now
centralizes those three sentences together with the already approved
`The SSH host could not be resolved.` and
`The machine "<canonical user@hostname>" is unreachable.` in one byte-exact
copy seam; tests continue to assert rendered public behavior rather than the
helper.

The focused unsandboxed SSH/provisioning/routing/context/session matrix passes
**331 / 0** with **1,425** expectations across 9 files. The hosting and merger
subset independently passes **80 / 0** with 469 expectations, routing passes
**31 / 0** with 123 expectations, and core TypeScript passes. Restricted
routing first encountered only the known sandbox `EPERM` on temporary Unix
sockets; the identical approved unsandboxed run is green. Copy documentation
is aligned in the plan and Ticket 17. Version 0.1.7 and the UI face remain
untouched. Only a separately authorized real-machine smoke remains before Arc
F final gates and commit. No remote machine/configuration access, dependency
installation, stage, commit, push, install, cutover, or smoke occurred;
unrelated `HANDOFF.md` was not read or touched.

## Arc F approved product-copy simplification (2026-08-06, uncommitted)

Goal `019fd701-690b-75c2-bdde-ce34e9915a9e` completed a fresh simplification
pass over the approved product-copy implementation, its production emitters and
comparisons, observable behavior tests, and aligned documentation. The reuse
lens found one exact production owner for all five approved sentences and no
duplicated production literal or missed existing utility. The quality lens
found the interpolation helpers cohesive and the local SSH, provisioning, and
routing error factories useful domain seams; tests pin public errors and frames
without importing the copy helper. The efficiency lens found no recurring or
material work to remove. No code, interface, behavior, test, or approved wording
change was warranted; the existing implementation was intentionally retained.

The exact focused SSH/provisioning/routing/context/session matrix passes
**331 / 0** with **1,429** expectations across 9 files. Its first restricted
run passed 322 tests and failed only the 9 cases whose temporary Unix sockets
were denied with `EPERM`; the identical approved unsandboxed rerun is wholly
green. Core TypeScript and `git diff --check` pass. The index remains empty on
branch `claude/fresh-canvas` at HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`; version 0.1.7, UI/example source,
and all five exact product sentences remain unchanged. Ticket 17 remains
truthfully at product copy approved with the separately approved real-machine
smoke pending. No remote/configuration access, dependency installation, stage,
commit, push, install, cutover, smoke, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F approved product-copy final independent review closure (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd704-e47c-7370-8ad0-f3f0a937b3d9`
completed deep-review Phase 1, stopped, and received explicit confirmation of
the reconstructed intent before Phase 2. The approved duplicate-session
sentence applies to every global owner ambiguity, including distinct claims on
one canonical machine. The rebuild plan remains the timeless law and exact-copy
record; Ticket 17 and this ledger own temporal gate status.

Phase 2/3 provisionally found exactly **0 MUST / 0 SHOULD**. All five production
literals occur only in `src/product-copy.ts`; every scoped emitter and
comparison imports that seam; tests assert public thrown errors and projected
frames without importing the helper. The identical unsandboxed nine-file
focused matrix passes **331 / 0** with **1,429** expectations. Core TypeScript,
diff hygiene, empty-index custody, branch/HEAD, version 0.1.7, exact-copy
ownership, and unchanged UI/example source all pass. The restricted first run
reproduced only its known temporary Unix-socket boundary at **322 / 9**; no
product failure was hidden.

The definitive signed report is
`/private/tmp/tend-arc-f-approved-copy-final-review.md`. Its reviewer will
re-read this exact administrative append and include it in the deterministic
reviewed-worktree manifest before signing, so no post-review ledger edit is
needed. Only a separately authorized real-machine smoke remains before Arc F's
final local gates and commit. No remote or user-configuration access,
dependency installation, stage, commit, push, install, cutover, smoke, UI,
version, or unrelated `HANDOFF.md` action occurred.

## Arc F approved smoke stopped; SSH directive-case builder repair (2026-08-06, uncommitted)

The approved `dev-brian` smoke stopped at its local, pre-mutation identity
resolution step. OpenSSH 10.2 legitimately emitted
`canonicalizePermittedcnames`; Tend's fail-closed parser admitted only
lowercase directive names. No artifact upload, remote daemon start, context
sync/activation, routed operation, or smoke cleanup was attempted.

Sol/xhigh builder goal `019fd71e-81dd-7ab0-82e0-35bd82373768` repaired the
compatibility boundary through public `resolveSshIdentity` behavior. The
legitimate unrelated mixed-case directive tracer moved **0 / 1 → 1 / 0**.
The recognized `User`/`HostName` tracer separately moved **0 / 1 → 1 / 0**.
Production now admits OpenSSH's ASCII case-insensitive directive-name grammar
and normalizes each matched name before recognizing `user` or `hostname`.
Case-variant duplicates of either recognized field are still rejected, and
the existing hostile alias, malformed line, control byte, duplicate,
missing-field, output-bound, and sanitized-failure contract remains intact.

The complete SSH transport file passes **49 / 0** with **128** expectations.
The exact nine-file SSH/provisioning/routing/context/session matrix passes
**335 / 0** with **1,430** expectations in the approved local unsandboxed
environment. Its restricted run was **326 / 9**; every failure was the known
`EPERM` refusal to bind a temporary Unix socket. Core TypeScript and all five
byte-exact approved product strings pass. Diff hygiene, empty-index custody,
branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, and unchanged
UI/example source also pass.

This is a builder checkpoint, not final review or smoke success. Fresh
simplification, a fresh independent **0 MUST / 0 SHOULD** review, and the
approved smoke rerun remain required. The repair itself performed no remote
action or configuration access and did not stage, commit, push, install, cut
over, or read/write unrelated `HANDOFF.md`.

## Arc F SSH directive-case repair simplification (2026-08-06, uncommitted)

Fresh Sol/xhigh goal `019fd72a-edab-7210-9952-2023cd18c833` reviewed the
complete builder delta through separate reuse, quality, and efficiency lenses.
The repair already reuses the resolver's existing ASCII directive validation,
canonicalization, sanitized-error, and public runner seams. Lowercasing the
validated directive name once before recognizing `user` and `hostname` is the
smallest readable implementation; values remain case-sensitive except for the
established canonical hostname lowercase. No duplicated production logic,
unnecessary abstraction, recurring work, or worthwhile code/test change was
found, so the builder implementation was intentionally retained.

Fresh focused proof passes **49 / 0** with **128** expectations. The exact
nine-file SSH/provisioning/routing/context/session matrix passes **335 / 0**
with **1,432** expectations outside the socket-restricted sandbox. Its
restricted run was **326 / 9**; all failures were the established `EPERM`
refusal to bind temporary Unix sockets. Core TypeScript, all five byte-exact
approved product strings, diff hygiene, empty-index custody, branch/base,
version 0.1.7, and unchanged UI/example source pass.

This checkpoint does not claim final review or smoke success. A fresh
independent **0 MUST / 0 SHOULD** review and the approved smoke rerun remain
required. No remote action, configuration access, dependency installation,
stage, commit, push, install, cutover, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F SSH directive-case final independent review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd72f-e51e-71b2-a9dc-649954b579dc`
completed deep-review Phase 1, stopped, and received explicit confirmation
before Phase 2. The authoritative OpenSSH `ssh_config(5)` contract is that
directive keywords are case-insensitive while arguments are case-sensitive.
The exact non-Unicode `/i` validation remains ASCII-only; the validated key is
lowercased once before recognized-field handling, and case-variant duplicates
of both `user` and `hostname` reject after normalization. Values remain
unchanged except for established canonical-hostname lowercase. Direct public
tracers also preserved mixed-case user values and rejected non-ASCII
lookalike setting names. All prior hostile alias, malformed line, control,
missing/duplicate field, output-bound, sanitized-error, exact-copy, and
pre-mutation custody behavior remains intact.

Phase 2/3 found exactly **0 MUST / 0 SHOULD**. Fresh SSH proof passes **49 /
0** with **128** expectations and core TypeScript passes. The exact nine-file
matrix passes **335 / 0** outside the socket-restricted sandbox. The final
serialized (`--max-concurrency=1`) run recorded **1,433** expectations; a
prior serialized run and the sum of fresh per-file runs recorded **1,432**.
This reconciles the builder's **1,430** and simplifier's **1,432** telemetry:
`context-hosting.test.ts`'s awaited `eventually` helper deliberately retries
synchronous `expect` callbacks, and Bun counts every caught transient
assertion. Every call site awaits the helper, it cannot accept an async
callback, and it either succeeds or rethrows at its three-second deadline.
The stable behavioral result is therefore **335 / 0**, with no unawaited or
leaked assertion.

Diff hygiene, empty index, branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, all five exact
product strings, and unchanged UI/example source pass. The approved smoke
stopped in local identity resolution before artifact upload or any other
remote mutation. Its approved `dev-brian` rerun is the only remaining Arc F
gate before final local gates and commit. The definitive signed report will
cover this exact append in its deterministic worktree manifest. No remote
action, configuration access, dependency installation, stage, commit, push,
install, cutover, or unrelated `HANDOFF.md` read/write occurred.

## Arc F approved smoke blocked on gcloud reauthentication (2026-08-06, uncommitted)

The first post-review smoke rerun passed the repaired OpenSSH identity parser
and then stopped locally because the smoke harness had placed its SSH runtime
under macOS's long per-user temporary directory, making the derived
ControlPath exceed OpenSSH's Unix-socket bound. This was harness-only:
production already uses `/tmp/tend-ssh-<uid>`. The harness now uses its own
short unique `/tmp` SSH root. No remote command or write had begun.

The next approved rerun again stopped before its first remote preflight command
when the SSH master could not become ready. A direct read-only reachability
check reported that gcloud's IAP proxy could not refresh the current token in
non-interactive execution and requires `gcloud auth login`. The harness had
not marked either generated remote root as owned, so neither attempt uploaded
an artifact, created a remote directory, started or signalled a daemon, synced
or activated a context, exercised a routed call, or ran remote cleanup. Arc F's
approved real-machine smoke is now blocked solely on Brian reauthenticating
gcloud. No Tend/user configuration, index, commit, push, install, cutover, UI,
version, or unrelated `HANDOFF.md` action occurred.

## Arc F authenticated smoke stopped at ControlMaster readiness (2026-08-06, uncommitted)

Brian reauthenticated gcloud. A direct BatchMode/ConnectTimeout diagnostic then
reached `dev-brian` successfully in about 7.9 seconds, proving the external auth
blocker was gone. The Tend smoke itself stopped locally before its first remote
command or write: the ControlMaster became ready after the old eight-check
exponential window, which covered only a few seconds.

Sol/xhigh builder goal `019fd747-c283-7be2-a5db-0dc4cccd564f` repaired this
startup boundary through strict vertical TDD. The public `ensureMaster`
tracer for readiness after eight virtual seconds moved **0 / 1 -> 1 / 0**.
Production now uses a named 15,000ms readiness-wait budget with capped
exponential delays and no pointless final sleep. The existing never-ready
custody proof was strengthened to show more than the former eight checks,
14,575ms of bounded readiness waiting, one spawned master, TERM then KILL,
observed exit, no automatic reconnect after a microtask turn, and closed
admission after pool shutdown.

The complete SSH transport file passes **50 / 0** with **137** expectations;
core TypeScript passes. The approved smoke has **not** been rerun. Fresh
simplification and an independent review remain required before the next smoke
attempt. The repair performed no remote command or write, configuration access,
dependency installation, stage, commit, push, install, cutover, UI/version
change, or unrelated `HANDOFF.md` read/write.

Lead verification passes the exact serialized nine-file SSH/provisioning/
routing/context/session matrix at **336 / 0** with **1,442** expectations
outside the socket-restricted sandbox. The restricted first run was **327 / 9**;
all nine failures were the established `EPERM` refusal to bind temporary Unix
sockets, and the identical outside-sandbox run is wholly green. Core
TypeScript, diff hygiene, empty-index custody, branch/base/HEAD, version 0.1.7,
all five exact product strings, and unchanged UI/example source pass. This is
still a local repair checkpoint, not smoke success or final review.

## Arc F ControlMaster startup-budget repair simplification (2026-08-06, uncommitted)

Fresh Sol/xhigh goal `019fd750-6373-7440-88d8-19349684d1c2` reviewed only the
new ControlMaster readiness budget and its custody proof through separate
reuse, quality, and efficiency lenses. No shared retry helper matches this
policy without coupling independent backoffs. The named 15,000ms budget,
immediate first check, capped exponential delay, and pre-sleep budget guard are
already the smallest cohesive production implementation. The test deliberately
keeps the public approximately-15-second behavioral bound instead of pinning
the current 14,575ms schedule sum, so a behavior-preserving backoff refactor
will not fail an implementation-detail assertion. No production or test change
was warranted and the builder implementation was intentionally retained.

Fresh SSH proof passes **50 / 0** with **137** expectations. The exact
serialized nine-file matrix passes **336 / 0** with **1,441** expectations
outside the socket-restricted sandbox. Its restricted first run was **327 / 9**
with **1,391** expectations; every failure was the established `EPERM` refusal
to bind a temporary Unix socket. Core TypeScript, diff hygiene, the empty
index, branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, all five exact
product strings, and unchanged UI/example source pass. A fresh independent
**0 MUST / 0 SHOULD** review and the already approved smoke rerun remain
required. No remote action, configuration access, dependency installation,
stage, commit, push, install, cutover, UI/version change, or unrelated
`HANDOFF.md` read/write occurred.

## Arc F ControlMaster startup-budget final independent review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd755-c025-7803-b428-e9d4144404d3`
completed deep-review Phase 1, stopped, and received explicit confirmation that
15,000ms is a bounded readiness-sleep policy rather than a strict wall-clock
deadline inclusive of separately bounded `ssh -O check` calls. Phase 2/3 found
exactly **0 MUST / 0 SHOULD**. The immediate probe, capped exponential waits,
pre-sleep budget guard, and last legal probe admit the observed approximately
7.9-second IAP startup while keeping never-ready startup bounded. Exact
generation/shutdown checks still surround every awaited boundary; failed
startup owns one child through TERM/KILL/observed exit, installs no automatic
reconnect, and shutdown refuses later admission. Established-master reconnect
and forward-registration laws remain unchanged.

Fresh SSH proof passes **50 / 0** with **137** expectations. The restricted
serialized nine-file matrix was **327 / 9** with **1,389** expectations; all
nine failures were the established temporary Unix-socket `EPERM` boundary. The
identical approved outside-sandbox matrix passes **336 / 0** with **1,439**
expectations. Core TypeScript, all five exact centralized product strings,
diff hygiene, the empty index, branch/base/HEAD, version 0.1.7, and unchanged
UI/example source pass. The definitive report will be
`/private/tmp/tend-arc-f-startup-budget-final-review.md`; the same reviewer will
re-read this exact append and include it in the deterministic excluding-
`HANDOFF.md` worktree manifest before signing. The approved smoke has not been
rerun. No remote/configuration action, dependency installation, stage, commit,
push, install, cutover, UI/version change, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F ControlMaster second diagnostic and 30-second local calibration (2026-08-06, uncommitted)

After the fully reviewed 15-second repair, the approved smoke again stopped
locally before any remote command or write. Root then launched the exact
verbose production-shape `ssh -M -N ...` master with a unique local control
socket. The master became healthy only after Tend's 15-second gate had expired;
`ssh -S <unique socket> -O check` returned `Master running`. Root sent
`-O exit`, observed the child exit, and removed the empty unique local
diagnostic directory. No remote command or write occurred.

Sol/xhigh builder goal `019fd764-34d2-7b81-90ec-2c983c674a0d` used strict
vertical TDD. The existing public late-readiness tracer now becomes ready after
20,000 virtual milliseconds and requires observable admission below 30,000ms
of scheduled readiness waiting. Under the reviewed 15,000ms policy it proved
RED at **49 / 1** with **134** expectations. The minimal production change
raises only the named readiness-wait budget to 30,000ms, retaining the
immediate check, capped exponential delay, pre-sleep guard, and no final
oversleep. The never-ready public proof asserts a behavioral **>29,000ms** and
**<30,000ms** scheduled-wait window without pinning the exact delay vector or
sum, plus exactly one spawn, TERM then KILL, actual observed exit, no automatic
reconnect after a turn, and post-stop admission refusal.

The focused SSH transport suite passes **50 / 0** with **137** expectations;
core, UI, and example TypeScript checks pass. The approved smoke has **not**
rerun after this local calibration. Fresh simplification and independent review
remain required before that rerun. No remote action or write, configuration
access, dependency installation, stage, commit, push, install, cutover,
interface, copy, UI, version 0.1.7, or unrelated `HANDOFF.md` change occurred.

Lead verification passes the exact serialized nine-file SSH/provisioning/
routing/context/session matrix at **336 / 0** with **1,442** expectations
outside the socket-restricted sandbox. The restricted first run was **327 / 9**
with **1,391** expectations; all nine failures were the established `EPERM`
refusal to bind temporary Unix sockets. Focused SSH remains **50 / 0** with
**137** expectations. Core/UI/example TypeScript, all five exact product-copy
owners, diff hygiene, the empty index, branch/base/HEAD, version 0.1.7, and
unchanged UI/example source pass. This remains a local calibration checkpoint,
not smoke success or final review.

## Arc F ControlMaster 30-second calibration simplification (2026-08-06, uncommitted)

Fresh Sol/xhigh goal `019fd76b-0093-7ed3-9660-59eb04d2e297` reviewed only the
15-to-30-second readiness calibration delta through separate reuse, quality,
and efficiency lenses. No existing retry helper has the same lifecycle and
budget policy. The one named 30,000ms budget, immediate first check, capped
exponential sleeps, and pre-sleep guard remain the smallest cohesive
implementation. The late-ready tracer admits at twenty virtual seconds and the
never-ready custody proof uses broad **>29,000ms / <30,000ms** behavioral bounds,
so neither test pins the current delay vector or its exact sum. No production
abstraction or test change was warranted, and the builder implementation was
intentionally retained.

Fresh SSH proof passes **50 / 0** with **137** expectations and all core, UI,
and example TypeScript checks pass. The restricted serialized nine-file matrix
was **327 / 9** with **1,392** expectations; every failure was the established
temporary Unix-socket `EPERM` boundary. The identical approved outside-sandbox
matrix passes **336 / 0** with **1,444** observed expectations. Its stable
behavioral count remains 336; the already-documented awaited `eventually`
retries can vary only the caught transient expectation telemetry. Diff hygiene,
the empty index, branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, all five exact
centralized product-copy owners, unchanged UI/example source, and chronological
documentation placement pass. A fresh independent **0 MUST / 0 SHOULD** review
and the already approved smoke rerun remain required. No remote/configuration
action, dependency installation, stage, commit, push, install, cutover,
interface/copy/UI/version change, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F ControlMaster 30-second calibration final independent review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd76e-ab13-7f71-b2e8-2cfa688ea56a`
completed deep-review Phase 1, stopped, and received explicit confirmation of
the intended policy. The 30,000ms limit is accumulated scheduled readiness
sleep, excluding separately bounded and cancellable `ssh -O check` latency. A
successful last legal probe admits only after the exact generation and
shutdown checks plus forward validation; a failed last legal probe fails
closed. Failed startup still owns one child through TERM, KILL, and observed
exit, schedules no automatic reconnect, and shutdown refuses later admission.
An explicit later open-pool call may retry, while established-master reconnect,
forward-registration, retirement, concurrency, and shutdown laws remain
unchanged.

Phase 2/3 found exactly **0 MUST / 0 SHOULD**. The public late-readiness tracer
proves success after 20,000 virtual milliseconds and below the 30,000ms sleep
budget. The never-ready proof remains behavior-first at **>29,000ms** and
**<30,000ms**, without pinning an exact delay schedule or probe count, while
retaining one spawn and complete failure custody. Fresh SSH proof passes
**50 / 0** with **137** expectations. The restricted serialized nine-file
matrix was **327 / 9** with **1,392** expectations; all nine failures were the
established temporary Unix-socket `EPERM` boundary. The identical approved
outside-sandbox matrix passes **336 / 0** with **1,441** observed expectations;
the stable behavioral count is 336 and awaited `eventually` retries account
for expectation-count variance. Core/UI/example TypeScript, all five exact
centralized product-copy owners, diff hygiene, empty-index custody,
branch/base/HEAD, version 0.1.7, unchanged UI/example source, and chronological
documentation placement pass.

The reviewer will re-read these exact final bytes, record
`/private/tmp/tend-arc-f-readiness-30s-final-review.md`, and sign the
deterministic excluding-`HANDOFF.md` worktree manifest at
`/private/tmp/tend-arc-f-readiness-30s-reviewed-manifest.txt`. The approved
smoke has not rerun. No remote/configuration action, dependency installation,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F approved smoke root-cause diagnosis (2026-08-06, uncommitted)

The approved infrastructure smoke remains deliberately model-free and
repository-free: it launches the synthetic executable `true` through a fake
terminal and verifies Tend transport, routing, attach, kill, and cleanup. It
spends no model tokens. A later Arc G real-agent smoke will target
`/Users/brianmeier/dev/michiadas` and select the cheapest model actually
advertised by the installed Pi CLI.

The first retained smoke rerun failed in guard preflight at unique remote root
`/tmp/tend-arc-f-smoke-524bb49ab732`; an exact literal-path lookup proved that
root absent. Five separately owned exact-master timing probes then became ready
in 2,585--3,101ms and retired their unique local sockets. A second instrumented
smoke reproduced the failure and proved the master exited 255 after 4,045ms,
while Tend masked that exit until its 30-second readiness budget expired. A
final bounded diagnostic captured the cause: the smoke's 88-byte control path
was accepted by Tend's `<100` guard, but OpenSSH appended the temporary suffix
`.9qTJNsV78LgA3z3Q`; the resulting 106-byte bind path failed with
`unix_listener: path ... too long for Unix domain socket`. The unique root
`/tmp/tend-arc-f-smoke-5e252ca05539` was never created because failure preceded
the first remote command or write.

This falsifies another timeout increase as a repair. Two separate local gaps
are now explicit: the smoke harness still needs a genuinely short SSH runtime
directory, and production must not accept a control path that OpenSSH cannot
bind or mask a pre-readiness master exit for the remainder of the wait budget.
No product source/test change, remote write, model invocation, configuration
access, dependency installation, stage, commit, push, install, cutover,
UI/version change, or unrelated `HANDOFF.md` action occurred during diagnosis.

## Arc F ControlMaster path/exit repair checkpoint (2026-08-06, uncommitted)

Brian approved robust option A. Sol/xhigh builder goal
`019fd78d-e4dc-7870-91ed-9fd92060978f` used strict RED/GREEN TDD. The initial
focused RED was **50 pass / 3 fail** with **146** expectations: ASCII and
multibyte paths at 87 encoded bytes were both admitted to spawn, and a master
that exited during the first readiness check was polled 35 times. A root
custody audit strengthened the test to hold that readiness check open until it
observed abort; the first draft then proved RED at **52 pass / 1 fail** with
**154** expectations because startup rejected before the admitted check drain
settled.

The minimal production repair measures ControlPath UTF-8 bytes and refuses
more than **86** before mkdir/spawn: 104 bytes of macOS
`sockaddr_un.sun_path`, less OpenSSH's 17-byte temporary bind suffix and one
NUL. The default 32-hex digest is unchanged. One normalized exit observer per
master generation aborts readiness checks and startup forward installation;
the existing short-command seam joins their process drains before startup can
reject, while only pure sleeps are raced. The same observer handles a later
ready-master exit exactly once and preserves automatic reconnect. The
canonical sanitized unreachable sentence, 30-second scheduled-wait policy,
interfaces, product copy, and retry semantics are unchanged.

Focused GREEN is **53 / 0** with **157** expectations. All core/UI/example
TypeScript checks pass. The exact supplied serialized nine-file matrix is
**338 / 0** with **1,396** observed expectations outside the socket sandbox;
the restricted result is **330 / 8**, all at the established temporary
Unix-socket `EPERM` boundary. The supplied paths contain 53 SSH tests plus 285
existing tests, so the exact total is 338; this differs from the historical
336 ledger count and was reported to the lead without hiding or skipping work.

Two unrelated fixtures whose intent lies after SSH startup now use unique
short `/tmp` runtime roots. The approved smoke harness likewise uses unique
`/tmp/tf-<nonce>-XXXXXX/{g,m,c}` roots, producing a worst-case 66-byte
ControlPath, and its temporary DEBUG stderr/timing runner is gone. A no-run
parser check passes; the harness SHA-256 is
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
The smoke itself did not run. No SSH/remote action, configuration access,
dependency installation, stage, commit, push, install, cutover,
interface/copy/UI/version change, or unrelated `HANDOFF.md` read/write
occurred. Fresh simplification and independent review remain before the
approved smoke rerun.

## Arc F ControlMaster path/exit repair simplification (2026-08-06, uncommitted)

Fresh Sol/xhigh goal `019fd7a2-e42c-7cf0-8a04-22b2eb72a484` reviewed only the
approved socket-byte and early-exit repair through separate reuse, quality, and
efficiency passes. Reuse found no shared helper with this generation, abort,
forward-registration, and reconnect lifecycle; extracting the observer or
retry policy would add coupling without removing behavior. Quality confirmed
that the **86-byte UTF-8** ControlPath guard is the exact inclusive portable
bound and runs before directory creation or process spawn. The ASCII and
multibyte 87-byte refusals prove public behavior rather than an internal
constant. One normalized non-rejecting master-exit observer aborts and joins
admitted readiness/forward commands, transitions a published master only once,
and retains established reconnect and shutdown semantics. Efficiency confirmed
that only pure sleep is raced while command drains remain joined; there is no
duplicate process observation, spawn, reconnect, or cleanup work worth
removing. No production, test, or smoke-harness change was warranted.

Fresh focused SSH proof passes **53 / 0** with **157** expectations and core
TypeScript passes. Provisioning composition first produced the established
sandbox-only Unix-socket `EPERM` result at **14 / 1** with **64** expectations;
the identical approved outside-sandbox run passes **15 / 0** with **67**
expectations. Scoped diff hygiene passes. The unique smoke runtime remains at
most 66 ControlPath bytes and its unchanged SHA-256 is
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
Independent review and the approved smoke rerun remain. This pass performed no
SSH/remote action, smoke, configuration access, dependency installation,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write.

## Arc F ControlMaster path/exit final independent review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd7a7-e404-7c80-8d94-0d551d734cfe`
completed deep-review Phase 1, stopped, and received explicit confirmation of
the intended boundary and lifecycle. The **86 encoded-byte** ceiling is
inclusive: Apple's current XNU and the installed macOS SDK declare a 104-byte
`sockaddr_un.sun_path`, while current upstream and locally observed OpenSSH
uses a one-dot plus 16-character temporary bind suffix. The final byte is
reserved for NUL. The 30,000ms policy remains accumulated scheduled readiness
sleep rather than total wall clock. Injected SSH runners are required to honor
their supplied abort signal; the production runner is authoritative.

Phase 2/3 found exactly **0 MUST / 0 SHOULD**. The byte check occurs before
directory creation or spawn and uses UTF-8 rather than UTF-16 length. Both
ASCII and multibyte 87-byte public refusals are pinned; ordinary valid-path
admission remains covered, and the inclusive arithmetic is direct enough that
another fixture at the exact implementation constant would not add a distinct
failure mode. Each master generation has one normalized lifecycle observer.
A pre-ready normal exit aborts and joins the admitted check or startup forward,
then joins master retirement and returns only the approved sanitized sentence,
without automatic reconnect. A post-ready normal exit retains the established
bounded reconnect. Rejected observation fails closed and remains shutdown-
owned. Child identity and closed-state checks prevent stale generations,
duplicate ready publication, or duplicate reconnect; shutdown shares the same
registered drains.

Fresh focused SSH proof passes **53 / 0** with **157** expectations. The
adjacent provisioning pair first reproduced only the established sandbox Unix-
socket `EPERM`, then passed identically outside that restriction at **43 / 0**
with **242** expectations. The exact nine-file SSH/provisioning/routing/
context/session matrix passes **339 / 0** with **1,458** observed expectations
outside the socket sandbox. This executable total supersedes the earlier
checkpoint's 338 transcription; no test was skipped. Core, UI, and example
TypeScript all pass. Diff hygiene, empty-index custody, branch
`claude/fresh-canvas`, HEAD/base
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, exact centralized
product copy, and unchanged UI/example source pass.

The approved smoke harness parses without execution, contains no temporary
debug runner, and remains SHA-256
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
Its maximum ControlPath is 66 bytes, and its local and remote cleanup targets
remain unique, owner/type/symlink/process validated, and exact. Arc F's smoke
remains synthetic, model-free, and repository-free; Arc G later owns the
`/Users/brianmeier/dev/michiadas` real-agent smoke with the cheapest model
advertised by the installed Pi CLI. The final reviewer will hash these exact
appended bytes before signing the report. No smoke, SSH/remote action,
configuration access, dependency installation, stage, commit, push, install,
cutover, interface/copy/UI/version change, generated-artifact read, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F approved smoke missing-client diagnosis (2026-08-06, uncommitted)

The reviewed model-free smoke reached canonical machine
`brian_theoai_ai@dev-brian`, published `reconnecting` then `ready`, and entered
provision/sync/activate under unique root
`/tmp/tend-arc-f-smoke-8695edd630bf`. It then observed a merged
`arc-f-smoke` declaration but failed before routed work because
`clientForContext("arc-f-smoke")` was undefined. The harness entered its
validated targeted cleanup; exact local and remote literal-path checks proved
the unique root and both local temporary roots absent. No routed call, model,
repository checkout, configuration access, stage, commit, push, install, or
cutover occurred.

Fresh read-only Sol/xhigh diagnosis goal
`019fd7b7-1a1e-7d00-a34e-bef0b7cdab2f` reproduced the state three times and
identified a harness error rather than a product liveness defect.
`syncContext` intentionally publishes durable ownership and a blank
reconnecting card before daemon admission; an exact transient machine-
unreachable result therefore resolves with the declaration visible and no
client. Production context hosting owns recovery through its default 500ms
poll, which re-enters the same sync until the machine daemon succeeds. The
smoke bypassed that owner by calling the coordinator once, and its passive
context-id predicate could not drive recovery. A second explicit sync after a
one-shot fake failure converged to the exact client and completed sync/
activation in all three reproductions.

No production or harness change has been made at this checkpoint. The
recommended repair is a behavior-level real Context Hosting plus coordinator
retry test and a bounded active smoke sync loop that waits for the routed
client, with production code, interfaces, copy, and retry ownership unchanged.

## Arc F hosting-owned smoke readiness repair (2026-08-06, uncommitted)

Goal `019fd7c1-d6e1-7f33-9ca3-05e207835ad6` implemented the approved
harness-only repair while locking down the production retry owner. The new
behavior-level characterization uses real `startContextHosting` and real
`createRemoteContextCoordinator`: its fake gateway refuses the first daemon
admission with the exact canonical unreachable sentence, so the first manual
hosting tick leaves the declaration reconnecting and unroutable. A second tick
over the unchanged directory re-enters the same sync, obtains a valid client,
completes `host.sync` and `host.activate`, and converges the merged context to
`frame: null`. Production source and interfaces did not change.

Before the harness edit, a throwaway tracer using the real coordinator
reproduced the old predicate and exited 1 at the exact assertion
`RED: the old merged-id readiness predicate admitted routed work without a
client`; the tracer was deleted afterward. `/private/tmp/tend-arc-f-smoke.ts`
now creates one immutable sync input and performs at most three completed sync
attempts, sleeping 500ms only between attempts. It never abandons an in-flight
sync, requires `clientForContext` before routing, and then requires the merged
`arc-f-smoke` context to have `frame: null`. The harness still launches only
synthetic `true`, uses no model or repository, and retains the unique validated
`/tmp` roots and exact cleanup. Its new SHA-256 is
`9db0223c25e95dce2b4c1d2604ac309d42c5327010a26621aa3cc03e6ff5d7d9`.

Focused recovery proof passes **1 / 0** with **6** expectations; the complete
Context Hosting file passes **70 / 0** with **430** expectations. The adjacent
remote-contexts, SSH, provisioner, and adversarial provisioner matrix passes
**137 / 0** with **601** expectations outside the socket-restricted sandbox.
The sandbox's sole earlier failure was its expected Unix-socket `EPERM`; the
isolated provisioner rerun also passed **15 / 0** with **67** expectations.
Core, UI, and example TypeScript pass, the smoke parser passes without
execution, and scoped diff hygiene passes. No smoke, SSH/remote action,
configuration access, dependency installation, stage, commit, push, install,
cutover, generated-artifact access, or unrelated `HANDOFF.md` read/write
occurred.


## Arc F hosting-owned smoke readiness simplification (2026-08-06, uncommitted)

Goal `019fd7c8-d615-72f3-8a47-3a6f2fa38a5b` completed separate reuse,
quality, and efficiency passes over only the new hosting-owned recovery test
and approved smoke harness. Reuse found that the existing
`sshContextSource`, `eventually`, real Context Hosting, and real remote
coordinator seams already form the smallest honest behavior proof; no helper
or abstraction was added. Quality removed the redundant
`machineForContext` map assertion: the characterization now stays centered
on first-tick unroutable/reconnecting state, a second unchanged hosting tick,
the exact `host.sync` then `host.activate` calls, and final `frame: null`.
Production source and interfaces remain unchanged.

Efficiency retained the direct three-attempt loop and 500ms inter-attempt
sleep. Each sync finishes before the next begins, the final attempt does not
sleep, routed work remains gated first on a concrete client and then on the
ready merged frame, and constants or a retry abstraction would add ceremony
without reuse. The one concrete lifecycle gap was in the harness: its merger
is now retained and explicitly stopped after the coordinator drains. The test
cleanup order remains host, coordinator, merger, writer, then its unique root.
The harness still launches only synthetic `true`, uses no model or repository,
and preserves its exact validated local and remote cleanup.

Focused recovery proof passes **1 / 0** with **5** expectations; the complete
Context Hosting file passes **70 / 0** with **428** expectations. The exact
remote-contexts, SSH, provisioner, and adversarial provisioner matrix passes
**137 / 0** with **601** expectations outside the socket-restricted sandbox;
the restricted run reproduced only its known temporary Unix-socket `EPERM`.
Core TypeScript, smoke parsing without execution, scoped diff hygiene, and
empty-index custody pass. The simplified harness SHA-256 is
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
No smoke, SSH/remote action, configuration access, dependency installation,
stage, commit, push, install, cutover, production/interface/copy/UI/version
change, generated-artifact access, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F hosting-owned smoke readiness final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd7cd-5244-73b3-a283-fac5eb1cd58a` reconstructed the repair before
execution and stopped after Phase 1. The lead explicitly confirmed that the
smoke is bounded by at most three fully settled sync attempts rather than a
wall-clock race, and that two deterministic calls to the exact production
`tick` seam are the intended proof of hosting-owned retry; the default 500ms
timer itself is not under test.

Phase 2 verified the confirmed data flow without finding a second retry owner.
The first real Context Hosting/coordinator tick durably declares the unchanged
SSH context, swallows only the exact canonical unavailable result into a
reconnecting frame, and exposes no routed client. The second unchanged tick
obtains the client, performs exactly `host.sync` then `host.activate`, and the
machine stream converges that context to `frame: null`. The harness similarly
uses one immutable input, at most three fully awaited attempts with 500ms only
between attempts, a concrete-client gate followed by a context-scoped
`frame: null` gate, and coordinator-before-merger shutdown. It remains
synthetic `true`, model-free, and repository-free; Arc G retains the separate
`/Users/brianmeier/dev/michiadas` cheapest-Pi-model policy.

Fresh independent proof passes the focused characterization at **1 / 0** with
**5** expectations, the combined Context Hosting/coordinator matrix at
**111 / 0** with **630** expectations, and the exact adjacent coordinator,
SSH, provisioner, and adversarial-provisioner matrix at **137 / 0** with
**601** expectations. The executable 630 total supersedes the supplied 628
checkpoint transcription. Core, UI, and example TypeScript pass. Parser-only
smoke bundling passes without execution; the harness remains SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
Diff hygiene and empty-index custody pass. Artifact-name custody finds exactly
the three ignored generated outputs and no stale monolith; no generated
artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation, stage,
commit, push, install, cutover, production/interface/copy/UI/version change,
generated-artifact content read, or unrelated `HANDOFF.md` read/write occurred.

## Arc F transaction-lock release diagnosis (2026-08-06, uncommitted)

The reviewed model-free, repository-free smoke was executed after the
hosting-owned retry repair. Three fully awaited sync attempts each remained
declaration-only and ended at the concrete-client assertion; targeted cleanup
removed the exact unique remote and local roots. Read-only Sol/xhigh diagnosis
goal `019fd7d9-83c7-7be0-abd1-873a8b361fc0` traced every collapsed failure
path and ranked the runtime upload deadline, install, lock custody, and daemon
health as falsifiable candidates.

One approved single-attempt diagnostic temporarily wrapped the existing
reviewed runner with safe stage names, elapsed time, and exit status only; it
logged neither argv nor stdin. The 40,044,453-byte runtime upload completed in
4,969ms, runtime installation in 1,334ms, and the bundle, activation, daemon
health, and other provisioning commands all succeeded. This falsified the
60-second upload/install hypothesis. Failure occurred only while releasing the
transaction lock: after Tend retired the local multiplexed SSH slave, all 150
ownership polls still reported `mine` at roughly 440–530ms each, so the
release failed closed and the coordinator correctly exposed no routed client.

The exact defect is a false custody assumption at the `spawnRemote` seam:
killing a multiplexed slave process does not close the ControlMaster-owned
remote session, so the remote holder survives until the entire connection
pool stops. Pool shutdown did retire it; a subsequent read-only `/proc` scan
found no exact `tend-lock-holder` process for any `/tmp/tend-arc-f-smoke-*`
root. Targeted cleanup succeeded, and the temporary diagnostic changes were
reversed byte-for-byte. The reviewed harness SHA-256 is again
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
No model, repository, configuration, dependency installation, stage, commit,
push, install, or cutover was involved.

## Arc F exact remote transaction-lock stop repair (2026-08-06, uncommitted)

Builder goal `019fd7ee-07ea-7151-ac91-532caaf1d5f0` implemented Brian's
approved exact-stop option. The strict provisioner-level RED first completed a
healthy daemon join while making local `SshProcess.kill` settle without
retiring the remote lock owner. The old 150-inspection release loop rejected
instead of issuing `tend-lock-stop`, so the new test failed for the diagnosed
ControlMaster custody defect before production code changed.

Release now retires the local child, but attempts exact remote cleanup even
when that local retirement fails. If the first lock inspection still proves
`mine`, one bounded on-host stop re-proves the regular non-symlink lock, owner,
mode, size, wanted token, recorded uid, exact candidate inode, `/proc` uid,
and byte-exact full holder argv immediately before TERM and again immediately
before KILL. TERM waits up to 2 seconds and KILL up to 1 second on-host. The
holder trap may clean its names; otherwise final inspection accepts only
missing or a validated busy successor, recovers only the exact stale old
owner, and rejects remaining mine or ambiguity. The latency-amplified 150 SSH
polls are gone; the existing 60-second command deadline, no-lease policy,
primary/release aggregate ordering, and forward-after-release boundary remain.

Executable adversarial coverage proves no signal for wrong token, pathname
owner uid, recorded uid, mode, symlink, candidate inode, `/proc` uid, or full
cmdline; TERM success; full identity reproof before KILL; fail-closed survival
after KILL; exact stale recovery when names remain; and no forwarding on local
custody, remote-stop transport, or live-owner failures. It also pins the race
where a validated successor wins after the initial mine inspection: a
non-zero exact stop plus final busy succeeds without signalling, unlinking, or
recovering the successor. Unexpected holder exit still aborts later mutation,
then recovers only its exact stale names. A shell-test subtlety found during
GREEN was fixed explicitly: every identity predicate returns on failure rather
than relying on `set -e` inside an `&&` function context.

The final focused provisioner pair passes **51 / 0** with **296** expectations
outside the local Unix-socket sandbox. The exact ten-file SSH, provisioning,
ownership, routing, context, and session union passes **372 / 0** with **1,463**
expectations. Core, UI, and example TypeScript pass; scoped whitespace/diff and
empty-index custody pass. `docs/rebuild-plan.md` now describes explicit exact
remote retirement instead of the disproved channel-close assumption. No
smoke, SSH/remote action, model, repository, configuration access, dependency
installation, generated-artifact read/write, stage, commit, push, install,
cutover, public SDK/product copy/UI/version change, or unrelated `HANDOFF.md`
read/write occurred. Fresh simplification and independent review remain.

## Arc F exact remote transaction-lock stop simplification (2026-08-06, uncommitted)

Fresh simplification goal `019fd801-f4a0-73e2-993f-b8b77242b33e` completed
separate reuse, quality, and efficiency passes over the exact-stop repair.
Reuse retained the private `/proc` and signal-command injection seam because it
executes the production shell against controlled process identity; no existing
helper carries the same token, inode, uid, and complete-argv proof. Extracting
the repeated predicates across separate remote invocations would add coupling
without removing target work. Efficiency retained one release inspection and
the bounded on-host TERM/KILL waits; the old SSH round-trip poll loop remains
absent.

Quality corrected the holder comment that still claimed closing a local
multiplexed slave necessarily ends its remote process. Four shell-source shape
assertions were replaced with behavior: after TERM the fake holder changes its
NUL-delimited `/proc` cmdline, and the real stop script re-reads that identity,
issues no KILL, leaves the lock untouched, and exits for the final inspection
to classify. Existing executable cases still prove exact refusal for every
ambiguous identity, TERM success, bounded KILL, survival failure, and successor
preservation. The production stop and release behavior, error ordering,
60-second command deadline, no-lease rule, public interface, and forward-only-
after-release boundary are unchanged.

Fresh focused proof passes **51 / 0** with **293** behavior-focused
expectations. The explicit ten-file union — `machine-ssh`, both
`machine-provisioner` files, `provision-activation`, `remote-ownership`,
`remote-hosting`, `remote-routing`, `remote-contexts`, `context-hosting`, and
`session-host` tests — passes **372 / 0** with **1,607** observed expectations
outside the local Unix-socket sandbox. This also corrects the builder ledger's
“nine-file” label; its 372 behavioral total already described these ten paths.
Core, UI, and example TypeScript pass. Scoped whitespace/diff hygiene and the
empty-index custody check pass. No smoke, SSH/remote action, model, repository,
configuration access, dependency installation, generated-artifact access,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F exact remote transaction-lock stop final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd80a-a8d2-71b0-8530-39658e562339` reconstructed the exact-stop repair,
its SSH custody seam, transaction cancellation, shell behavior, successor
races, stale-name recovery, and error ordering before execution, then stopped
at the mandatory Phase 1 boundary. The lead explicitly confirmed that the
stop command's status is provisional: release is proved only by final missing,
validated busy, or successfully recovered exact stale state. The lead also
confirmed the portable same-uid threat boundary; pidfd-grade proof-to-signal
atomicity is outside the kernel-3.10 SSH shell contract.

Phase 2 verified that local holder retirement failure is retained without
short-circuiting exact remote cleanup. `tend-lock-stop` re-proves the regular
non-symlink lock, owner, mode, size, wanted token, recorded uid, exact candidate
inode, `/proc` uid, and byte-exact full argv immediately before TERM and again
before KILL. Its bounded on-host waits preserve the 60-second command policy.
The holder trap and final exact inspection/recovery never signal or unlink a
validated successor; remaining mine, ambiguity, recovery failure, and transport
loss fail closed. Transaction failure remains first, release failure stays
visible, lock loss aborts and joins admitted mutation, and forwarding occurs
only after proved release.

Fresh focused proof passes **51 / 0** with **293** expectations outside the
local Unix-socket sandbox; the restricted run reproduced only its known
temporary-socket `EPERM`. The explicit ten-file union passes **372 / 0** with
**1,605** observed expectations; this executable total supersedes the prior
1,607 checkpoint transcription. Core, UI, and example TypeScript pass.
`git diff --check`, empty-index custody, product-copy centralization, and the
three-way 0.1.7 version agreement pass. Artifact-name custody finds exactly
the three ignored split outputs and no stale monolithic Linux sidecar; no
generated artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation, stage,
commit, push, install, cutover, production/interface/copy/UI/version change,
generated-artifact content read, or unrelated `HANDOFF.md` read/write occurred.

## Arc F verified-flow shutdown diagnosis (2026-08-06, uncommitted)

After the exact lock-stop repair received independent GO, root reverified its
52-path manifest, signed report, empty index, diff hygiene, and the unchanged
reviewed smoke harness SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
The approved model-free, repository-free smoke then provisioned its unique
remote root, released the transaction lock, installed forwarding, routed draw,
spawned/attached/killed only synthetic `true`, and reached the `verified`
phase at merged revision 5. No model or project repository was used.

Only shutdown failed: deliberate `coordinator.stop()` abort surfaced a
`DaemonStreamCleanupError` from the accepted snapshot response. Targeted
cleanup still succeeded. A separate read-only SSH check proved the exact
remote root absent and found no matching smoke lock holder; the unique local
roots were absent as well.

Read-only Sol/xhigh diagnosis goal `019fd818-1607-70f0-8400-84b947e8af58`
reproduced the failure twenty times at the project seam and isolated Bun 1.3.5
stream semantics. A local Unix-stream probe proved that abort makes the
pending `reader.read()` and later `reader.cancel()` reject with the identical
stored `DOMException AbortError`, while the server-side response body receives
cancellation. The channel is released; Tend currently misclassifies the
already-errored stream's stored abort as a new cleanup failure. Stop ordering
and the remote transport are not causal.

Recommended behavior-first repair A is pending approval: normalize only the
triple proof that the caller signal is aborted, the primary read and cancel
errors are the same object, and that object is an `AbortError`. A different
cancel error remains `DaemonStreamCleanupError`, preserving the existing
accepted-channel custody invariant. No production/test edit, configuration,
dependency installation, generated artifact access, stage, commit, push,
install, cutover, public interface/copy/UI/version change, or unrelated
`HANDOFF.md` action occurred during this diagnosis.

## Arc F stored-AbortError shutdown repair (2026-08-06, uncommitted)

Builder goal `019fd838-047c-7872-82bd-846375f785f6` implemented Brian's
approved narrow option A. The strict behavior-first test first opened a valid
`hello` / `status` stream, attached the exact fetch signal to its body, errored
the pending read with one stored `DOMException AbortError` on caller abort,
and required `readSnapshots` to settle cleanly with `onClosed` exactly once.
Before production changed, that focused test failed **0 / 1** because the
accepted body cancellation surfaced as a cleanup rejection.

The channel client now normalizes only when the caller signal is aborted, a
primary failure exists, the primary and cancellation failures are the same
object, and that shared object is an `Error` named `AbortError`. It routes that
primary through the existing intentional-abort normalization. A complementary
behavior test proves two independently created `AbortError` objects still
produce `DaemonStreamCleanupError`; the existing plain cancellation-failure
case remains unchanged and green. No coordinator ordering, public type or
interface, product copy, UI, or version changed.

Final adjacent proof passes **53 / 0** with **229** expectations across the
daemon-channel and remote-context suites outside the local Unix-socket
sandbox. The exact eleven-file Arc F union — daemon channel, `machine-ssh`,
both provisioner files, provision activation, remote ownership, hosting,
routing, contexts, context hosting, and session host — passes **384 / 0** with
**1,638** expectations. Core, UI, and example TypeScript pass. Tracked and
task-owned untracked whitespace checks, empty-index custody, product-copy
centralization, and the three-way 0.1.7 version agreement pass. Artifact-name
custody finds exactly the three ignored split outputs and no stale monolithic
Linux sidecar; no generated artifact contents were read.

The remaining runtime proof is the separately reviewed verified-flow smoke,
which this narrow builder deliberately did not rerun. No smoke, SSH or remote
action, configuration access, dependency installation, generated-artifact
read/write, stage, commit, push, install, cutover, unrelated-worktree edit, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F stored-AbortError shutdown simplification (2026-08-06, uncommitted)

Fresh simplification goal `019fd801-f4a0-73e2-993f-b8b77242b33e` completed
separate reuse, quality, and efficiency passes over the narrow shutdown repair.
The production predicate remains inline and unchanged: only an aborted caller
signal plus an existing primary whose error is the identical cancellation
object, where that shared object is an `Error` named `AbortError`, throws the
primary through the existing outer intentional-abort normalization. Extracting
that one-use proof or returning directly would obscure identity/precedence or
bypass the established normalization. Distinct cancellation objects, including
independent `AbortError` instances, remain `DaemonStreamCleanupError`.

The worthwhile reuse change is test-only: one `encodeNdjson` helper now owns
the repeated JSON-lines byte encoding used by the two repair cases and two
adjacent cleanup cases. Explicit envelope sequences and stream lifecycle
controls remain visible, so the tests still assert observable stream behavior
rather than client branch shape. Core TypeScript caught and removed an
unnecessary broad typed-array annotation during the pass; runtime behavior did
not change.

Fresh adjacent proof passes **53 / 0** with **229** expectations. The exact
eleven-file Arc F union passes **384 / 0** with **1,635** observed expectations;
the stable behavior count is unchanged, while the already documented awaited
retry assertions account for expectation telemetry variation from the builder's
1,638. Core, UI, and example TypeScript pass. Tracked and task-owned untracked
whitespace checks and empty-index custody pass. No smoke, SSH/remote action,
configuration access, dependency installation, generated-artifact access,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F clean smoke and root-gate closure (2026-08-06, uncommitted)

The unchanged reviewed smoke harness (SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`)
completed the approved real `dev-brian` flow under unique root
`/tmp/tend-arc-f-smoke-e7a4d5fc6317`. It provisioned and activated the split
runtime, reached a ready merged stream, routed draw, spawned, attached, and
killed only synthetic `true`, verified merged revision 5, stopped the
coordinator cleanly, and completed targeted cleanup. A separate exact
read-only SSH check proved the remote root and matching transaction-lock holder
absent; the unique local roots were absent. This smoke was deliberately
model-free and repository-free. Arc G retains the separately approved real
agent smoke against `/Users/brianmeier/dev/michiadas` using the cheapest model
offered by the installed Pi CLI.

The fresh root gate passes **1,132 / 0** Bun tests across 70 files with 4,848
expectations, **63 / 0** Rust tests, core/UI/example TypeScript, the UI
production build, and two byte-identical consecutive split-sidecar builds.
The final ignored artifacts are the 40,044,453-byte cached Linux runtime gzip
(`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`),
the 213,900-byte Linux daemon bundle
(`72c83cf6bac7cf638418f6248d152cf052494f6d395764db811c3d69ea5ae22f`),
and the 60,100,080-byte macOS daemon
(`53b8371fa6ae2a4038eee5ae0381db7690d86a4bb82a7c3aa18fe371a4e45094`).
Rust, Tauri, and wire vocabulary agree on 0.1.7. `git diff --check` and
empty-index custody pass. The known `cargo fmt --check` baseline is unchanged
at 40 hunks.

One broad read-only version search accidentally included truncated text from
the ignored generated Linux bundle before the check was narrowed to the three
source version faces. No generated artifact was edited by that command, and no
conclusion relies on its contents. The unrelated untracked `HANDOFF.md`
remains untouched and excluded. No model call, project-repository access,
configuration mutation, dependency installation, stage, commit, push,
installation, or cutover occurred. A fresh independent final acceptance must
still return exactly **0 MUST / 0 SHOULD** before Arc F closes.

## Arc F final independent acceptance: GO (2026-08-06, uncommitted)

Independent Sol/xhigh goal `019fd80a-a8d2-71b0-8530-39658e562339`
completed the mandatory two-phase final review. Before execution it
reconstructed the split-artifact, canonical SSH, supervised connection,
transaction/recovery, remote hosting/ownership, merge/routing, and shutdown
boundaries. The lead explicitly confirmed the recorded smoke as execution
evidence, the `collectFiles` compatibility-seam scope, Arc G's ownership of the
real agent smoke, the same-uid/version/no-lease limitations, the unchanged
40-hunk rustfmt baseline, and the accidental truncated generated-bundle search
as non-mutating operational evidence.

Fresh independent execution reproduces the root gate: **1,132 / 0** Bun tests
across 70 files with **4,848** expectations, **63 / 0** Rust tests, locked
Cargo check, core/UI/example TypeScript, and the 1,803-module production UI
build. The reviewed smoke harness still hashes to
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
Current artifact names, sizes, and hashes exactly match the lead's two
byte-identical builds without reading generated contents. Three-way 0.1.7,
centralized product copy, `git diff --check`, task-owned untracked whitespace,
and empty-index custody pass; current rustfmt output is byte-identical to the
recorded 40-hunk current baseline.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. The durable gate
is `.scratch/rebuild/gate-arc-f.md`. No production/test/interface/product/UI/
version change, final-review SSH, configuration access, dependency install,
stage, commit, push, install, cutover, generated-content inspection, or
unrelated `HANDOFF.md` read/write occurred.

## Arc G Pi daily-driver checkpoint — blocked on Brian's A/B decision (2026-08-06, uncommitted)

Arc G goal `019fca4e-e1f9-7e51-825d-870784a9a22e` implemented the
non-destructive Pi daily-driver launch path test-first. Tend now materializes
its exact embedded and tested Pi extension plus a private executable shim in
its state directory before session process admission. The runtime-only session
environment prepends that shim without changing authored launch persistence;
the shim restores the author's PATH, clears its internal handoff, supplies
exactly one explicit Tend extension, preserves argv and process I/O/exit/signal
identity, and execs Pi. Private owner/mode/link/content checks prevent
substitution and write-through; hostile or recursive PATH values fail before
terminal cleanup capacity or irreversible revive work is consumed. Absolute
non-Pi executables and the `/bin/sh` reviewer launch remain unchanged.

The recorded vertical REDs covered the missing placement interface, unstable
unchanged-restart inodes, linked-directory and linked-file write-through,
missing runtime overlay, cleanup-capacity leakage, placement after process
admission, wrapper PATH canonicalization, and linked PATH recursion. The final
focused union is GREEN at **107 / 0** tests with **358** expectations across
`src/program-adapters/source.test.ts`, `src/session-host.test.ts`, and
`src/daemon-sidecar.test.ts`; `check-types:core` passes.

Four bounded real-smoke attempts used unique temporary state, context, Pi
agent, and Pi session roots; a real Tend-owned zellij session; cwd
`/Users/brianmeier/dev/michiadas`; only injected Tend authority; `--no-session`
plus an isolated `--session-dir`; no built-in tools or ambient extensions,
skills, prompts, or themes; and a prompt requiring an actual `sessions.draw`
call. None reached the Tend tool call. The sandbox refused the daemon UDS with
`EPERM` before session creation. The first unsandboxed run reached the
temporary daemon but its command/socket connection closed before identifiers
returned. The instrumented run reached `sess-06d71e57-6f80` /
`tend-34131512-728f` and then its Bun HTTP canvas observer closed unexpectedly
while the daemon remained alive. The corrected `curl --unix-socket` observer
reached `sess-a0d812e2-82c8` / `tend-26eb50ad-2c39`, then the proposed Ollama
selection produced neither draw nor pane output before the hard 90-second
bound. Each attempt performed targeted teardown of its own Tend session,
terminal, daemon, owner-held wrapper, and unique root. Final exact checks found
no Arc G temporary roots and neither exact zellij terminal.

CLI output, without inspecting Pi settings or auth files, explains the stop.
Global `pi --list-models` advertised the local/free
`ollama/gemma4:latest`, but the required isolated Pi environment listed only
OpenAI models and rejected Ollama both as a combined model identifier and as a
provider. Official pricing made `openai/gpt-5-nano` the cheapest model in that
isolated list; its bounded probe stopped immediately with an invalid-key
**401**, with no key material retained or recorded.

Brian must choose **A** or **B**. **A is recommended:** accept the required
auth/provider diagnosis and preserve the only-explicit-Tend,
no-ambient-extension authority boundary. **B** would permit global Pi's
ambient extension/config environment so the local Ollama provider is visible,
weakening that approved smoke boundary. No further model call or production/
test edit will occur before the decision. The three source version faces still
say **0.1.7**. No `~/.config/tend/` access, configuration mutation, dependency
installation, legacy termination/deletion, stage, commit, push, install,
cutover, interface/product-copy change, or unrelated `HANDOFF.md` read/write
occurred.

## Arc G ambient-Pi decision and single-attempt smoke stop (2026-08-06, uncommitted)

Brian superseded the prior A/B decision: the devbox's normal ambient Pi setup
is the intended boundary, with Tend's exact explicit extension, model
`gpt-5.6-luna`, and thinking off. The smoke must not isolate
`PI_CODING_AGENT_DIR`; its own Tend/Pi session data and repository checkout
remain confined to one unique temporary root.

An independent audit found no private-placement implementation defect and made
no production/test change. Fresh proof is **107 / 0** with **358** expectations
across program-adapter placement, session hosting, and daemon startup; core
TypeScript and base-relative diff hygiene pass. The carried sidecar/Linux daemon
was rebuilt from the current Arc G bytes, and its artifact gate passes **6 / 0**
with 13 expectations.

The single authorized attempt created exact root
`/tmp/tend-arc-g-smoke-32d2849a2423`, proved canonical
`brian_theoai_ai@dev-brian`, executable Pi at the approved path, tmux 3.4, and
an ephemeral `michiadas` `main` clone at exact HEAD
`00d531c4438b2362048105300831ce47ee39b31b`. It stopped locally before gateway
provisioning because the first harness supplied a synthetic sync fingerprint;
the production `collectSnapshot` path correctly requires the exact collected
whole fingerprint and refused the transfer. No remote Tend root/daemon/lock,
Tend session, tmux session, model start, or agent-card marker occurred.

The first exact-cleanup call was separately refused locally because its absent
optional tmux identity was an empty SSH argv word. A cleanup-only correction
used a nonempty sentinel, validated the exact owner/root, removed only
`/tmp/tend-arc-g-smoke-32d2849a2423`, and proved it absent. No legacy identity
was addressed. The fresh harness now derives the collected whole fingerprint,
uses the cleanup sentinel, preserves the 120-second single-model bound and
bounded output, and parses without execution at
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`df3aa5df7be8e98ffd84eaa8458152674e5d08d783bd20a9ea6ab0ee006a9b56`.

The explicit one-attempt limit forbids a rerun in this tranche. Arc G remains
blocked only on separately authorizing a fresh execution of the corrected
harness. No configuration file inspection/mutation, dependency installation,
existing-checkout mutation, version/interface/copy/UI change, install/cutover,
stage, commit, push, or unrelated `HANDOFF.md` action occurred.

## Arc G smoke-harness safety repair — awaiting independent review (2026-08-06, uncommitted)

The first independent review pinned harness
`df3aa5df7be8e98ffd84eaa8458152674e5d08d783bd20a9ea6ab0ee006a9b56`
and returned **NO-GO — 3 MUST / 2 SHOULD**. The report is
`/private/tmp/tend-arc-g-smoke-harness-review.md`, SHA-256
`7ded54a0662418d9488047165fc9fbd8a0a532bf086186c97ea1334b480cc671`.
Its MUST findings were premature cleanup authority, an unrecoverable committed
tmux/Pi session after response loss, and a model deadline that started after
spawn. Its SHOULD findings were inexact agent-card evidence and no explicit
post-stop provision-lock-holder proof.

The harness-only repair records an atomically created 0600 ownership receipt
inside the 0700 unique root. The receipt binds a fresh 128-bit token to exact
root and receipt device/inode identities; preparation traps remove only a
reproved partial claim, and every evidence or destructive path revalidates both
identities and receipt content. Cleanup authority is never derived from the
preflight absence observation.

Before spawn, the harness records the exact Tend tmux inventory. The Pi launch
has a unique argv0, session directory, prompt marker, exact full argv, and
retained pane shell. If spawn or attach loses its response, recovery accepts at
most one new Tend tmux session and requires the exact pane cwd, full NUL argv,
nonce-bearing descendant tree, and ownership claim before killing it. It then
proves both the exact tmux session and every nonce-bearing process absent.
Zero-session recovery is accepted only when no nonce process exists; ambiguity
or failed proof preserves the remote root for targeted recovery.

A single absolute 120-second deadline is established immediately before spawn.
Abort signals and remaining-time waits now cover spawn, merged session fact,
attach, and marker verification, with the public kill/recovery path entered as
soon as the active step reaches that deadline. Agent-card verification checks
the exact `title` marker and `tone: "active"` in the agent-owned slot. After the
coordinator stops, exact cleanup proves `provision.lock` and any matching
tokenized holder absent before tmux/daemon actions and again immediately before
root deletion; it also proves the exact tmux/nonce processes and daemon identity
absent. Every remote argv is locally rejected if empty or NUL-bearing.

The intervening simplification review removed obsolete cleanup state and chose
to keep the recovery and cleanup shell programs explicit and standalone. That
small duplication preserves auditable, fail-closed execution boundaries and
avoids manufacturing shell from shared fragments. No behavior or interface was
changed during this pass.

The repaired artifact is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`498c68f02ff8c8315ba614fba05d13d5ac97eb56f7aee5af54621c5dd58a1dd1`.
Fresh non-executing proof passes:

- helper tests plus `sh -n` for all seven embedded launch/prepare/inspect/
  inventory/recovery/cleanup/evidence programs;
- strict standalone TypeScript and repository `check-types:core`;
- **6 / 6** static repair checks covering all 3 MUST, both SHOULD, and the
  no-empty-remote-argv invariant;
- write-free Bun bundling with zero diagnostics: 210,640 bytes, SHA-256
  `2d7d5b774a85f899483b73fd71a2927624b0a9d87233596c23bee69835cc9b46`.

Status is **repair complete, awaiting a fresh independent 0 MUST / 0 SHOULD
review**. The previous NO-GO remains historical evidence, not a GO signature.
No remote smoke, SSH, model call, remote mutation, production/test edit,
configuration access, dependency install, stage, commit, push, install,
cutover, or unrelated `HANDOFF.md` read/write occurred.

## Arc G final two-MUST harness repair — awaiting rereview (2026-08-06, uncommitted)

The fresh independent review of frozen harness
`498c68f02ff8c8315ba614fba05d13d5ac97eb56f7aee5af54621c5dd58a1dd1`
returned **NO-GO — exactly 2 MUST / 0 SHOULD**. The signed report is
`/private/tmp/tend-arc-g-smoke-harness-final-review.md`, SHA-256
`ffe8b9a8d0f3769da3986463abfaacf33ae027a6f1f633b4526ffe8b10834b2a`.
It confirmed every previous response-loss, deadline, exact-card,
post-coordinator provision-holder, and nonempty-argv repair. The two remaining
defects were unclaimable partial preparation windows and a final ownership
reproof separated from recursive removal by two `/proc` scans.

The preparation transaction now constructs its 0700 directory at a
token-derived private staging path. An open-FD-bound receipt transaction creates
the 0600 receipt exclusively, validates its UID, mode, link count, device/inode,
and token/root/receipt content while retaining the exact descriptor, and
self-removes that exact incomplete file on ordinary failure. Only a fully
validated receipt-only directory is published to the final root via
`mv -T -n`; publication preserves both recorded inode identities, which are
reproved before the claim becomes cleanup authority.

The outer preparation trap distinguishes four safe states. No directory is a
no-op. An empty staging directory is removed only with `rmdir`. A validated
receipt-only staging or published root is revalidated and removed
non-recursively as receipt then directory. Recursive removal requires the
complete published claim, matching stored root and receipt identities, and
non-receipt content from later preparation. Unknown content, an incomplete or
foreign receipt, both stage and destination existing, or directory substitution
causes preservation rather than guessed cleanup.

The final remote cleanup order is now: child ownership scan, provision lock and
matching-holder absence, nonce-process absence, complete ownership/token/type/
mode/device/inode reproof, then immediately `rm -r -- "$root"` and absence
proof. No `/proc` scan or other remote operation sits between the final identity
proof and recursive removal.

The harness self-test executes local stage-injection fixtures for
`before-root`, `empty-root`, `receipt-open`, `receipt-only`, and
`complete-claim`; each ordinary failure leaves neither staging nor published
root. Separate foreign-content and substituted-root fixtures prove the trap
preserves unknown state. Fixture paths are unique and locally removed after
each run. The simplification pass centralized fixture path custody and retained
the explicit destructive-boundary checks because factoring them would obscure
the exact shell ordering under review.

Fresh non-executing proof passes:

- helper/fault-injection tests and `sh -n` for all seven embedded programs;
- strict standalone harness TypeScript and repository `check-types:core`;
- **8 / 8** static invariants: both new MUST repairs plus all prior repairs;
- write-free Bun bundle with zero diagnostics: 218,576 bytes, SHA-256
  `5cf4dd301c44a8c6fc6d965fee48efd8098426b30ac8d223a3e77b1edb27810e`.

The frozen harness is `/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`2f053b35f075c86e3d9a45ee1c1dc5a8978421be680ccbca17b985d7c8c2b2fe`.
Status is **awaiting another fresh independent 0 MUST / 0 SHOULD review**; the
2/0 report remains historical evidence, not a GO signature. No SSH, remote
command, model call, remote mutation, production/test edit, configuration
access, dependency install, stage, commit, push, install, cutover, or unrelated
`HANDOFF.md` read/write occurred.

## Arc G exact unpublished-stage log repair — awaiting final rereview (2026-08-06, uncommitted)

The second final rereview pinned harness
`2f053b35f075c86e3d9a45ee1c1dc5a8978421be680ccbca17b985d7c8c2b2fe`
and returned **NO-GO — exactly 1 MUST / 0 SHOULD**. The signed report is
`/private/tmp/tend-arc-g-smoke-harness-second-final-review.md`, SHA-256
`f914ee6377f8354edba035ac53ef8112077c73b7f94359b295f505a1f2ccb2fe`.
It accepted the staged/open-FD partial preparation repair, interference
preservation, adjacent final ownership reproof, and every earlier harness
invariant. Its sole remaining finding was missing exact recovery evidence for
an accepted unpublished stage left only by untrappable process or host death.

The minimal repair adds `remoteClaimStage`, locally derived as
`${remoteRoot}.claim-${ownershipToken}`. The helper
self-test proves the path is nonempty and NUL-free and confirms that it exactly
matches the remote prepare shell's `stage="$root.claim-$token"` derivation. The
existing preflight JSON record now includes `remoteClaimStage` before the
prepare call can begin.

This path is logging-only manual-recovery evidence. Static proof confirms it is
never referenced after the prepare call site, and it is not passed to remote
commands, evidence readers, recovery, or cleanup. Cleanup authority remains
exclusively the exact token plus root/receipt type, mode, UID, link count, and
device/inode proofs already reviewed.

Fresh local proof passes:

- the complete helper/fault-injection suite and `sh -n` for all seven embedded
  shell programs;
- strict standalone harness TypeScript and repository `check-types:core`;
- the expanded **9 / 9** static matrix, including exact pre-prepare logging and
  absence of any later authority use;
- write-free Bun bundle with zero diagnostics: 218,928 bytes, SHA-256
  `f2b1d0d626576c863caa47e045b5b16befdc2bb5ee494f1f5a3c01726c3836a2`.

The frozen harness is `/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`066af8d9e78c983fadb821ff0129dca1dc3c07b24e36468be29cd08db6cb2571`.
Status is **awaiting one more fresh independent 0 MUST / 0 SHOULD review**. No
SSH, remote command, model call, remote mutation, cleanup-authority or behavior
change, production/test edit, configuration access, dependency install, stage,
commit, push, install, cutover, or unrelated `HANDOFF.md` read/write occurred.

## Arc G invalid nested daemon-root contract — diagnosed and repaired (2026-08-06, uncommitted)

The third independent review of harness
`066af8d9e78c983fadb821ff0129dca1dc3c07b24e36468be29cd08db6cb2571`
returned **GO — exactly 0 MUST / 0 SHOULD**. Its signed report is
`/private/tmp/tend-arc-g-smoke-harness-third-final-review.md`, SHA-256
`0610d927244cb8d4672c8ca832647aac14594317adfd76d9e668ba3809a6989d`.
That review validated the harness safety model but did not execute it.

The one subsequently authorized attempt logged exact root
`/tmp/tend-arc-g-smoke-b833bc3f9734`, unpublished stage
`/tmp/tend-arc-g-smoke-b833bc3f9734.claim-fed3b35a733e42c2add49f248a6cd338`,
and marker `ARC_G_SMOKE_B833BC3F9734`. Preparation claimed the root and checked
out the pinned repository. During `provision-sync-activate`, the coordinator
emitted `reconnecting` and then `ready`; this was SSH ControlMaster readiness,
not a joined Tend daemon. Each of the three awaited `syncContext` calls resolved
through the coordinator's unavailable-machine behavior, but no client became
routable. The attempt stopped at frozen-harness line 1251 with
`the remote context did not become routable`.

No Tend session id, tmux session, Pi process, model start, or marker draw ever
existed. Finalization ran `coordinator-stop` and `exact-remote-cleanup`;
`cleanupFailures` remained empty and an exact post-check proved the unique root
absent. There was no retry.

Diagnosis goal `019fd919-4ee7-73e3-adc7-d4fe74773989` traced the behavior to
`remoteTendRoot`, which the harness incorrectly derived as
`${remoteRoot}/tend`. Production
`createRemoteDaemonProvisioner` accepts an isolated override only when it
matches one flat `/tmp/tend-[A-Za-z0-9][A-Za-z0-9._-]{0,79}` component. The
nested value is rejected immediately after target preflight, which explains
the reconnecting declaration, swallowed canonical unavailability, resolved
sync calls, and absent client.

The local reproduction
`/private/tmp/tend-arc-g-nested-root-repro.ts`, SHA-256
`10d1569abac5b8cc1d42e0805119bf565df3d643f6a3509b9af7f9624d37393f`,
proved the nested root reached only `uname -s`, `uname -m`, `id -u`, and
`tend-preflight`. It did not reach prepared-directory inspection, lock
acquisition, artifact access, daemon start, forwarding, sync, or activation. A
paired local fake-provisioner characterization proved the flat root advances
past grammar validation to `tend-root-inspect` while artifact readers and
process spawning remain unreachable.

RED pinned four failures on the frozen harness: daemon root was not the
receipt-bound root, cleanup required the old nested relationship, that nested
relationship remained present, and only the production flat-root grammar was
already true. GREEN is the smallest behavioral correction:

- `remoteTendRoot = remoteRoot`;
- cleanup requires `[ "$tend_root" = "$root" ]`;
- helper assertions pin exact equality, the production flat grammar, and
  absence of the old `$root/tend` invariant.

Same-root is deliberately safer than a sibling root. The provisioner accepts
the existing owner-held 0700 directory, and its reserved daemon names do not
collide with the smoke receipt, checkout, Pi session directory, or bounded Pi
output. More importantly, the already reviewed random token and exact
root/receipt device-inode claim cover the daemon runtime, bundle, locks, socket,
contexts, and artifact cache during final cleanup; no second ownership protocol
is needed.

The required simplify review ran three explicit lenses. Reuse found no deeper
existing helper than the production root grammar already characterized.
Quality retained `remoteTendRoot` as an explicit seam instead of inlining it.
Efficiency found no new work or broader scan: the runtime path is simply one
directory shallower. No additional refactor was warranted.

Fresh local verification passes:

- complete helper/fault-injection tests and `sh -n` for all seven embedded
  programs;
- strict standalone harness TypeScript and repository `check-types:core`;
- expanded **10 / 10** static matrix including same-root production grammar and
  cleanup equality plus all nine prior invariants;
- focused production characterization: **92 / 0** tests and 495 expectations
  across machine provisioner, adversarial transaction, and remote coordinator;
- two byte-identical write-free Bun bundles with zero diagnostics: 219,172
  bytes, SHA-256
  `442587ce4d97c87ced338a6cf17c0d98137713e5a7ad9bc19d7f086b926b2924`.

The first focused test run was sandboxed and produced **91 / 1** solely because
the sandbox rejected its temporary local Unix-socket listener with `EPERM`.
The same mock-only suite was rerun with local socket permission and passed
**92 / 0**; neither run used SSH or a remote target.

The frozen repaired harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`f7a8e8c163d7573cb9422aeda883f6b2e91c4196b23853ec5416a37022d76d8c`.
Status is **repair complete, no retry, awaiting fresh independent safety
review**. This repair performed no SSH, remote command, model call, remote
mutation, production/test edit, configuration access, dependency install,
stage, commit, push, install, cutover, or unrelated `HANDOFF.md` read/write.

## Arc G Pi callable/schema contract diagnosis and repair — awaiting independent review (2026-08-06, uncommitted)

The next single authorized attempt used exact root
`/tmp/tend-arc-g-smoke-dcab29c37787`, unpublished claim stage
`/tmp/tend-arc-g-smoke-dcab29c37787.claim-ba0a4ad030674598ae68918ea94766fe`,
and Tend session `sess-30a9d39b-a63b`. The ambient devbox Pi and Luna turn ran;
Pi's exact `agent_end` notification proved completion. Its bounded output
contained only that `agent_end` event, however, and no matching agent card
appeared. The absolute 120-second bound entered the public session-kill path,
then exact cleanup removed the claimed root and unpublished stage. There was no
retry.

Diagnosis proved that argv, tmux, the private shim, Pi CLI, ambient
configuration, and completion signaling were correct. The harness prompt was
not: it used the UI procedure label `sessions.draw` and passed the card itself.
The actual Pi callable is
`tend_sessions_draw_607b0e64d10a83b71b3260246e41b688`; the agent schema is
`{ type: "object", additionalProperties: false, required: ["card"],
properties: { card: {} } }`.

Goal `019fd80a-a8d2-71b0-8530-39658e562339` repaired that harness contract
with strict RED/GREEN TDD, starting from frozen SHA-256
`f7a8e8c163d7573cb9422aeda883f6b2e91c4196b23853ec5416a37022d76d8c`.
RED imported the real `piToolNameFor` and `tendToolInputSchema` helpers and
pinned five failures: missing helper use, missing `card` wrapper, wrong prompt,
missing JSON output mode in the Pi argv, and missing JSON mode in both exact
remote full-argv proofs.

GREEN derives the callable name and agent schema from those production helpers,
derives one `drawInput = { card: { title: marker, tone: "active" } }`, and
constructs exactly:

`Call the <derived-name> tool exactly once now with this exact JSON input:
<JSON>. Do not edit files, run shell commands, or explain.`

The launch now uses `--print --mode json`. Recovery and cleanup receive the
same derived callable and prompt, validate both, and compare the complete argv
including JSON mode. Local `pi --help` confirmed `--mode` accepts `json` and
`--print` is non-interactive without starting a model.

The required simplify pass ran reuse, quality, and efficiency lenses. Reuse
selected the production helpers as the source of truth. Quality retained one
input and one prompt across launch and teardown custody and kept recovery and
cleanup as separate, independently auditable fail-closed shell programs.
Efficiency found no added remote call, process, scan, or retry. No further
refactor was warranted.

Fresh local proof passes:

- helper/fault/interference tests and `sh -n` for all seven embedded programs;
- strict standalone harness TypeScript and repository `check-types:core`;
- the expanded **11 / 11** static matrix, including exact callable/schema,
  wrapped input, prompt, JSON launch mode, and both full-argv proofs alongside
  all earlier root/stage safety contracts;
- focused Pi adapter, schema, source-placement, terminal, and session-host
  tests at **166 / 0** with **492** expectations;
- two byte-identical write-free bundles with zero diagnostics: **236,358
  bytes**, SHA-256
  `f2c2881562896707b50202c0fa67b437bd551677e309537fa5488d5b5ec9aa6b`.

The focused suite's first restricted run was **165 / 1** solely because the
sandbox refused the real tmux test's private local Unix socket. Its identical
local-permission rerun passed completely and used neither SSH nor a remote
target.

The repaired harness is frozen at
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`d3840620018e2f11af2182057ec526823a8e1ed70b739a9b473ec979f4742f20`,
**1,577 lines / 50,902 bytes**. Status is **repair complete, no retry,
awaiting fresh independent safety review**. This repair performed no SSH,
remote command, model call, remote mutation, production/test edit,
configuration access, dependency install, stage, commit, push, install,
cutover, or unrelated `HANDOFF.md` read/write.

## Arc G frozen-smoke permission review stop — awaiting explicit approval (2026-08-06, uncommitted)

The independent Pi-contract review passed every local pin against frozen
harness SHA-256
`d3840620018e2f11af2182057ec526823a8e1ed70b739a9b473ec979f4742f20`.
The signed report is
`/private/tmp/tend-arc-g-smoke-harness-pi-contract-final-review.md`, SHA-256
`642589d101075fc979783e2260c7614eccd57b98b05beeb982f59d9432524f8c`.
Two write-free builds remained byte-identical at **236,358 bytes**, SHA-256
`f2c2881562896707b50202c0fa67b437bd551677e309537fa5488d5b5ec9aa6b`.
The exact eight-path diff before this chronology-only update was
`75cbc816ad15ad19783a2c0b098289c590c3eb0226febad3e606d9886140c77c`;
HEAD was `2b6275ff2cad987e4bda3084aa3557fd7236335f`, the index was empty, and the
same eight tracked paths were modified.

The smoke did not start. Its `require_escalated` request was rejected before
`CreateProcess` because a fresh explicit user message must approve the exact
`dev-brian` SSH smoke together with its receipt-bound cleanup. Consequently no
SSH or remote command ran and no remote root, session, Pi process, model turn,
marker, or cleanup identity existed. The authorized attempt was not consumed;
there was no workaround or retry. Status is **awaiting explicit approval for
that exact smoke and cleanup**. This checkpoint changed only issue 18 and this
progress chronology; it did not change the frozen harness, source, tests,
index, or remote state and did not read or touch `HANDOFF.md`.

## Arc G credential-publication race repair — final independent gate clean (2026-08-06, uncommitted)

The subsequently approved single attempt used exact root
`/tmp/tend-arc-g-smoke-1b45a505776a`, marker
`ARC_G_SMOKE_1B45A505776A`, Tend session `sess-d1248b03-6618`, ambient Pi with
`gpt-5.6-luna`, and thinking off. Its exact requested call was
`tend_sessions_draw_607b0e64d10a83b71b3260246e41b688` with
`{"card":{"title":"ARC_G_SMOKE_1B45A505776A","tone":"active"}}`.
Pi instead attempted ambient `mcp`, which returned `tool_not_found`; neither the
exact marker nor a matching agent card appeared. Public session kill and the
receipt-bound exact cleanup both succeeded, and the unique root was proved
absent. The attempt was not retried.

Five controlled spawn/revive reproductions proved the missing callable was a
Tend credential-publication race. SessionHost injected a new token into the
terminal launch before the corresponding session was durable. Pi's immediate,
one-shot `session_start` discovery therefore received invalid credential and
did not retry after the session record appeared.

Strict RED/GREEN repair introduced a discovery-only pending identity plus an
always-resolving publication barrier. Spawn and revive register it before
terminal handoff. Exact plain `tools {}` may read through it; nonempty or
malformed tools input, direct mutations, and all valid invocation/retain/
acknowledge envelopes wait, then re-resolve the durable state. A failed
publication uses the existing invalid-credential response and leaves no
invocation or retention residue. The registry and settlement capability never
enter serialization, snapshots, procedure callers, or the public wire.

The shutdown review found and repaired two additional races. Result-phase and
committing credentials now have an explicit checked handoff. Stop settles only
result-phase entries; committing entries stay blocked until the writer has
persisted and installed `current`, or until its failure catch settles them. If
a terminal result tries to cross after stop already removed its result entry,
the strict transition refuses and retires the orphan rather than publishing a
credential whose barrier already resolved. Deterministic gates cover the
ordinary result retirement, a held durable commit with an admitted mutation,
and the precise in-flight-poll window between credential settlement and owned
retirement.

The required simplification pass extracted one shared spawn/revive terminal
start path, kept discovery and invocation authorization separate to preserve
their different authority/replay ordering, and replaced every new negative
10-ms timing assertion with direct pending-resolver observation. The final
no-edit independent rereview returned **Phase 1: 0 MUST / 0 SHOULD** and
**Phase 2: 0 MUST / 0 SHOULD** under goal
`019fd965-ef86-7830-925d-bf0f493b9740`.

Final verification from the frozen bytes:

- focused SessionHost publication/failure: **4 / 0**, 21 expectations;
- focused daemon starting authorization/shutdown: **10 / 0**, 36 expectations;
- affected/adjacent eight-suite matrix: **236 / 0**, 1,405 expectations;
- full core, UI, and examples TypeScript: pass;
- generated sidecar artifact gate: **6 / 0**, 13 expectations;
- two byte-identical sidecar builds: native daemon **60,100,080 bytes**, SHA-256
  `71aa6a4529071567a323b224b7650ed93d16e0548cc1baf1dee18b15411cbdba`;
  compressed Linux runtime **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
  Linux daemon bundle **217,876 bytes**, SHA-256
  `bc45a8be0442eb689e651a8a987cc72e3e42d2066d250463ae6bc3a0dfb7f8fa`.

Status: **repair complete and independently clean; awaiting fresh explicit
approval for any post-repair real smoke**. After the authorized attempt's exact
cleanup, no SSH, remote command, model call, remote mutation, configuration
access, dependency install, stage, commit, push, installation, cutover, or
unrelated `HANDOFF.md` read/write action occurred.

## Arc G post-repair smoke and diagnostic harness — awaiting review/approval (2026-08-06, uncommitted)

Brian authorized one post-repair attempt. Exact root
`/tmp/tend-arc-g-smoke-c698c7d60498`, claim stage
`/tmp/tend-arc-g-smoke-c698c7d60498.claim-fe7ef0fd7d854efea8a2813757acf1b0`,
marker `ARC_G_SMOKE_C698C7D60498`, and Tend session `sess-9329b4d6-c821`
reached a ready provisioned devbox context and admitted ambient Pi with
`gpt-5.6-luna`, thinking off. The model attempted ambient `mcp` with the exact
hashed Tend draw name/input, received `tool_not_found`, and produced no exact
agent card before the 120-second deadline. Public session kill and exact
receipt-bound cleanup completed without a cleanup failure. There was no retry.

The `mcp` miss alone cannot distinguish unavailable native registration from
model misselection because that meta-tool searches MCP tools, not Pi's complete
native registry. A model-free local probe then ran real Pi 0.65.2 with the exact
Tend extension and a fake Unix-socket daemon. It observed the canvas stream and
authenticated `POST /v1/rpc/tools`, then found the hashed draw in both
`getAllTools()` and `getActiveTools()`. Current source/artifact bytes,
materialization, shim injection, TypeScript loading, argv order, schema
conversion, registration, and activation are therefore proven locally.

Pi catches `session_start` errors and continues into the model, while print
mode writes the diagnostic near the beginning of stderr. The old evidence path
kept only the final 16 KiB, so absence of an extension error in that tail was
not evidence. The local-only diagnostic harness now records the resolved shim,
underlying Pi version, and a private post-Tend probe's filtered Tend names from
`getAllTools()` and `getActiveTools()` immediately after Tend's
`session_start` handler and again before agent start. On failure it preserves
the complete output up to 48 KiB, otherwise a bounded 24 KiB head and tail. The
probe contains no credential and exists only in the receipt-owned temporary
root covered by exact cleanup.

Harness SHA-256 is
`45635c1f8110f3aec1481adff050886241742c69af422d39c6842a21015d999d`
(**1,732 lines / 56,283 bytes**). Helper/fault/probe-install tests and all eight
embedded
`sh -n` checks pass; standalone strict TypeScript and write-free Bun bundling
pass. The exact-SHA simplification rereview is clean, including a live
49,152-byte growth-bound check. The independent adversarial review returned
**0 MUST / 0 SHOULD** and confirmed exactly one model spawn with no retry.
Status: **no further remote or model attempt; awaiting fresh explicit smoke
approval**. Diagnosis did not alter production interfaces,
source, tests, configuration/auth, install/cutover, index, commit, push, or the
unrelated `HANDOFF.md`.

## Arc G decisive Terra smoke — tmux PATH overwrite RED (2026-08-06, uncommitted)

The one approved diagnostic attempt used exact root
`/tmp/tend-arc-g-smoke-41f7bf484be2`, claim stage
`/tmp/tend-arc-g-smoke-41f7bf484be2.claim-cb294c879ad445d4bd201c73b1c42e4d`,
marker `ARC_G_SMOKE_41F7BF484BE2`, Tend session `sess-d8d8e259-7290`, ambient
Pi **0.80.3**, `gpt-5.6-terra`, and thinking `medium`. The resolved executable
inside the authored shell was `/home/brian_theoai_ai/.npm-global/bin/pi`, not
the materialized Tend shim. The diagnostic probe itself loaded explicitly, but
its post-Tend and pre-agent snapshots both found no Tend names in either
`getAllTools()` or `getActiveTools()`. Terra then attempted ambient `mcp`; the
marker was not drawn. There was exactly one model session and no retry.

This falsifies model selection as the root cause and closes the production
boundary. Source plus deployed bundle show materialization, daemon-sidecar
wiring, SessionHost overlay precedence, spawn/revive use, and tmux `-e`
serialization are correct. The tmux adapter omits `new-session -E`; tmux may
therefore reapply `update-environment` from its client and overwrite the
authoritative PATH after Tend supplied it.

The behavior-first real-tmux RED uses a unique private server, configures
`update-environment=PATH`, gives the client and launch distinct PATH values,
passes `PATH` and `TEND_PI_PARENT_PATH` through the production adapter, and
reads the initial pane's environment. All setup and argv assertions pass. The
final assertion receives `/opt/homebrew/bin` instead of
`/tend/program-adapters:/agent/bin`; `/agent/bin` survives, isolating the
overwrite to PATH. No production repair has been written pending the required
TDD fix choice.

The harness's first exact cleanup stopped before daemon teardown while the
killed Pi process was still exiting. Read-only inspection proved the receipt,
root/receipt inode identities, absent tmux session, and exact remaining daemon
lock/PID/UID/executable/argv. A receipt-bound cleanup then terminated only that
daemon and removed only the exact root; a final read-only check proved absence.
Temporary inspection/cleanup scripts were removed. No retry, configuration or
auth access, installation, cutover, stage, commit, push, or unrelated
`HANDOFF.md` action occurred.

## Arc G tmux repair hypothesis — `-E` falsified (2026-08-06, uncommitted)

Brian approved the minimal `tmux new-session -E` hypothesis. The real-tmux
regression was rerun once against local tmux **3.6a**. It remained RED: the
initial pane received `/opt/homebrew/bin` instead of the explicit
`/tend/program-adapters:/agent/bin`, while `TEND_PI_PARENT_PATH=/agent/bin`
still survived.

An isolated check separated tmux's session state from the initial pane. With
`new-session -E -e PATH=/launch -e TEND_PI_PARENT_PATH=/parent`, tmux reports
the new session's stored PATH as `/launch`, but the already-created initial
pane reports the client PATH. Thus `-E` and `-e` work as documented, but tmux
3.6a applies the new-session environment after it spawns that first pane. The
one-flag production edit and its argv-order assertion were reverted; the
behavior-first RED remains. No artifacts or smoke were run on the failed
hypothesis.

Brian approved reusing Tend's existing owner-private environment wrapper for
tmux. Status: **implementation in progress from the verified RED**. The gate
order is real-tmux behavior and adjacent tests, simplification/adversarial
review, deterministic artifacts, complete tmux smoke, then the equivalent
zellij smoke. No production interface, configuration/auth, remote state,
installation, cutover, index, commit, push, or unrelated `HANDOFF.md` action
has changed at this checkpoint.

## Arc G tmux private-wrapper repair — implementation green (2026-08-07, uncommitted)

The approved repair now reuses one terminal-neutral, owner-private launch
wrapper from both shipped adapters while retaining terminal-specific custody
directories. tmux no longer serializes launch environment names or values with
`-e`; its initial pane receives only the wrapper path followed by the authored
executable and arguments. Empty-environment launches remain direct.

The shared custody seam now rejects escaping wrapper identities and validates
an absolute owner-held 0700 directory plus an owner-held, single-link, exact
0700 regular file created with `O_EXCL|O_NOFOLLOW`, `fchmod`, `fstat`, and
`fsync`. Thrown and nonzero tmux creation attempt exact session cleanup;
accepted wrappers are removed only after exact absence is proven and remain if
the session still lives or absence verification fails. Credential values are
absent from tmux create argv and stored session metadata.

Independent green evidence:

- real tmux 3.6a PATH/metadata regression: **1 / 0**, 14 expectations;
- full terminal adapter suite: **48 / 0**, 144 expectations;
- dependent SessionHost, adapter-source, and Pi-extension matrix: **109 / 0**,
  379 expectations;
- core TypeScript and `git diff --check`: pass.

Status: **implementation green; post-implementation simplification and
adversarial review in progress**. No artifact build, remote smoke, model call,
configuration/auth access, installation, cutover, index, commit, push, or
unrelated `HANDOFF.md` action occurred.

## Arc G tmux wrapper review and deterministic artifacts (2026-08-07, uncommitted)

The corrected implementation received final independent approval at **0 MUST /
0 correctness SHOULD** after preserving idempotent absent-kill semantics for
unsafe external IDs and making the real tmux probe publish its completed output
atomically. A final test-only simplification then table-drove duplicate create
failures and strengthened exact cleanup error/target assertions, reducing the
test file by 18 lines; its independent delta review returned **0 MUST / 0
SHOULD**. The reviewer also ran the complete repository suite: **1,168 / 0**,
5,003 expectations across 70 files. Full core, UI, and example types pass.

Two consecutive sidecar builds are byte-identical:

- native daemon: **60,100,080 bytes**, SHA-256
  `9d8ea9fbe26b283f99df857bf40da744d6a16e188f9d9392b9e16285a0b128f0`;
- compressed Linux runtime: **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: **218,533 bytes**, SHA-256
  `780fead2d01d910896e5524c4d38a3ccef211787edb41c1166352d10bd99a1b1`.

The generated artifact gate is **6 / 0**, 13 expectations, and the exact Linux
bundle contains the tmux private-wrapper implementation. Status: **artifact
gate complete; preparing the one authorized complete tmux smoke before any
zellij adaptation or run**. No remote action, model call, configuration/auth
access, installation, cutover, index, commit, push, or unrelated `HANDOFF.md`
action occurred during build/review.

## Arc G tmux product smoke green; cleanup drain RED (2026-08-07, uncommitted)

One reviewed tmux attempt used exact root
`/tmp/tend-arc-g-smoke-75f2125c507b`, claim stage
`/tmp/tend-arc-g-smoke-75f2125c507b.claim-791526f1e850460fba3871194ff460ba`,
marker `ARC_G_SMOKE_75F2125C507B`, Tend session `sess-6b08fdc0-6061`, and
tmux session `tend-ff7142ba-f752`. Against the michiadas checkout and ambient
devbox Pi, `gpt-5.6-terra` with medium thinking called the registered Tend tool
and the exact agent card appeared at merged revision 4. This proves the rebuilt
wrapper repair restores the real Pi shim/tool flow through tmux.

The harness then exited 1 only in final cleanup. Public session kill had
removed the exact tmux session and its wrapper, but a nonce-bearing process
outlived the cleanup script's 10-second drain, so the script stopped before
daemon teardown. There was no smoke or model retry. Receipt-validated read-only
inspection later proved exact root/receipt identities `66305:558123` and
`66305:558125`, uid `2077308452`, absent tmux/wrapper/provision lock, zero nonce
processes, no foreign ownership, and the sole exact daemon PID 237259 with its
expected executable/argv.

A one-off, mode-0600, exact-receipt cleanup was hardened through review to fail
closed on tmux/find/mount/path ambiguity. After a **0 MUST / 0 SHOULD** exact-SHA
approval, it terminated only that daemon and removed only the receipt-owned
root; a final read-only check reported `root=absent`. Both token-bearing local
recovery programs and their empty SSH runtime directories were removed. A
later second review raised stronger pidfd/quarantine requirements after the
successful cleanup; no replacement was executed. Those suggestions are being
triaged against Tend's existing same-UID trust boundary before future harness
runs.

Status: **tmux product behavior green, harness result not yet accepted as fully
green**. The next step is a test-first increase of the bounded nonce drain and
its client timeout, followed by review and a fresh tmux attempt. Zellij remains
blocked until that complete tmux harness exits cleanly. No configuration/auth
access, installation, cutover, index, commit, push, or unrelated `HANDOFF.md`
action occurred.

## Arc G tmux cleanup-drain repair — local GREEN (2026-08-07, uncommitted)

The smoke harness cleanup bound was repaired test-first without another remote
or model attempt. The RED proved that the former nonce/session drain was 10
seconds instead of the required 30 seconds. The final harness now derives its
limits from named constants: 30 seconds for the nonce/session drain, 3 seconds
for daemon TERM, 1 second for daemon KILL, and 5 seconds for the socket, for an
exact 39-second worst-case scripted wait. Its cleanup SSH timeout is now 60
seconds and is asserted to exceed that bound.

The harness remains a single `sessions.spawn` invocation with no model retry,
using the later-approved `gpt-5.6-terra` model at medium thinking through the
ambient devbox Pi installation. Its helper/self-test suite, all eight embedded
shell syntax checks, and strict standalone TypeScript check pass. Exact local
custody is uid 501, mode 0644, nlink 1, 57,560 bytes, SHA-256
`22731f38b007f3c2c05a469fe0136939840cac7fd9902fe69604bbbb37aef331`.

Independent exact-hash review returned **0 MUST / 0 SHOULD**. It reconfirmed
the timing dataflow, response-loss recovery without a retry, exactly one model
spawn, all local checks, and unchanged hash/custody. PID reuse and path
quarantine were classified as optional hardening against another trusted
same-UID actor rather than requirements inside the established trust boundary.

Status: **local repair and review green; one fresh tmux proof is next**. Atomic
path quarantine was assessed but not added: it
would require rebasing and revalidating every receipt/provision path and lacks
a local behavioral cleanup fixture. Zellij remains blocked on a completely
green tmux harness result. No remote/model run, configuration/auth access,
installation, cutover, index, commit, push, or unrelated `HANDOFF.md` action
occurred during this repair.

## Arc G fresh tmux proof — blocked before admission (2026-08-07, uncommitted)

The independently approved harness was launched once at exact SHA-256
`22731f38b007f3c2c05a469fe0136939840cac7fd9902fe69604bbbb37aef331`.
It generated local candidate root `/tmp/tend-arc-g-smoke-2fa226306ebc` and
claim stage
`/tmp/tend-arc-g-smoke-2fa226306ebc.claim-3772128034f44ce18fd5f8a654765ec1`,
then failed in the first SSH preflight with `machine ... is unreachable`.

A separate read-only BatchMode SSH check exposed the transport cause: gcloud's
IAP tunnel could not refresh the current auth token non-interactively and asks
for `gcloud auth login`. No SSH connection was established, so neither remote
candidate path could have been created and Pi/model admission did not occur.
This is not a tmux product or harness result and consumed no model retry.

Status: **blocked on Brian refreshing local gcloud authentication**. After that
external prerequisite, the same reviewed harness may perform its one admitted
tmux proof; zellij remains gated on a fully green result. Tend config/auth was
not read or changed, and no installation, cutover, index, commit, push, or
unrelated `HANDOFF.md` action occurred.

The first reported refresh did not change the transport result. Read-only
inspection confirms the SSH alias invokes gcloud IAP for project
`theoai-devservers`, while the active local gcloud identity is
`brian@theoai.ai`. Because ordinary `gcloud auth login` may reuse a stored
credential, gcloud's own help requires `--force` to fetch a new credential and
rerun the web authorization flow. The harness remains unadmitted and unchanged;
the next prerequisite is a forced refresh of that exact account.

## Arc G fresh tmux proof — pre-model provisioning failure recovered (2026-08-07, uncommitted)

After a forced refresh of `brian@theoai.ai`, the IAP preflight passed and the
unchanged reviewed harness (SHA-256
`22731f38b007f3c2c05a469fe0136939840cac7fd9902fe69604bbbb37aef331`)
started one fresh attempt at root `/tmp/tend-arc-g-smoke-2af29e75204a`.
The SSH ControlMaster reached `ready`, but three settled context-sync calls
never produced a routable client. Execution stopped before
`modelWasAdmitted = true` and before the sole `sessions.spawn`, so no Pi/model
request or retry occurred. The harness's final exact cleanup also exited 1.

The exact root was preserved while a mode-0600, digest-authorized, read-only
probe was developed through three independent safety reviews. Its final exact
SHA-256 `edcfbc76e64ef8ff47d9345efac2c4ab6b2e534a8b5dda613c7f450058db9ed5`
received **0 MUST / 0 SHOULD** and then exited 0. Evidence proved root/receipt
identities `66305:1172571` and `66305:1172573`, uid `2077308452`, no foreign
owner, no provision lock/owner, no active or staged artifacts, no socket or
daemon lock, no tmux server/session, no wrapper file, and zero exact Pi,
session, prompt, root, socket, or context processes. Only the prepared
michiadas checkout, empty Pi-session directory, registry probe, and receipt
remained.

This rules out a persistent daemon, artifact, endpoint, tmux, model, or custody
failure. Source tracing shows `machine.daemon()` / `provisioner.ensure()` never
returned; the coordinator then downgraded the top-level machine-unreachable
message to ordinary reconnecting even when a multi-cause `AggregateError`
could carry a secondary lock-release failure. The cleanup evidence is most
consistent with a narrow transient race: the exact provision holder had
already unlinked `provision.lock` and `provision.owner-*` but had not exited,
so immediate cleanup's holder-absence check failed and later inspection saw a
clean process/filesystem state.

A separate exact-root cleanup was hardened through destructive review to pin
the literal root and dev:inode receipt, keep raw authority out of argv, reject
foreign ownership and all root/descendant mountpoints (including same-device
bind mounts), and require the exact empty pre-provision shape. Final SHA-256
`de9a4284d639c1495cf1c732ebb8bd36fad4be23e65b0f44bebbc3a336aace10`
received **0 MUST / 0 SHOULD**, returned `cleaned=66305:1172571`, and a final
read-only SSH check proved the root absent. Both local token-bearing programs
and all of their SSH runtime directories were deleted.

Status: **remote recovery complete; two separate test-first fixes required
before another smoke**. First, multi-cause provisioning errors must remain
observable while plain machine-unreachable stays reconnecting, without adding
a coordinator retry loop. Second, exact post-unlink provision holders must be
drained within a bound and cleanup must emit secret-free phase diagnostics;
the cleanup SSH timeout must continue to exceed all bounded waits. Zellij
remains gated on a fully green tmux result. No configuration/auth content was
read or changed by Tend, and no installation, cutover, index, commit, push, or
unrelated `HANDOFF.md` action occurred.

## Arc G routing-classification repair — reviewed GREEN (2026-08-07, uncommitted)

The first of those fixes is complete through RED, GREEN, simplification, and
independent review. The RED made `machine.daemon()` throw the exact
`AggregateError([machineUnavailable, releaseFailure], machineUnavailable.message)`
shape and proved the current coordinator incorrectly resolved it as ordinary
reconnecting. The regression now requires rejection with the identical
aggregate object, an undefined client, and zero downstream host RPCs; its fake
daemon would return a usable client on a second call, so it also proves no
hidden coordinator retry was introduced.

Production changes only the existing exact-message classifier: an
`AggregateError` is no longer treated as plain machine-unreachable. Ordinary
`Error` with the centralized unreachable message retains the existing merged
canvas reconnecting behavior and Context Hosting remains the retry owner. The
focused regression is **1 / 0**, the full remote-context suite is **42 / 0**
with 205 expectations, core TypeScript and targeted diff checks pass, and
independent correctness plus simplification review returned **0 MUST / 0
SHOULD** in both phases.

Status: **routing arc complete; post-unlink provision-holder drain and cleanup
diagnostic arc next**. No public interface, harness execution, remote/model
state, artifact, configuration/auth, installation, cutover, index, commit,
push, or unrelated `HANDOFF.md` action occurred.

## Arc G provision-holder drain and cleanup diagnostics — reviewed GREEN (2026-08-07, uncommitted)

The second pre-smoke fix is complete through two RED/GREEN cycles,
simplification, test-quality repair, mutation proof, and final independent
rereview. Production's exact stop script still requires the original lock,
candidate hardlink, token, PID, UID, and byte-exact holder argv before TERM.
After TERM, its bounded 2-second grace and 1-second KILL windows now poll only
that fixed holder identity. The holder may therefore unlink both lock paths in
its trap without Tend reporting release before the process actually exits;
same-PID changed argv and successor/unrelated same-UID work do not match and
are neither awaited nor signalled.

The first regression was rejected because it waited only when a fake detected
the literal implementation string. The final test executes the emitted STOP
shell itself. Its `pathless-live` holder unlinks the lock and owner on TERM,
then enters a deterministic fake-sleep barrier while its exact fake `/proc`
identity remains. The test proves the shell is still running with paths absent,
removes only that identity, releases the barrier, and requires exit 0 with TERM
only and no KILL. Mutating the grace predicate back to path ownership skips the
barrier and reproduces the RED. The existing actual-shell ambiguity,
same-PID-changed-argv, KILL, and successor tests remain green.

The smoke harness now shares three exact emitted fragments between production
cleanup and its safe local fixtures: the failure trap, the provision-holder
drain, and the success epilogue. Five behavioral cases prove provision-path
presence and scan errors fail closed, a one-poll pathless holder drains to
success, a holder beyond 50 × 100ms preserves the root with exact secret-free
`cleanup-stage=provision-drain`, and success disables the trap while retaining
exact `cleaned=<identity>` stdout. The conservative process predicate was
renamed `provision_holder_marker_exists` and documented as a block-only guard;
it never authorizes a signal or deletion. Total bounded cleanup waits are now
44 seconds under the existing 60-second SSH timeout.

Final evidence: focused emitted-shell **1 / 0**; full relevant provisioner
suites **51 / 0**; harness self-tests green across four reviewer runs; exactly
eight embedded shell programs pass `sh -n`; strict harness TypeScript, core
types, and scoped diff checks pass; exactly one `sessions.spawn` remains.
Final harness SHA-256 is
`eab8d895c20bac434750164d05d99bfd3c59d8abf096a573454ff1b15144f818`
(uid 501, mode 0644, nlink 1, 63,255 bytes). Independent final review returned
**0 MUST / 0 SHOULD** for correctness and simplification.

Status: **both pre-smoke fixes reviewed green; deterministic artifact rebuild
next**. No remote/model execution, configuration/auth, installation, cutover,
index, commit, push, or unrelated `HANDOFF.md` action occurred in this arc.

## Arc G post-fix artifacts and complete pre-smoke gates — GREEN (2026-08-07, uncommitted)

Two approved sidecar builds after the routing and holder-drain fixes are
byte-identical:

- native daemon: **60,100,080 bytes**, SHA-256
  `f062e73ff39cef691d9bcd1dee08aba2fdebf0ac04de8038b73b9142d835fe3d`;
- compressed Linux runtime: **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: **218,553 bytes**, SHA-256
  `d3b27a28d174e25626adc315f759c95428418fcff8dad93240d0e2750239976d`.

The Linux bundle contains the fail-closed `AggregateError` classification,
both post-signal `holder_is_exact` loops with no post-signal ownership loop,
and the tmux private namespace plus owner-held, substitution-resistant wrapper.
Focused artifact/materializer tests are **14 / 0**.

Independent pre-smoke gates returned **0 MUST / 0 SHOULD** in correctness and
simplification. The complete repository suite is **1,169 / 0** with 5,002
expectations across 70 files after granting only local Unix/tmux test-socket
permission; core, UI, and example type targets pass. Harness self-tests,
exactly eight embedded `sh -n` checks, strict standalone TypeScript, full diff
check, and empty-index checks pass. The harness remains exact SHA-256
`eab8d895c20bac434750164d05d99bfd3c59d8abf096a573454ff1b15144f818`,
one `sessions.spawn`, no retry, `gpt-5.6-terra` at medium thinking, michiadas
checkout, ambient devbox Pi, and 44 seconds of bounded waits below its 60-second
cleanup SSH timeout.

Status: **all local and artifact gates green; one fresh tmux smoke is next**.
No remote/model execution, configuration/auth, installation, cutover, index,
commit, push, or unrelated `HANDOFF.md` action occurred during these gates.

## Arc G fresh tmux smoke b200 — pre-model failure recovered (2026-08-07)

The next fresh tmux smoke used the reviewed harness at SHA-256
`eab8d895c20bac434750164d05d99bfd3c59d8abf096a573454ff1b15144f818`
against the michiadas checkout with ambient devbox Pi and `gpt-5.6-terra` at
medium thinking. Guard preparation succeeded and the independent SSH master
became ready, but three sequential context sync attempts each returned normal
reconnecting state without publishing a daemon client. The harness stopped
before model admission and its sole `sessions.spawn`; cleanup then preserved
the exact root with secret-free `cleanup-stage=preflight`.

An independently reviewed, receipt-bound read-only probe at exact SHA-256
`e0059dc43ef53cd499779bff6676441a50f4b280eb589fd5f12d4c654093ecb1`
returned **0 MUST / 0 SHOULD** before execution. It proved root identity
`66305:1048901`, receipt identity `66305:1173067`, expected uid ownership and
top-level smoke shape, zero provision owners with no lock, no daemon socket,
lock, active generation, or artifact cache, zero matching processes, no tmux
server/session, and an empty owner-private wrapper directory. This rules out
every path after daemon-client publication and shows the earlier cleanup error
was a timing false negative: provision paths were still present at its
immediate preflight gate but quiesced later.

An exact recovery program at SHA-256
`ed56fcf841f95c1747d44dc12455d459b021b667ab4e1fb1abf48536a818e676`
also received **0 MUST / 0 SHOULD**. It re-proved the fixed root/receipt inode
identities, digest authority, foreign-owner and descendant-mount absence,
expected shape, and absent provision/daemon/process/tmux state twice before a
one-filesystem deletion. It returned `cleaned=66305:1048901` only after proving
the root absent. Both one-off local programs, the inspector's raw receipt
authority, and all minted inspection/cleanup SSH runtime directories were then
deleted and independently checked absent.

Status: **remote and local recovery complete; no model call occurred**. No
configuration/auth content, installation, cutover, index, commit, push, or
unrelated `HANDOFF.md` action occurred.

## Arc G acquisition quiescence and smoke diagnostics — local GREEN, review pending (2026-08-07, uncommitted)

Two behavior-first RED/GREEN repairs now target the b200 evidence. The harness
RED represented provision paths that disappear after one poll: the prior
cleanup failed immediately at `preflight` with zero sleeps. The shared cleanup
fragment now waits for the complete provision state—lock, owner paths, and
conservative holder marker—to quiesce within the existing 50 × 100ms bound.
The executable fixtures prove transient paths succeed after one sleep,
persistent paths preserve the root after exactly 50 sleeps, scan failure exits
immediately without deletion, a pathless holder drains, and success disables
the failure trap. An obsolete regex that asserted the old marker-only loop was
replaced by behavior coverage plus a single exact-fragment inclusion check.

The product RED makes an unretained SSH holder publish its exact remote lock
only after the local child has exited and after the first post-retirement
inspection already observed `missing`. Previously that first failure left its
own token behind and a following `ensure()` was poisoned as `busy`. Acquisition
now reuses the exact normal release protocol and requires a complete bounded
post-retirement publication window before accepting `missing`; a late `mine`
state is exact-stopped/recovered, successor `busy` remains untouched, and a
primary acquisition error plus release error retains aggregate ordering. The
regression requires no artifact command or forward on the failed attempt, a
successful following ensure, absent owned token, and exactly one forward.

Review then exposed a second edge: lock paths can be absent while the exact
same-UID holder process remains alive. The release grace now combines
lock-state inspection with a byte-exact `/proc` argv proof for the same root,
lock, UID, token, and holder program. This scan runs behind `missing`, `busy`,
and `stale` visible state without signalling a concurrent owner. A surviving
exact pathless holder fails closed after the bound without artifact mutation.
One regression executes the emitted inspection shell against a fake `/proc`,
proves the exact argv is `present`, mutates it, and proves the result becomes
`missing`; another went RED with zero scans behind `busy`, then GREEN with all
50 while preserving the concurrent owner. Transaction and release failure
capture now uses explicit records, so even a thrown `undefined` remains
observable alone and first in an aggregate with a cleanup failure. Acquisition
coverage also proves exact-`undefined` rejection, successful same-provisioner
retry, and ordered `[undefined, cleanup]` when release fails.

The harness additionally wraps only a narrow allowlist of discriminating
provision phase labels. It recognizes those labels inside the raw SSH runner's
single shell-quoted remote-command argument, emits monotonic start/end time plus
exit code or a bounded error class, and never emits argv, stdin, shell source,
receipt token, prompt, or arbitrary phase text. Trace emission is best-effort:
a throwing emitter cannot change run results, thrown values, child exit, or
signal forwarding. Self-tests use the production raw-runner argv shape, include
negative suffix/unlisted cases, and prove sensitive arguments and error
subclass names cannot enter serialized records. Poisoned constructors and a
revoked Proxy also prove error classification cannot replace the underlying
transport rejection; the latter is caught and compared by strict identity
without assertion-library introspection.

Cleanup's conservative holder marker is now a tri-state scan: `present`,
`absent`, or error. `/proc` read or search failures propagate to immediate
fail-closed cleanup instead of being collapsed into absence. The smoke harness
also records primary failures explicitly, preserving a thrown `undefined`
alone and ahead of cleanup failure.

Current evidence: provisioner suites **56 / 0** with 326 expectations after
granting their local Unix-socket fixture permission; the adversarial subset is
**40 / 0** with 255 expectations; core TypeScript passes; harness helper,
fault-injection, cleanup, trace-redaction, thrown-value, and eight embedded
shell syntax self-tests pass; strict standalone harness TypeScript and diff
checks pass. Current harness SHA-256 is
`a1824717e29be394f90816939211107e0d0f128fbc96862cc1f937c2528d7351`
(uid 501, mode 0644, nlink 1, 72,960 bytes). Fresh independent correctness and
simplification delta reviews both returned **0 MUST / 0 SHOULD**; the latter
also returned **0 NICE**. No remote/model execution occurred after recovery.

## Arc G post-quiescence artifact rebuild — deterministic GREEN (2026-08-07, uncommitted)

After both final independent delta reviews returned **0 MUST / 0 SHOULD**, two
fresh approved `build:sidecar` runs produced byte-identical artifacts:

- native daemon: **60,100,080 bytes**, SHA-256
  `e36f184579479a56bce20be3a231a0530a7742f5e15de99c529acc3fe2bfbef1`;
- compressed Linux runtime: **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: **219,696 bytes**, SHA-256
  `e9b3dcbce68e999ca935b5ca1244311525f73bba2ef69f6d57d42f795711938d`.

The runtime remains unchanged because this repair affects only daemon source.
The rebuilt Linux bundle contains the exact holder-inspection and lock-stop
labels plus the thrown-value aggregation fallback. Artifact, daemon-startup,
and program-adapter materialization tests pass **27 / 0** with 113
expectations. The first restricted build attempt was denied only at Bun's
atomic executable rename; the identical approved build ran twice successfully.
`git diff --check` remains clean and the index remains empty.

Status: **review and artifact gates green; fresh tmux smoke next**. No remote or
model execution occurred during this checkpoint. No configuration/auth,
installation, cutover, stage, commit, push, or unrelated `HANDOFF.md` action
occurred.

## Arc G fresh tmux smoke d2fff — functional GREEN, cleanup diagnosis pending (2026-08-07)

The reviewed harness at SHA-256
`a1824717e29be394f90816939211107e0d0f128fbc96862cc1f937c2528d7351`
ran once against clean GitHub `michiadas/main` at exact commit
`00d531c4438b2362048105300831ce47ee39b31b`, independently confirmed by a
read-only remote-ref lookup. It used ambient devbox Pi with exactly one
`gpt-5.6-terra` medium-thinking session through the private tmux namespace.

The complete functional flow passed: connection reached ready; provisioning
installed and started the rebuilt daemon; Tend published the client; the sole
agent session invoked the exact hashed draw tool; the expected active card
`ARC_G_SMOKE_D2FFF113B4ED` appeared in merged revision 4; public
`sessions.kill` removed the session; and coordinator stop completed. The exact
session was `sess-51a39c51-849a` in tmux `tend-085f67ba-1fbd`.

Final exact cleanup refused at secret-free `cleanup-stage=preflight`, so the
owned root `/tmp/tend-arc-g-smoke-d2fff113b4ed` was preserved. There is no
functional/model retry. The first read-only probe draft at SHA-256
`13f41af30caabe1f34411f506cd821225e70fdfde74762a69214060c841ad92e`
received six MUST findings and was never executed. Its final replacement uses
Tend's SSH serializer, never reads receipt contents, checks only no-follow
metadata, exact process/tmux scope, tri-state scans, no raw names or transport
output, and a bounded locally reconstructed output schema. After the complete
review/repair sequence, both independent reviewers returned **0 MUST / 0
SHOULD / 0 NICE** on exact SHA-256
`d73f53641645048259cf4929db993a0985952cea4ee7b1c8c3db78ac0a74b692`
(13,333 bytes).

The one approved probe execution proved root identity `66305:1173094`, current
uid `2077308452`, mode 0700, and matching ownership; receipt identity
`66305:1173095`, regular-file metadata uid 2077308452/mode 0600/nlink 1;
absent provision lock and owner; absent holder and nonce processes; no foreign
ownership or descendant mount; and the expected still-running daemon
socket/lock/active directory awaiting cleanup. Exact tmux inspection remained
ambiguous and the conservative top-shape allowlist reported an unexpected
entry, so neither result authorized deletion.

A one-time recovery mode now derives the receipt token only inside the remote
shell through `O_NOFOLLOW` directory/file descriptors, exact fstat identities,
and bounded canonical bytes, then reuses the existing exact cleanup program;
the token is never emitted. It also makes future cleanup identify `ownership`
before provision drain and logs only non-secret claim identities. Local
authority fixtures, nine embedded `sh -n` checks, harness self-tests, and strict
TypeScript pass at SHA-256
`7dab7c4273801a7d79235709a0fb667eac41e0e5ab2bef4d1a6672d63ec01d07`
(79,890 bytes). Independent recovery review is in progress before execution.

Status: **tmux product flow GREEN; cleanup/recovery custody still open**. No
configuration/auth change, installation, cutover, stage, commit, push, or
unrelated `HANDOFF.md` action occurred.

### Preserved-root recovery hardening — final review candidate

The first recovery review did not authorize execution. It found that the
preflight JSON exposed the token-bearing claim-stage pathname, same-device
bind mounts were not excluded before recursive deletion, prepare-error claim
identities were not logged before rethrow, `O_NOFOLLOW` silently downgraded
when unavailable, and the one-time wrapper lacked end-to-end argument-shift
coverage. All five findings are closed in the current local candidate.

Preflight and claim records are now explicitly token-free; a recovered claim
is logged immediately on the prepare-error path; Linux receipt reads require
`os.O_NOFOLLOW`; cleanup refuses any root or descendant entry in
`/proc/self/mountinfo` before retaining `rm --one-file-system` as a second
layer; and behavior fixtures prove mounted-root refusal preserves both root and
receipt. A separate end-to-end fixture executes the generated recovery wrapper,
pins its 7 + 9 shifts and all 19 cleanup arguments, captures the token without
emitting it, and proves malformed authority fails with empty stdout/stderr.

The one-shot path also performs a separate, fixed-target, read-only SSH
postcondition check that the recovered root is absent before reporting success.
Formatting, harness self-tests, ten embedded `sh -n` checks, strict standalone
TypeScript, and the exactly-one-`sessions.spawn` invariant pass. The sole final
review candidate is SHA-256
`52d5d04cb43210225d729473823e7f59fad2c9545e38421a69b9825532e5b98a`
(uid 501, mode 0644, nlink 1, 86,824 bytes). Both Sol/xhigh reviewers have
specific correctness and simplification goals for this exact pin. No recovery,
remote, or model action has run from this candidate.

Status: **recovery remains blocked on 0 MUST / 0 SHOULD from both independent
reviews**.

### Preserved-root recovery attempt — failed closed; root unchanged

Both independent Sol/xhigh reviews returned **0 MUST / 0 SHOULD / 0 NICE** and
explicit GO on exact SHA-256
`52d5d04cb43210225d729473823e7f59fad2c9545e38421a69b9825532e5b98a`.
The one approved recovery execution then exited with only the fixed local
`preserved-root-recovery-failed` error. It did not invoke a model. No retry was
made.

The already reviewed read-only probe was re-run unchanged at SHA-256
`d73f53641645048259cf4929db993a0985952cea4ee7b1c8c3db78ac0a74b692`.
It proves the root and receipt remain at the exact reviewed identities and
uid/modes, with no provision lock/owner, holder, nonce process, foreign uid, or
descendant mount. The daemon socket, lock, and active directory remain; tmux
inspection is still conservatively `error`; top shape remains `unexpected`.
Thus the recovery did not remove the root, and the next step is a fixed-schema
read-only readiness diagnosis of the remaining tmux/daemon predicates—not a
second cleanup attempt.

Status: **root preserved; cleanup retry blocked pending read-only diagnosis and
review**.

### Preserved-root deep identity probe — final review candidate

Static diagnosis ruled out the recovery wrapper's 7 + 9 shifts and fixed
preflight relations. The two leading persistent causes are now (1) a refused
canonical receipt envelope before cleanup starts or (2) a refused daemon
lock/runtime/process identity before TERM. The prior metadata-only probe cannot
distinguish them. A first higher-authority draft was rejected before execution:
it exported the token into a shell variable, inspected the lock by a racy
pathname, traversed before mount refusal, overclaimed general cleanup readiness,
and lacked authorization-grade fixtures.

The replacement is intentionally a second-tier, read-only deep-identity probe,
not a cleanup-readiness oracle. One Python classifier first validates exactly
five hardcoded arguments, then rejects root/descendant mounts before opening the
fixed root. Receipt and daemon-lock reads are directory-fd-relative,
`O_NOFOLLOW | O_NONBLOCK`, fstat-checked, and bounded. Receipt bytes are matched
without extracting a token; lock PID/content and `/proc` executable/cmdline are
used only inside the classifier. Only anchored enums cross SSH. There is no
remote mutation primitive, and the SSH seam is hash-pinned before dynamic
import.

All potentially partial mountinfo, proc-status, and proc-cmdline reads now use
the same looping EOF/oversize proof. Behavior fixtures cover rejected
arguments, exact-root and descendant-mount blocking plus mount errors, valid,
malformed, and symlink receipts, cleanup-compatible first-valid multiline lock
parsing, a symlink lock, every persistent daemon-process outcome (exact,
missing, uid/executable/argv refusal, and error/oversize), token/PID/cmdline
non-disclosure, a broadened mutation denylist, suppressed remote Python stderr,
Python/shell syntax, and strict missing/extra/non-enum/oversize schema rejection.
Self-tests and strict standalone TypeScript pass. The unexecuted review candidate is
`/private/tmp/tend-arc-g-d2fff-deep-identity-probe.ts`, SHA-256
`69d5a2bd93e8af2c7174ad7b6a9934d2637e10caa413d1a718873fe9afaaf495`
(uid 501, gid 0, mode 0644, nlink 1, 23,657 bytes); it pins and rechecks
`src/machine-ssh.ts` SHA-256
`dbd4ebb7ce81a8949bd12ab71298519e8d687b848581973f3bb99400beead296`
and transitive `src/product-copy.ts` SHA-256
`3c99bf70640a653949d90f31ab1344f1d38fddf2c83562647a07ee8085e11c59`
before and after dynamic import.

Status: **deep probe execution blocked on two independent 0 MUST / 0 SHOULD
reviews; cleanup retry remains prohibited**.

Both independent reviews returned **0 MUST / 0 SHOULD / 0 NICE** and explicit
GO on the exact deep-probe pin. Its one approved execution returned only the
expected enum record: arguments approved, mount clear, root identity exact,
receipt envelope exact, daemon lock/runtime/bundle/process all
`cleanup-exact`, and the daemon socket present. It performed no model call or
remote mutation. Together with the earlier lower-authority probe, no persistent
receipt, root, provision, holder, nonce, foreign-uid, mount, or daemon-identity
blocker remains. The failed recovery is therefore consistent with a transient
transport/proc race or an otherwise unreported cleanup stage, not a standing
custody mismatch.

Before any controlled retry, the recovery harness now maps only allowlisted
`cleanup-stage=<enum>` stderr into a fixed local `failureStage`; empty
pre-cleanup failure, unexpected output (including stderr on an otherwise
successful cleanup), transport, machine identity, postcondition, and local
cleanup each have fixed enums. It never logs remote
stdout/stderr. Behavior tests reject both unexpected stdout and stderr and pin
the valid daemon-stage mapping. Harness self-tests, ten embedded shell syntax
checks, strict TypeScript, and the single-`sessions.spawn` invariant pass. The
unexecuted retry candidate is SHA-256
`baf8f7e1ed7ddfecb639731531dfa454acc00f4785c9f6935d1f6b4e04cc285a`
(uid 501, gid 0, mode 0644, nlink 1, 88,702 bytes). The intermediate d827
review found the missing successful-stderr rejection and was never executed.

Status: **one recovery retry is blocked on two fresh 0 MUST / 0 SHOULD exact-pin
reviews**.

The d827 correctness review returned **0 MUST / 0 SHOULD / 0 NICE**, while the
adversarial review found one missing success-path stderr rejection. That
intermediate was not executed. The replacement baf8 pin required empty stderr,
passed both reviews at **0 MUST / 0 SHOULD** (one terminology-only NICE), and
received explicit GO. Its one controlled execution failed closed at the newly
visible exact stage `preflight`; it did not reach ownership, signaling, or
deletion.

The deterministic root cause is now reproduced locally. Within TypeScript's
`String.raw` cleanup template, shell source `probe=${10}` was evaluated as a
JavaScript template interpolation and emitted literal `probe=10`. The remote
preflight therefore rejected the probe-path invariant on every cleanup attempt.
A new exact-19-argument behavior test first failed RED with the shell trace
showing `probe=10`. The implementation now performs a second explicit POSIX
`shift 9` and assigns `probe=$1`; the same test is GREEN. This is also simpler
and avoids numeric template interpolation entirely.

The same 19-argument audit found a second reconstruction issue before review:
the one-time recovery supplied the new process's random `piLaunchScript`, whose
output path did not describe the preserved d2fff process. This was non-causal
while tmux took its cleanup-skip branch, but would fail closed if the old
session reappeared. A pure `piLaunchScriptFor(output)` builder now preserves
normal behavior while recovery and its fixture use the exact preserved
`pi-output.txt`; the fixture asserts that path and excludes the current random
one.

The full harness self-test (including ten embedded `sh -n` programs), strict
standalone TypeScript, numeric-interpolation scan, and diff hygiene pass. The
unexecuted post-fix recovery candidate is SHA-256
`f3a2401d78f5a3e222ebfa579baaacde1f113283a069fe3b8e3eafbd4f39b108`
(uid 501, gid 0, mode 0644, nlink 1, 90,857 bytes). The ce848 and 1878
intermediates were never executed; the latter's sole NICE was closed by making
the positive preflight fixture require empty stderr, matching production's
success envelope.

Status: **post-fix recovery execution blocked on two independent exact-pin
reviews**.

Both final post-fix reviews returned **0 MUST / 0 SHOULD / 0 NICE** and explicit
GO on f3a2. The one approved execution then completed with exact fixed output
`recovered-preserved-root` for
`/tmp/tend-arc-g-smoke-d2fff113b4ed`; its separate postcondition verified the
root absent. No model ran. The preserved daemon and all owned smoke artifacts
were removed only after the cleanup program revalidated ownership, provision,
session, daemon process, uid, foreign-entry, and mount predicates.

The required simplification pass removed the one-time recovery wrapper,
receipt-authority reader and fixtures, fixed d2fff constants/mode, and both
temporary read-only diagnostic files. The normal harness retains only reusable
hardening: non-secret claim identity logging, the explicit ownership/provision
stages, mount refusal immediately before `rm --one-file-system`, correct POSIX
9 + 9 + 1 cleanup argument parsing, mounted-root preservation fixtures, and a
permanent current-run preflight behavior test that exercises all 19 arguments
with a fake token and exact stdout/empty-stderr success.

Formatting, normal harness self-tests, eight embedded shell syntax checks,
strict standalone TypeScript, deleted one-off artifact checks, and the single
`sessions.spawn` invariant pass. The final normal-harness candidate is SHA-256
`b28d6797b9f29dfad2c6340db77a07d3012a5a5f73bbbaf938ee20046ac311ff`
(uid 501, gid 0, mode 0644, nlink 1, 75,550 bytes).

Status: **preserved-root custody closed; fresh full tmux smoke blocked on final
normal-harness correctness and simplification reviews**.

Both independent Sol/xhigh reviews returned **0 MUST / 0 SHOULD / 0 NICE**
and explicit GO on the final normal-harness pin b28d. One first fresh run
(`deddb28d1164`) reached remote provisioning, then its outer command wrapper
lost the nested process session before the functional output and exit status
could be retained. The local process later exited and a separate exact-path
read-only postcondition proved its unique remote root absent. Because the
functional evidence was not captured, this run is recorded as unverified and
is not counted as a green smoke.

A second fresh execution used the same reviewed 75,550-byte harness at exact
SHA-256
`b28d6797b9f29dfad2c6340db77a07d3012a5a5f73bbbaf938ee20046ac311ff`
with a wrapper that retained and polled the nested process session to
completion. It ran exactly one ambient devbox Pi against a clean checkout of
`michiadas` main at
`00d531c4438b2362048105300831ce47ee39b31b`, using
`gpt-5.6-terra` with medium thinking. The remote context became ready; session
`sess-e0923d90-639e` launched in tmux session `tend-e7666f7c-29e3`; the exact
agent card marker `ARC_G_SMOKE_115D92CC9B4A` appeared at merged revision 4;
the public session kill removed the session fact; coordinator shutdown
completed; and authority-checked cleanup removed the exact unique remote root
`/tmp/tend-arc-g-smoke-115d92cc9b4a`. The harness emitted `clean` and exited 0.

Status: **fresh full tmux smoke is green; zellij parity smoke is next, after
its terminal-specific RED/GREEN adaptation, simplification, and two independent
Sol/xhigh reviews**.

### Arc G zellij parity harness — local GREEN, review pending

The zellij adaptation began with a deliberate RED contract: the reviewed tmux
harness failed because its generated context did not import or select the
shipped `zellij()` adapter. No remote or model action occurred during the RED.

The GREEN changes are confined to the temporary smoke harness; production code
and interfaces are unchanged. The context now selects zellij, the read-only
remote preflight proves the installed version is at least the exported
`MINIMUM_ZELLIJ_VERSION` (0.44.1) before creating the claimed root, and raw
attach validation requires exactly `argv: ["zellij", "attach", <tend-id>]`
plus the sole exact `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>` environment
entry. Missing, extra, malformed, wrong-uid, tmux-shaped, old-version, malformed
version, and stderr-bearing variants are behavior-tested refusals.

Ambiguous transport answers no longer require reconstructing zellij ownership
from an inventory delta. Spawn and public kill use Tend's existing durable
invocation contract with stable current-run ids and `retainAnswer: true`; an
unavailable transport replays the exact invocation, so the daemon either runs
the procedure once or returns its stored/in-flight answer. Semantic errors are
not retried. The two retained answers stay inside the smoke's ephemeral daemon
state until exact root cleanup removes it; omitting a separate acknowledgement
eliminates a second response-loss boundary. A behavior fixture proves
identical replay input and one effect. The source still contains exactly one
literal `sessions.spawn`, and the live run still admits only one Terra medium
Pi.

All zellij mutation remains behind public `sessions.kill`, preserving the
adapter's required kill-session + delete-session + private-wrapper removal.
The remote cleanup shell now only verifies that the exact returned zellij id
is absent whether it would otherwise be live or an exited corpse, that its
`/tmp/tend-zellij-env-<uid>/<id>.sh` wrapper is absent (including symlink
substitution), and that nonce processes have drained before the unchanged
provision, daemon, socket, foreign-owner, mount, and one-filesystem root guards
run. It never kills an inventory-guessed zellij session, a shared server, or a
pre-existing session. If the retained spawn answer cannot establish a session
id, the receipt-owned remote root is preserved rather than cleaned under
ambiguous authority.

The simplification removed the tmux-only inventory/reconstruction and pane
capture programs instead of inventing unsupported zellij pane control. The
harness now has six actual syntax-checked shell programs. Formatter, helper and
fault-injection self-tests, six `sh -n` checks, strict standalone TypeScript,
the exactly-one literal `sessions.spawn` ratchet, and repository diff hygiene
are green. The unexecuted zellij review candidate is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`a0250956bba5cef3fb487dda82b665ab14d5ea304ac5e54e9c1ff18b52a25009`
(uid 501, gid 0, mode 0644, nlink 1, 73,025 bytes). Any ambiguous public
kill or stream-removal result now also preserves the receipt-owned remote root;
the shell verifier cannot turn uncertain wrapper cleanup into root deletion.

Both exact-pin reviews correctly rejected that candidate with one MUST: it
cleared spawn ambiguity after decoding the Tend session id but before strict
attach validation established the exact zellij id. An attach refusal followed
by a record-only public kill could therefore have skipped external zellij and
wrapper verification. The correction replaces the two loosely coupled
ambiguity flags with one behavior-tested `TerminalCleanupProof`: after any
spawn attempt, root removal now requires all three facts—strict external
terminal identity, confirmed public kill, and confirmed merged-stream
absence. The regression fixture proves that decoded spawn + failed attach +
successful record-only kill/absence still preserves the root. Failure evidence
reports an unresolved post-spawn terminal identity as `unknown`, not `none`,
and the cleanup shell now ratchets its exact 19-argument boundary.

Formatter, full helper/fault/shell self-tests, strict standalone TypeScript,
the one-literal-spawn and forbidden-terminal scans, and repository diff hygiene
are green for replacement candidate
`14f1e60f7284aa04b8aaa8a4ffb14146bcc2bef4e83e6b36d6e5bfdfa81ddfd8`
(uid 501, gid 0, mode 0644, nlink 1, 74,989 bytes). It remains unexecuted and
must receive fresh 0 MUST / 0 SHOULD verdicts from both reviewers before the
single live zellij run.

The focused product boundary is also green outside the Unix-socket sandbox:
`src/tend/terminals.test.ts`, `src/session-host.test.ts`,
`src/remote-routing.test.ts`, `src/machine-ssh.test.ts`, and
`src/daemon-server.test.ts` pass **275 / 0** with **1,422** expectations. This
includes zellij active/corpse/delete/wrapper custody, late terminal cleanup,
lost ordinary and retained remote spawn/session answers, daemon retained-answer
replay across restart, SSH attach wrapping, and the real tmux lifecycle.

Status: **zellij live smoke is blocked on two independent Sol/xhigh reviews of
the exact 14f1 pin; no remote/model run is permitted before 0 MUST / 0 SHOULD
from both**.

Both fresh exact-pin reviews are now complete. Custody matched at entry and
exit for each review. The simplification review reported **0 MUST / 0 SHOULD /
0 NICE** and explicit GO; the adversarial review reported **0 MUST / 0 SHOULD**
and explicit GO. Its three optional hardening ideas—represent the already
correct cleanup proof as a discriminated union, gather evidence for a
cleanup-only failure, and require exact spawn answer keys—do not change the
current safety verdict and are deferred to the post-smoke Arc G simplification
pass to avoid invalidating the fully reviewed executable bytes.

Status: **exact `14f1e60f…` harness is approved for one live zellij smoke with
one ambient `gpt-5.6-terra` medium Pi against clean michiadas main**.

The exact approved harness then stopped in its deliberately mutation-free
zellij prerequisite. Run nonce `0cdc3f831ca5` emitted only `preflight` and
failed because remote `command -v zellij` returned 127. It did not claim or
create `/tmp/tend-arc-g-smoke-0cdc3f831ca5`, provision Tend, or start a model;
an exact follow-up proved that path is neither present nor a symlink.

Read-only diagnosis found zellij 0.44.1 installed at
`/home/brian_theoai_ai/.local/bin/zellij`. A login shell resolves it, but the
non-interactive SSH PATH inherited by Tend's provisioned daemon omits
`/home/brian_theoai_ai/.local/bin`; it contains the user's Nix, npm, Bun, and
system bins instead. The preflight therefore exposed a real production launch
boundary rather than a model or zellij-adapter failure: the shipped default
`zellij()` runner resolves `zellij` from the daemon's inherited PATH too.

Status: **zellij parity is blocked before mutation/model use on making the
existing user-installed zellij visible to Tend's non-interactive daemon PATH;
do not retry the smoke unchanged**.

Brian clarified the invariant: the terminal and its setup belong to the user.
Tend must use the devbox's selected terminal installation and configuration if
present, must not relocate/link/reconfigure it, and installs only what Tend
itself needs. Exact read-only login-shell proof now shows `/bin/bash` resolves
`/home/brian_theoai_ai/.local/bin/zellij` 0.44.1 and that the default
`~/.config/zellij/config.kdl` exists; no config contents were read.

The environment handoff fix is now in TDD RED. The first macro-level fixture
was rejected during the mandatory review because it bypassed the public
provisioner and asserted proposed `-lc` mechanics; it was removed, and
`START_DAEMON` remains private. Its replacement drives only
`createRemoteDaemonProvisioner(...).ensure()`, executes the exact emitted
start command at the SSH boundary, and asserts solely on the runtime-observed
HOME/profile sentinel, exact private zellij, config path/probe, and unchanged
user files. The current product reaches that runtime with the correct HOME but
empty sentinel, zellij, config, and probe values—the intended behavior-level
RED.

A second behavior RED executes the complete remote payload returned by the
public SSH `wrapAttach` boundary under the same incomplete non-interactive
environment. The current payload exits 127 because it directly resolves bare
`zellij`; it neither enters the user's login environment nor reaches the
existing config. These two REDs prove both user-process edges: daemon-side
terminal/Pi work and the separate remote attach command. No fix has been
implemented and no second smoke/model run has occurred.

Brian selected option A: Tend now enters the existing POSIX login environment
only at the two remote user-process edges. One internal
`remoteUserCommand(argv)` constructs `/bin/sh -lc 'exec "$@"'` with a fixed
`$0` placeholder and positional argv. Remote attach retains its validated
`/usr/bin/env KEY=value ...` overlay inside that wrapper, so the user's PATH,
zellij installation, and config stay authoritative while hostile values remain
data. Sterile provisioning and every public Tend interface remain unchanged.

Before any private-root inspection or mutation, provisioning runs the same
positional primitive with an absolute inner `/bin/sh` and requires one exact
stdout marker. Wrong-but-zero output is behavior-tested to refuse before root
or artifact access. Daemon start backgrounds that exact wrapper, returns one
strict positive PID, and the login shell `exec`s the pinned runtime without
changing its final executable or argv identity. If health never becomes ready,
Tend retires only that captured PID after re-proving the exact uid, runtime,
and complete NUL-delimited daemon argv before TERM and again before KILL; a
near-match decoy is never signalled, and cleanup failure remains aggregated
behind the primary health failure.

The public provisioner regression is GREEN and proves the runtime observes the
profile sentinel, exact private zellij and config path/probe while profile,
binary, and config bytes remain unchanged. The public remote-attach regression
is GREEN with the same user custody and exact private socket overlay. The full
machine-provisioner boundary passes **59 / 0** with **340** expectations; the
attach builder's full machine-SSH boundary passes **54 / 0** with **160**
expectations and core TypeScript. Targeted formatting and diff hygiene pass.
The exact five-file slice is now frozen for mandatory reuse, quality, and
efficiency simplification review before artifact rebuilding or another smoke.

The first independent reviews did not find a public-interface or user-setup
violation, but the reuse review correctly found one lifecycle blocker: while a
user `.profile` is still running, the captured `$!` belongs to Tend's exact
pre-`exec` `/bin/sh -lc` launcher. Failed-health cleanup recognized only the
post-`exec` runtime, so an indefinitely stalled profile could have left that
captured Tend-created shell alive. Artifact rebuilding and live smoke remained
blocked while this was corrected.

The correction constructs the positional launcher argv once and uses the same
immutable argv for both start and failed-start custody. Cleanup now accepts the
captured PID in exactly two identities: the launcher executable plus its full
NUL-delimited login-wrapper argv before `exec`, or the pinned runtime plus its
full daemon argv after `exec`. UID, executable, and complete cmdline are
re-proved before TERM and before KILL; any other live identity still fails
closed without a signal. Launcher stdout is now accepted only as the literal
positive-PID line `^[1-9][0-9]{0,9}\n$`.

Behavior-first regression coverage now proves: a stalled exact launcher is
retired; the exact runtime retires on TERM; a TERM survivor retires on KILL;
an identity change after TERM prevents KILL; an initial near match receives no
signal; cleanup failure remains second behind the health failure; and bare PID
stdout without its newline is rejected before health cleanup. The live
login-environment fixture also proves the runtime PID equals the PID published
by the start boundary. Both daemon and attach fixtures snapshot directory
entries plus file bytes and modes, and the attach fixture drives a hostile
session argument through the executable payload to prove it remains literal
data with no side effect. Brittle complete-wrapper spelling assertions and a
dead `getent` fixture branch were removed.

After targeted formatting, the combined SSH/provisioner boundary passes
**114 / 0** with **522** expectations; `check-types:core` and `git diff
--check` are green. The corrected exact pins are `0073554e…` (machine SSH),
`c4341eeb…` (machine SSH tests), `7d5be4d1…` (provisioner), `3022358e…`
(provisioner tests), and `b42dc99c…` (adversarial tests). Fresh independent
simplification/reuse and adversarial/quality reviews are running on those
exact bytes. No artifact rebuild or live remote/model run has started.

One formatter invocation briefly produced a semicolon-only transient across
the five review files. Both reviews were interrupted before completion; the
files were restored to the repository's established no-semicolon style, diff
hygiene stayed clean, and only the clean pins above are admissible evidence.
The fresh adversarial/quality review on those clean bytes is now explicit GO
at **0 MUST / 0 SHOULD / 0 NICE**, with entry and exit hashes matching all five
pins. The independent simplification/reuse review is still running; artifacts
and smoke remain blocked until it also returns at the zero-SHOULD bar.

The simplification review returned **0 MUST / 2 SHOULD**. Both were accepted:
failed-start cleanup now delegates health-first/cleanup-second propagation to
the existing `throwFailures` seam, and the adversarial fixture no longer
duplicates `/bin/sh -lc` spelling—it derives the launcher and runtime argv from
the actual observed `tend-start` boundary before constructing exact `/proc`
identity. Focused custody passes **2 / 0** with 41 expectations; the combined
SSH/provisioner boundary passes **114 / 0** with **534** expectations; core
types and diff hygiene remain green. Final exact pins are `ff88e0c4…`,
`c4341eeb…`, `3c77cf49…`, `3022358e…`, and `0f42f8e1…`. Both independent
reviewers are performing the final zero-debt check on those bytes; artifact
rebuild and smoke remain blocked until both are GO.

Both final exact-pin reviews are complete at **0 MUST / 0 SHOULD / 0 NICE**
with matching entry/exit hashes and no reviewer writes. The simplify reviewer
confirmed the shared failure seam and observed-start identity removed the two
implementation-coupled duplications without weakening custody; the independent
adversarial reviewer confirmed PID framing, launcher/runtime TERM/KILL
revalidation, error order, positional safety, user setup preservation, and
public interface stability. Artifact rebuild is now unblocked. No live remote
or model run has occurred yet.

The deterministic artifact gate is complete. Two full `build:sidecar` runs
produced byte-identical outputs. The native macOS daemon is **60,100,080
bytes**, SHA-256 `f7a6391d12a1fc95d906240ffd7eae733c0440c71f1ee40741b2098647573ad4`;
the unchanged baseline Linux runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the rebuilt Linux daemon bundle is **221,591 bytes**, SHA-256
`87c359bf7adca2431a3c9b53534f39a665db9f82a92fa55561331402f9455d45`.
The launcher/artifact custody gate passes **7 / 0** with 15 expectations.
Exactly the expected ignored artifacts remain; no live remote or model run has
started. The next gate is re-pinning and reviewing the tmux smoke harness,
followed only on a wholly green tmux result by zellij.

The smoke proof is now one terminal-parameterized harness rather than two
drifting programs. `TEND_SMOKE_TERMINAL=tmux|zellij` selects only the shipped
adapter and its exact attach/absence/wrapper contract; all receipt, retained
RPC, model, merged-card, daemon, mount, and cleanup logic is shared. Discovery
uses the product's positional `remoteUserCommand` login seam, and remote
cleanup/evidence invokes terminal observers through `/bin/sh -lc` as positional
argv. This resolves the prior bare-PATH zellij failure while neither reading
nor changing the user's terminal config. The cleanup verifier recognizes only
the exact returned Tend session and its terminal-specific private wrapper.

The harness now hard-pins and hashes the **40,044,453-byte** runtime gzip and
**221,591-byte** daemon bundle before any remote contact. It still contains one
literal `sessions.spawn`, one Terra-medium Pi, the exact clean michiadas head,
and receipt-bound root cleanup. Both tmux and zellij helper/fault/shell
self-test modes pass, as does strict standalone TypeScript. Candidate
`/private/tmp/tend-arc-g-remote-agent-smoke.ts` is 79,087 bytes, uid 501, gid
0, mode 0644, nlink 1, SHA-256
`07dab3ae15b0f09c859114457441b5579f74cfe1bcdefe3389cf1604f0452908`.
Two independent exact-pin reviews are running; no live run is permitted before
both reach 0 MUST / 0 SHOULD. The complete repository suite passes **1,179 / 0**
with **5,086** expectations across 70 files, and all three TypeScript targets
pass.

The first tmux invocation of candidate `07dab3ae…` stopped before provisioning
or model admission. It proved login-environment discovery of the devbox's tmux
3.4, then the remote preparation guard rejected because the harness's pinned
michiadas main (`00d531c…`) was stale. No claimed root was published; an exact
read-only SSH scan returned no root or claim-stage path for nonce
`5072cf8535b9`. A read-only `git ls-remote` established current main as
`ee75a1029d0d6a6a56277513e03caad201eb284a`. There was no model call, Tend
provision, terminal session, daemon, or cleanup mutation to recover.

A late-arriving simplification review also superseded its preliminary GO with
**0 MUST / 2 SHOULD / 1 NICE**. All three are fixed before any retry: terminal
selection is now mandatory (omission is a tested local refusal), the zellij
absence fake requires exact `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-1234`, and the
unused cleanup launch-script positional argument is removed under an exact
18-argument boundary. Both terminal-mode self-tests, strict TypeScript, and
the missing-selection negative check pass. Final candidate
`/private/tmp/tend-arc-g-remote-agent-smoke.ts` is 79,072 bytes, uid 501, gid
0, mode 0644, nlink 1, inode 172705136, SHA-256
`52dd2e414b8820cc45ca672e11809e8a5d82583f5a75ad9c60ceb8baf9359566`.
Two fresh exact-pin reviews are running; no tmux retry or zellij run is allowed
until both return 0 MUST / 0 SHOULD.

The corrected tmux retry at `52dd2e…` also stopped at preparation before
provisioning/model admission. Exact nonce `bfa95696e2b5` root/stage absence was
proved read-only, and Pi remained executable. The actual cause was a second
main movement during the review window: `ee75a102…` had advanced to
`9b5af486…`. This proves a hard-coded "current main" commit is the wrong
reviewed-source seam for an active smoke target.

The harness now requires a run-scoped exact lowercase
`TEND_SMOKE_REPOSITORY_HEAD`. Before any root mutation it read-only checks that
the value is the remote `refs/heads/main`; preparation then initializes the
receipt-owned checkout, fetches that exact SHA, creates local branch `main` at
it, and still requires exact HEAD plus a clean tree. Tmux and zellij will be
given the same snapshot, eliminating both source churn and parity drift. Both
terminal self-test modes, strict TypeScript, and missing-head refusal pass.
Candidate `ead5ffb3ed264d5876879ef68045794dfc61a2a326b3a814925fe30ab329fb19`
is 80,223 bytes with unchanged uid/gid/mode/link/inode custody. Fresh exact-pin
reviews are running; no retry is permitted before both are zero-debt GO.

The run-scoped snapshot candidate was simplified once more so the michiadas
repository URL has one source of truth shared by `ls-remote` and checkout
preparation. Candidate `e65e2c32010dc55c404ef741c785429ba22c08d1925dcb7380248d95600fdffc`
was 80,218 bytes with uid 501, gid 0, mode 0644, nlink 1, inode 172705136.
Both independent exact-pin reviews returned **0 MUST / 0 SHOULD / 0 NICE**, so
live validation was admitted.

The tmux smoke is fully green on exact michiadas snapshot
`9b5af486a58355e909fee0046b2022408b32fd63`. It discovered the devbox login
environment's tmux 3.4, provisioned the pinned Tend artifacts, made exactly one
Pi call with **gpt-5.6-terra / medium**, verified marker
`ARC_G_SMOKE_6803033DFD9A` in the merged agent card, exercised public kill and
coordinator stop, and finished exact remote cleanup with final state `clean`.
No user terminal installation or config was read or changed.

The first zellij parity invocation safely stopped before root creation,
provisioning, terminal/session launch, daemon launch, or model admission.
During the interval after the green tmux run, michiadas main advanced from the
selected `9b5af486…` snapshot to `edd4c41b…`; the old strict current-main guard
therefore refused it. A read-only scan proved exact nonce root and claim-stage
absence for `/tmp/tend-arc-g-smoke-5955051f07f7`. Only the one green tmux model
call has occurred.

Brian approved parity option A: retain the exact snapshot already proven by
tmux, but admit zellij only after a fresh fetch proves that snapshot remains an
ancestor of the freshly observed current main. The harness now validates both
lowercase commit IDs, fetches `refs/heads/main`, verifies `FETCH_HEAD` equals
the read-only observation, requires `merge-base --is-ancestor` for the tmux
snapshot, and checks out that exact snapshot. This tolerates ordinary main
advancement without trusting an arbitrary commit or weakening same-snapshot
parity. Both terminal self-test modes and strict standalone TypeScript pass.
Candidate `e752205e972ce1ae28c969459f368450a97db673043b5a00eb78a844441e82e7`
is 80,974 bytes, uid 501, gid 0, mode 0644, nlink 1, inode 172705136. Two fresh
hash-pinned reviews are required before the zellij-only live run.

The option-A adversarial review returned GO at **0 MUST / 0 SHOULD / 0 NICE**,
but the independent simplification/test review correctly held the gate at
**0 MUST / 1 SHOULD**: the new Git invariants were asserted as shell command
substrings, while the existing fault cases all stopped before Git. The
substring assertions are removed. Self-test preparation now shares one local
invocation seam and exercises a real isolated Git repository: an ancestor
selection must produce clean branch `main` at the exact selected SHA; a fetched
tip differing from the observed tip must refuse and clean both root and claim
stage; and both a legitimate divergent repository SHA and a missing SHA must
refuse with the same receipt-owned cleanup. The fixture suppresses user/global
Git config and uses private temporary paths only. Both tmux and zellij
self-tests plus strict standalone TypeScript pass. Revised candidate
`26b3af2bbb1ae1a7930c4640658cae680c6cc9cee2aab09d596c25a64772662b`
is 86,245 bytes with unchanged uid/gid/mode/link/inode custody. Fresh exact-pin
reviews are required before any live zellij run.

Both fresh exact-pin reviews of `26b3af2b…` are GO at **0 MUST / 0 SHOULD /
0 NICE**, with matching entry/exit custody and no reviewer writes or execution.
They independently confirmed the real-Git fixture exercises the production
prepare script with only its single guarded repository literal replaced, all
success/refusal states are observed rather than inferred from command text,
user/system Git config and hooks are isolated, optional argument ten remains
behaviorally covered, and the live runtime path is unchanged. Both reviewers
also confirmed the prior green tmux proof composes soundly with a zellij-only
run on the exact `9b5af486…` snapshot. The live zellij gate is now open.

The zellij parity smoke is wholly green. Reviewed harness `26b3af2b…`
discovered the devbox login environment's zellij 0.44.1 and freshly observed
michiadas main `edd4c41b6aa98a9ad0a409e5eff71b81541e959d`; it proved the exact
tmux-tested `9b5af486a58355e909fee0046b2022408b32fd63` snapshot remained an
ancestor, then checked out that exact snapshot. One and only one ambient Pi
call used **gpt-5.6-terra / medium**. Tend verified marker
`ARC_G_SMOKE_D30335BC3622` in session `sess-5ee0a850-3b24` / terminal
`tend-c4792f79-b4ec`, then exercised public kill, coordinator stop, and exact
receipt-bound cleanup. Final phase was `clean` for root
`/tmp/tend-arc-g-smoke-d30335bc3622`. Together with the earlier wholly green
tmux run on the same source snapshot, both terminal paths now pass. Neither run
installed a terminal, read or changed terminal configuration, changed Pi
configuration/auth, accessed `~/.config/tend/`, installed/cut over Tend, staged,
committed, or pushed. Arc G is complete; issue 18 now records the final product,
artifact, verification, and dual-terminal proof.

Claude Code **Fable 5 / high** completed the approved post-arc review under a
one-hour ceiling. It used the simplify and improve-codebase-architecture lenses,
made no remote/config/install/version/git-publication changes, and produced
`docs/architecture.md`. Its code delta is deliberately narrow: one shared
terminal-wrapper removal helper, removal of a redundant starting-credential
settled flag and an unused orphan helper, and relocation of the Pi PATH
sandwich policy beside the shim source it must satisfy. It intentionally left
the repeated fail-closed shell identity proofs and other custody state machines
whole. Fable's focused runs were green and it recommended retaining Tauri over
Electron. The lead's independent focused reruns are also green when run with
the private Unix-socket/tmux permissions they require: terminal **48 / 0**;
SessionHost/program-adapter/server **151 / 0** with 1,025 expectations; adjacent
procedure/sidecar/Pi/walking-skeleton **68 / 0** with 345 expectations; core
types pass. (The first sandboxed invocations were refused by EPERM at private
tmux/UDS creation and were immediately rerun with the required local
permissions.) Two exact-pin Sol xhigh reviews—one for code, one for the
architecture/Electron analysis—are still running; no full final gate or new
artifact build starts until both return.

## Fable controlled simplification and architecture closeout — GREEN (2026-08-07, uncommitted)

Fable finished within the approved one-hour ceiling. Its behavior-preserving
code delta passed independent zero-debt review at **0 MUST / 0 SHOULD / 0
NICE**. The accepted simplifications are deliberately narrow:

- `src/tend/terminals.ts` has one private wrapper-removal seam shared by both
  shipped adapters without merging their deliberately different failed-create
  contracts;
- `src/session-host.ts` removes one redundant promise-settlement flag and one
  genuinely unreachable orphan helper while leaving admission, durable
  acceptance, retirement, and retry custody intact; and
- the exact Pi PATH-sandwich policy now lives beside the materialized shim in
  `src/program-adapters/source.ts`, giving SessionHost a deeper interface
  rather than duplicating adapter knowledge.

The final exact code pins are `660f97bc…` (terminal adapters), `1c0bd05a…`
(SessionHost), and `9b2bc159…` (program adapter source). No public interface,
wire vocabulary, product copy, version, or behavior changed. Tests did not need
implementation-coupled rewrites.

`docs/architecture.md` now explains the state/writer boundary, context and view
activation, sessions and credentials, Pi adapter, terminal wrapper custody,
remote machines, user flows, extension seams, and native-shell choice. Review
corrected several initially broad claims: state is per daemon; the merged remote
snapshot is in-memory and reader-lifetime only; asynchronous effects stay
outside StateWriter's synchronous document mutation; `tend.manage` teardown is
called once and awaited for at most five seconds; agent command reach is
explicit; ordinary future RPC verbs use the existing generic Rust arm; Pi
self-registration applies only when `pi` resolves through Tend's PATH shim; and
tmux and zellij retain their distinct failed-creation cleanup laws. The final
retirement text also distinguishes prevention before the create microtask,
absence-proof cleanup after creation starts, still-owned operations, and
durably accepted sessions.

Two independent Sol xhigh reviews of the final architecture document are GO at
**0 MUST / 0 SHOULD / 0 NICE**, with matching entry/exit custody. Final
`docs/architecture.md` is **34,922 bytes**, SHA-256
`2292058e21a1d471310bc030af3d0b2ce868cd0ff161aa85a8d73a95a09bd78a`
(uid 501, gid 20, mode 0644, nlink 1, inode 172860344).

The native-shell conclusion is to retain **Tauri**. Electron would provide a
single Chromium runtime, a familiar TypeScript/Node main process, mature
`node-pty`/xterm integration, and broad packaging/updater tooling. Its costs in
this architecture are a second bundled application runtime beside the Bun
daemon, native-addon signing/custody, a larger privileged surface, and a rewrite
of already-small shell responsibilities. Revisit only for concrete pressure,
then compare installer size, resident memory, startup, PTY behavior,
signing/update work, and recovery across all four current renderer-facing ports
plus title-bar/window behavior. No unmeasured size or performance claim is used
to decide today.

Final verification after Fable's refactor is green:

- full repository suite: **1,179 / 0**, 5,082 expectations, 70 files;
- focused terminal gate: **48 / 0**, SessionHost/program-adapter/server gate:
  **151 / 0** with 1,025 expectations, and adjacent
  procedure/sidecar/Pi/walking-skeleton gate: **68 / 0** with 345 expectations;
- all core, UI, and example TypeScript targets;
- production Vite build (the existing 612.10 kB main-chunk warning remains a
  warning, not a failed gate);
- Rust: **63 / 0** plus `cargo check --locked`;
- launcher/artifact gate: **7 / 0** with 15 expectations; and
- `git diff --check`.

The UI and Rust gates first met only filesystem-sandbox EPERM at Vite's
temporary config and Cargo's target lock; their exact permitted reruns passed.
Likewise, the earlier focused tmux/Unix-socket tests required their normal local
permissions and then passed. These were execution-environment refusals, not
product failures.

Two post-Fable `build:sidecar` runs produced byte-identical artifacts:

- native macOS daemon: **60,100,080 bytes**, SHA-256
  `6462d5d3532ed108bc9b464a799235e04b16b75ab9aa82c747abeb82e0d5da79`;
- compressed Linux runtime: **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: **221,437 bytes**, SHA-256
  `44fc2668107491cb675b22df8230ac089695034c78ccaab5b6927486f48f9934`.

Fable's changes are internal refactors whose exact behavior is locked by the
focused and full suites, so the already-green live tmux and zellij product
proofs remain the live boundary evidence; no extra paid model call or mutable
devbox run was introduced after the refactor. No terminal or Pi configuration,
authentication, install, Tend cutover, stage, commit, push, or unrelated
handoff-file action occurred.

Residual review ideas are intentionally follow-ups, not hidden changes in this
closeout: clarify the product ruling behind the lock-release poll count; decide
whether program-adapter atomic writes should fsync their directory like other
durable stores; consider whether unreachable aggregate classification in remote
routing should be simplified; deduplicate failed-start argv only if exact
identity remains obvious; replace daemon-sidecar source-grep tests with a
behavior seam when one exists; repair stale Rust test-reference comments; and
consider a shared private-file-custody module only after cutover evidence shows
the seam is real. None is a current correctness failure or an interface change.

Status: **all approved arcs, product strings, architecture documentation,
Fable simplification/review, full verification, deterministic artifacts, and
dual-terminal smoke proofs are complete; cutover remains deliberately
unperformed pending Brian.**

## 2026-08-09 — local merge, package, and cutover checkpoint

Brian approved the reviewed rebuild for local daily-driver cutover. The final
feature delta was committed as `9ddbdc58` (`feat(tend): finish the daily-driver
rebuild`) and merged without conflicts into local `main` as `1607a810`. No push
or publication occurred, and the unrelated dirty state in the monorepo remained
byte-for-byte unchanged across the merge.

The merged tree passed the full **1,179 / 0** Bun suite, all TypeScript targets,
`cargo test --locked` at **63 / 0**, `cargo check --locked`, the deterministic
sidecar build, the Tauri production build, and strict deep code-signature
verification. The installed arm64 `/Applications/Tend.app` is version 0.1.7 and
its Linux runtime and daemon resources retain the reviewed SHA-256 hashes
`f5ec216a…` and `44fc2668…`.

The previous app, configuration, application data, launch-agent plist, and
Tend-private tmux/zellij runtime directories were stopped and moved intact to
`~/Library/Application Support/Tend Cutover Backups/2026-08-09-202347/`
(3.4 GB). The replacement started from fresh state with only the inert Shells
template; no worker or PR automation was seeded.

The first real fresh-install launch exposed one new blocker before the daemon
socket opened. Tauri created the dedicated local data directory with mode 0755,
while the daemon correctly requires its remote-ownership state root to be an
owner-held private directory. A direct isolated sidecar launch reproduced the
exact refusal: `The remote context ownership directory is not private.` A new
native regression test models the fresh 0755 directory and is red for the right
reason (observed mode 0755, required 0700). The old installation is recoverable,
the new app remains installed, and no daemon or autonomous context is running
while the smallest ownership-safe fix is selected.

Status: **merged, packaged, installed, and safely backed up; fresh-state daemon
startup is paused on the app-data-directory privacy fix and its red regression
test.**

## 2026-08-09 — fresh-state cutover complete

The preceding checkpoint is historical. The fresh-state blocker is fixed,
reviewed, packaged, installed, and proven through the real application.

The first fault had two launch paths and now has two matching ownership
boundaries. The Tauri shell creates and verifies its actual app-data directory
as an owner-held 0700 directory before daemon startup, opening it with
`O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC`, changing permissions through the open
descriptor, and then revalidating device, inode, owner, type, and mode. A
directly launched TypeScript daemon creates a missing state root as 0700 but
refuses an existing public, linked, wrong-owner, or non-directory root without
silently repairing or writing through it. Regression coverage locks down the
fresh Tauri 0755 case, symlink refusal, direct-daemon creation, and public-root
refusal. Two independent Sol xhigh reviews returned GO at **0 MUST / 0 SHOULD /
0 NICE**.

The first production Computer Use launch then found a second integration fault
that unit fixtures had hidden: Rust emits native canvas events as
`{ kind: "chunk", bytes }` and `{ kind: "closed" }`, while the UI handed those
transport wrappers directly to the decoded Tend wire consumer. The UI now has
one private native-transport decoder that incrementally and fatally decodes
UTF-8, frames newline-terminated NDJSON, enforces a 4 MiB record/pending bound,
and makes the first transport, semantic, skew, or close outcome terminal. The
wire consumer remains the sole canvas-vocabulary authority. Its behavioral
tests cover split and multiple records, a split multibyte code point, exact and
over-limit records, missing final newline, blank and malformed records, invalid
wrappers/bytes/UTF-8/JSON, duplicate close, and valid records arriving after a
refusal. The focused final gate is **55 / 0** with 165 expectations and clean UI
types. An independent Sol xhigh review returned GO at **0 MUST / 0 SHOULD /
0 NICE**. A simplification pass deliberately kept this adapter private instead
of coupling it to the remote client's async backpressure and cancellation
policy.

Final verification after both fixes is green:

- full Bun suite: **1,191 / 0**, 5,117 expectations, 70 files;
- core, UI, and example TypeScript targets;
- Rust: **65 / 0** plus `cargo check --locked`;
- production Tauri build and strict deep code-signature verification; and
- `git diff --check`.

The final installed `/Applications/Tend.app` is bundle/build version **0.1.7**
and matches the final build artifact byte-for-byte. Its exact artifact evidence
is:

- native app executable: 10,332,176 bytes, SHA-256 `c12b5e618e4a379b4ef8e109075dc5b42d6fd4f7add1c5adf16c6e68c2dfa316`;
- macOS daemon: 59,750,080 bytes, SHA-256 `b3a8d67ee44cd9d908c416df9fe8b466ce17e026efe690bb8d0a1beab70d1f11`;
- compressed Linux runtime: 40,044,453 bytes, SHA-256 `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: 221,643 bytes, SHA-256 `e2cd0d873cce82b851d14964c20db640e9485c823f7432db55fd5f9864e0b949`; and
- installed app size: 105 MB by `du`.

The final clean launch runs UI PID 90424 and daemon PID 90447 from the installed
app. The daemon argv contains only the socket, contexts directory, Linux
runtime, and Linux daemon bundle paths; no legacy repository or registry flags
remain. Health is `ready`, protocol 1, build `0.1.7`, daemon instance
`18c502d3-0b3c-457a-8a8d-8b957e91015b`. The canvas stream delivered hello,
ready, and revision-1 snapshot records containing exactly the installed Shells
context and zero sessions. The app-support root is 0700, settings and lock are
0600, and the context directory contains exactly `shells`.

Computer Use inspected the installed production app—not the visual harness—and
found the Shells heading, `0 SESSIONS`, `Open shell`, and `No shell sessions.`
There was no connection banner and no Retry action: the app connected to the
fresh daemon automatically. This is the end-to-end proof for the production
native canvas transport fix.

Brian explicitly authorized permanent removal of superseded Tend versions. The
3.4 GB cutover backup and the four exact superseded app/state/plist items in
Trash were permanently deleted and are not recoverable. Source worktrees,
current build artifacts, and unrelated applications were not deleted.

No push or publication occurred. The unrelated dirty monorepo state remains
out of Tend's staging and commit scope.

Next goal: reproduce the prior all-context smoke matrix through macOS Computer
Use against the installed app, then add and remove a disposable context set for
one deliberately particular task. That task must visibly model a workflow by
spawning ordinary Tend sessions and moving them across contexts; it must not use
Codex subagents or nested agent spawning. Record UI evidence, runtime evidence,
cleanup, and any product findings here.

Status: **local merge and hardened fresh-state cutover complete; installed Tend
0.1.7 is healthy and ready for the new Computer Use E2E goal.**

## 2026-08-09 — Computer Use all-context E2E charter

The active goal is a true installed-app smoke, not another renderer fixture or
direct RPC harness. Computer Use will be the user hand for every product
interaction and fresh canvas state will be re-read after each action. Runtime
and stream reads may corroborate what the UI shows, but cannot substitute for
the UI path.

The matrix preserves Brian's existing Shells directory byte-for-byte and adds
four uniquely receipted disposable context directories derived from the shipped
Workers, Planner, PR Babysitters, and PR Reviewers views. Their data is
deterministic so the proof does not depend on whatever Linear or GitHub happens
to return. Their sessions use `ssh({ host: "dev-brian", terminal: zellij() })`,
the devbox login environment's own Pi and zellij installation, the michiadas
repository as cwd, and **gpt-5.6-terra / medium**. Tend must supply its own Pi
adapter through the ordinary devbox setup; no Pi, terminal, SSH, or user config
is copied, rewritten, or isolated.

The distinctive UI paths to prove are: Shells `Open shell`; automatic Workers
session/card publication; Planner grouping plus `Plan`; automatic PR
Babysitters session/card publication; and PR Reviewers waiting state plus
`Review`. Exact agent-card markers will distinguish real Pi/Tend calls from
fixture-only rendering.

A second disposable set will model one deliberately particular workflow across
Intake, Inspect, Prove, and Done regions. A Computer Use click spawns one
ordinary coordinator Tend session. Its context command spawns ordinary sibling
Tend sessions; arrival closures move those sessions through the subsequent
contexts. No Codex subagents, Pi subagents, or nested agent mechanism is used.
The visual proof is the same session identities and agent draws surviving each
ownership move.

Every local context addition, remote checkout, Tend session, and terminal
session is nonce-scoped. Cleanup must remove only those exact receipts, leave
the original Shells files at their original hashes, and return the installed app
to one Shells context with zero sessions. No push or publication is in scope.

Status: **chartered; live mutation waits on exact devbox and custody preflight.**

Preflight resolved `dev-brian` to the expected
`brian_theoai_ai@dev-brian`, generated nonce `27c74bfbcb3c`, and confirmed the
installed app still shows only the original Shells context with zero sessions.
The original six Shells files were inventoried by path, mode, owner, size, and
SHA-256 before any live context change.

Both disposable context sets are prepared under the private local root
`/private/tmp/tend-computer-use-e2e-27c74bfbcb3c`. All eight context entries and
views pass Tend's production `buildAndLoadContext` and
`buildContextViewModule` paths. Their aggregate sorted file-manifest SHA-256 is
`f78ce28054fe7421aa8581c0798dff644422863c72a3444567377cca89a93025`.
Source audit confirms every remote context names `dev-brian` plus zellij, every
model session pins `gpt-5.6-terra` plus `medium`, the workflow uses only
ordinary `sessions.spawn` and `sessions.move`, and every model prompt explicitly
forbids agents/subagents.

The first SSH preflight stopped before its remote script ran. The configured
IAP proxy could not refresh the active `brian@theoai.ai` gcloud credential in a
non-interactive process and requested `gcloud auth login`. Therefore the nonce
remote root was never created, no context was installed, no Tend or terminal
session was spawned, and no model call occurred. Reauthentication is the only
current blocker; Tend, the fixtures, and the existing user context remain
unchanged.

Status: **locally ready and production-build-valid; awaiting Brian's gcloud
reauthentication before the first devbox or live-context mutation.**

An automatic continuation revalidated the exact checkpoint: the fixture
manifest hash is unchanged, the live contexts root still contains only Shells,
and Computer Use still sees Shells with zero sessions. A second exact SSH
preflight met the same expired-IAP-credential refusal before any remote script
ran. The remote nonce root therefore still does not exist and there has still
been no remote context, terminal, or model activity.

The independent local Shells leg is now wholly green through Computer Use. The
installed app's `Open shell` button created one real session; its card showed
`RUNNING`; `Open Shell` opened the built-in take-over window; and Computer Use
typed an exact marker through the live terminal. The rendered terminal printed
`TEND_SHELL_E2E_27C74BFBCB3C` and returned to the `brian-mac` login prompt.
Computer Use then used the card's `Kill Shell` affordance. A fresh UI tree and
the revision-3 daemon canvas snapshot both show Shells back at zero sessions,
with no frame or connection issue. Screenshot evidence is
`/private/tmp/tend-computer-use-e2e-27c74bfbcb3c/evidence/shells-takeover.png`,
72,717 bytes, SHA-256
`97044a4eb3be643a058b4756c6428acd5873221eee86635c5653e44707858f42`.

Status: **Shells E2E complete and cleaned; the four devbox contexts plus the
disposable moving-session workflow remain gated only on gcloud reauthentication.**

The optional read-only Fable 5 xhigh review was also attempted with only
Read/Grep/Glob and explicit bans on writes, shell, networked product tools, and
subagents. Claude Code stopped before reading any file because its own session
is logged out. That optional consultant is not a product-test dependency and
made no change; the required blocker remains the devbox's expired gcloud/IAP
credential.

The strict third-turn blocker audit found the same condition again. Computer
Use still shows the healthy installed app with exactly Shells and zero
sessions; all six original Shells hashes remain byte-for-byte equal to the
pre-smoke inventory; the disposable fixture manifest remains
`f78ce28054fe7421aa8581c0798dff644422863c72a3444567377cca89a93025`;
and no disposable directory has entered the live contexts root. The third exact
`ssh dev-brian` attempt was again stopped by gcloud's IAP proxy before the
remote script ran: the active account's refresh requires interactive
`gcloud auth login`.

This is now a genuine external-state impasse. The only completed product leg is
Shells. Workers, Planner, PR Babysitters, PR Reviewers, the Terra-medium calls,
the moving-session workflow, and their final cleanup remain explicitly
unproven—not narrowed out of the goal. Resume from the preserved nonce root
after Brian reauthenticates gcloud; no fixture regeneration or Shells rerun is
needed.

Status: **goal blocked after three consecutive audits on expired gcloud/IAP
authentication; local app and user context are clean, and the exact prepared
fixtures remain ready.**

## 2026-08-09 — devbox credential-exposure stop

Brian refreshed gcloud and the IAP connection opened. The resumed preflight
then exposed a lead-authored SSH quoting defect: `ssh` concatenated the remote
argv, so the intended `sh -c 'set -eu …'` script reached the remote shell as a
bare `set` command followed by separate lines. Bare `set` printed the remote
shell variables into captured tool output. That output contained three
sensitive credentials by environment-variable name: `FIREFLIES_TOKEN`,
`PI_ANTHROPIC_API_KEY`, and `PI_OPENAI_API_KEY`. Their values are deliberately
not reproduced here and must be rotated before any further use.

The remote command did create the nonce root and clone michiadas at
`daec7d12f526eb045deb8bea6727e0e767e5dbc3`. Pi 0.80.3 was present, but zellij
was not on the observed PATH before the stop. No context was installed, no
Tend/terminal session was spawned, and no model call occurred. A cleanup-only
command verified the exact root was owned by `brian_theoai_ai`, deleted only
`/tmp/tend-computer-use-e2e-27c74bfbcb3c`, and printed `clean`; it repeated the
same argv-quoting disclosure before cleanup, so SSH use is stopped completely.

Future remote scripts must be provided as script input to `sh -s` (or another
mechanism that preserves one explicitly quoted command string), never as a
multi-line `sh -c` argv passed through `ssh`. Before resuming, rotate all three
exposed credentials. After rotation, first prove a no-secret preflight and find
the devbox-owned zellij executable without reading or changing terminal or Pi
configuration.

Status: **security stop; exact remote smoke state is clean, local fixtures and
Shells remain clean, and no SSH or model use may resume until the three exposed
credentials are rotated.**

## 2026-08-09 — all-context installed-app E2E green; Computer Use approval stop

Brian explicitly chose to finish the goal before rotating the three exposed
credentials. Remote execution switched to a local script fed on stdin to
`/bin/sh -s`; the corrected preflight emitted only selected versions and
receipts: Pi 0.80.3, devbox zellij 0.44.1, Git 2.43.0, and a clean nonce-scoped
michiadas checkout at `daec7d12f526eb045deb8bea6727e0e767e5dbc3`. It emitted
no environment variables or secrets.

The four validated disposable contexts were copied beside the untouched Shells
directory and discovered by the installed `/Applications/Tend.app`. Computer
Use observed all five shipped product contexts and exercised every distinctive
flow:

- Shells: `Open shell`, running card, built-in take-over, terminal marker, and
  `Kill Shell` cleanup (completed in the prior checkpoint);
- Workers: automatic remote session and agent card
  `E2E_WORKERS_27C74BFBCB3C`;
- Planner: grouped `TEND 0.1.7 E2E` ticket, Computer Use `Plan` click, and agent
  card `E2E_PLANNER_27C74BFBCB3C`;
- PR Babysitters: two-session `STACK #901 · 2 PRS`, `on #901` nesting, CI
  cards, and agent card `E2E_BABYSITTER_27C74BFBCB3C`; and
- PR Reviewers: waiting card, Computer Use `Review` click, disabled Review
  state, context-card transition to `reviewing`, and agent card
  `E2E_REVIEWER_27C74BFBCB3C`.

Revision 30 of the installed daemon's real canvas stream contains all four
exact agent markers, `terra` / `medium` / `michiadas` chips, remote machine
`brian_theoai_ai@dev-brian`, terminal `zellij`, and null frames. The screenshot
evidence is:

- all-context final canvas: 128,050 bytes, SHA-256
  `276260f686db2117307c0217c911df7c80fc8f7479513c6fc3cdb0982be475dc`;
- Workers filtered marker: 71,853 bytes, SHA-256
  `644ec7e2d43869c244b9e591e6c8196b1f4b3477a4ef7dd56c7b8249ebd22994`;
- recovered pre-action canvas: 114,692 bytes, SHA-256
  `d3a0db341eebcc181fcd6e976ce82a84e239508cbbd6ba900368159727c38499`;
  and
- Shells take-over: 72,717 bytes, SHA-256
  `97044a4eb3be643a058b4756c6428acd5873221eee86635c5653e44707858f42`.

The IAP/ControlMaster path intermittently projected the shared machine as
unreachable, then recovered without losing sessions, draws, or markers. Fresh
daemon snapshots at revisions 17, 30, and 55 were frame-free; the live Tend
ControlMaster and IAP process remained present. This transient reconnection is
a product observation to retain, not a reason to discount the green UI and
agent proofs.

Cleanup began through Computer Use: Workers' `Kill` returned its context to zero
sessions. At that point two fresh full-path Computer Use reads waited for
approval and then returned `Computer Use was not approved to use Tend`; the
bundle-id retry was correctly refused as ambiguous because build artifacts
share the id. No coordinate click or direct mutation was substituted. Four
all-context sessions remain (Planner one, Babysitters two, Reviewer one), the
four disposable context directories are still live, and the workflow contexts
have not been installed. The next safe action is for Brian to approve Computer
Use access to `/Applications/Tend.app`; then kill the four visible sessions,
install and drive the moving-session workflow, and complete exact cleanup.

Status: **all five context flows are green; cleanup and the workflow proof are
paused on Computer Use approval, with exact remaining live state recorded.**

Brian added a post-functionality direction: once the remaining session cleanup,
moving-session workflow, and exact restoration are wholly green, run a Fable 5
UI audit against the real installed-app screenshots and user flows, then make a
bounded UI fix pass where the audit finds clear improvements. This is explicitly
sequenced after functional proof so visual changes cannot obscure current
runtime behavior or reconnect findings. Claude Code must be logged in before
that optional consultant pass; its earlier logged-out state remains unchanged.

## 2026-08-09 — moving-workflow proof exposed duplicate native sidecars

Computer Use approval resumed. The remaining Worker, Planner, two PR
Babysitter, and PR Reviewer smoke sessions were killed through their real UI
controls. The merged daemon stream reached revision 152 with every one of the
five contexts frame-free and at zero sessions. The four disposable matrix
contexts were then removed; their complete sources remain under the private
nonce fixture root. After one explicit UI reconnect, the installed app and
revision-8 stream returned to the original Shells-only, zero-session baseline.

The four Receipt Archaeology workflow contexts were installed and discovered.
The Intake CTA spawned one ordinary coordinator plus two ordinary sibling Tend
sessions; no Codex or Pi subagents were used. Computer Use captured both worker
cards together in Prove, and later in Done with agent markers
`RECEIPT_MAP_27C74BFBCB3C` and `CANVAS_PROOF_27C74BFBCB3C`. Revision 33 names
the final worker ids `sess-f648a029-7773` and `sess-7711911c-df20`, both alive
on `brian_theoai_ai@dev-brian` through zellij, while coordinator
`sess-46581b47-3c5e` remains in Intake. Evidence is preserved as
`workflow-prove.png` and `workflow-done.png` under the nonce evidence root.

This run also produced a stale partial canvas during sidecar replacement, so it
is not yet accepted as the final workflow proof. Process inspection found two
live `/Applications/Tend.app` sidecars under the same native parent, started
four seconds apart with identical socket argv. Both held Unix sockets named
`tend.sock`; pid 66827 owned the current lock while pid 66762 remained alive on
its unlinked predecessor. The native coordinator's exact decision table treats
a refused socket more than three seconds after spawn as permission to spawn
again, even when its own first child is still reconciling slow SSH contexts.
The installed crash report at 22:49 is older than this 23:46 duplicate and is
not being conflated with it. A 960-build isolated workflow stress loop passed,
falsifying a deterministic workflow-module or simple Bun-build accumulation
failure.

The regression test
`an_unconfirmed_spawn_is_not_duplicated_after_the_time_grace` is RED with the
observed decision `Spawn` instead of required `WaitForSpawn`. Implementation is
paused at the required TDD design checkpoint. The preferred bounded fix is to
retain the exact spawned `Child` in the native coordinator, wait while it is
actually alive regardless of elapsed time, retry immediately if it exits, and
release the handle once matching health is served. A fixed longer grace is
simpler but delays crash recovery and remains racy; an early cross-process
startup-lock/health protocol is stronger across native-app restarts but is a
larger interface change than this observed same-parent bug requires.

Status: **five-context matrix is green and cleaned; workflow behavior reached
Done but final acceptance/cleanup waits on the duplicate-sidecar fix, rebuild,
installed-app rerun, and exact restoration.**

## 2026-08-10 — memory leak root cause fixed; release verification in progress

Brian stopped the installed app after Activity Monitor reported roughly 100 GB
of Tend memory. The native crash report confirmed this was not ordinary WebView
growth: the daemon's Bun bundler thread had accumulated about 101.4 GB of
writable VM, including 98.8 GB attributed to IOAccelerator, while its resident
set at the eventual crash remained much smaller. A bounded reproduction using
the four workflow contexts then proved resident growth too: the daemon began at
36 MB, gained roughly 50 MB per reconcile iteration, and crossed 1,056,720 KB
RSS after iteration 20 of the 40-iteration / 960-operation workload.

Component probes narrowed the retention to transfer fingerprinting. Rebuilding
160 context views added only 21 MB RSS and 80 activation builds added 12 MB,
while 50 transfer fingerprints added 626 MB. The retained memory comes from
repeated `Bun.build` resolver-graph scans in the long-lived Bun 1.3.5 daemon;
with five contexts polled every 500 ms, that path amplified quickly.

The bounded fix keeps the existing discovery and transfer semantics but makes
the expensive graph collector a disposable resource boundary. One short-lived
worker fingerprints the complete ordered directory batch for each reconcile
pass; one worker likewise collects a requested transfer snapshot. The compiled
sidecar now enters through a small router that runs either the long-lived daemon
or that worker, so macOS and the shipped Linux bundle use the same behavior.
Views and activations remain in-process because their isolation probes did not
justify extra process churn.

The new worker tests cover stable batch ordering and enforce less than 96 MB of
caller RSS growth across 15 repeated fingerprints. The original exact stress
workload is now green: all 40 iterations completed at 68,608 KB RSS, only
31,824 KB above baseline, with 33,936 KB total VSZ growth. A sequencing test
then caught one real regression from placing the batched scan before local
removal admission; the ordering has been restored, and the focused queued-
reload/removal test passes again. Full test, packaging, installed-app memory,
and Computer Use acceptance gates remain in progress.

Status: **memory RED/GREEN is proven in source mode; completing full release
gates before installing and visually driving the fixed `/Applications/Tend.app`.**

## 2026-08-10 — installed launch exposed and fixed cross-process startup

The first memory-fixed release bundle passed signature and byte-identity checks
and replaced `/Applications/Tend.app`. Computer Use launched that exact path.
The daemon stayed at a bounded 64–76 MB RSS, but the UI truthfully reported a
lost local service while boot reconciliation was blocked behind a stale devbox
provisioning lock left by the forcibly killed run. Read-only exact inspection
found lock holder PID 231812 and the pre-fix remote daemon PID 3499017 under
`/tmp/tend-daemon-2077308452`. Both were revalidated by uid, lock contents,
inode/mode, executable, and complete argv, then retired with TERM. Their lock
and socket endpoints disappeared; zellij sessions and all user configuration
were left untouched.

Quitting and immediately reopening the app through Computer Use during that
slow startup exposed a second, distinct duplicate: the retained native `Child`
prevents duplicates only within one shell process. A new shell had no child
handle and, because the daemon previously wrote its PID lock only after serving,
spawned a second sidecar while the first was still reconciling. This made the
previously deferred cross-process seam a demonstrated requirement.

The strengthened implementation reuses the existing PID lock and wire shape.
After the state writer establishes the private directory, the daemon claims the
lock exclusively before adapters, SSH, discovery, or reconciliation. A live
owner is preserved, a dead strict owner can be reclaimed, and malformed custody
fails closed. The native coordinator treats that live lock as startup in
progress across app restarts. The native canvas bridge now waits cancellably
while the lock proves the starter alive, connecting when its socket appears;
if ownership dies or becomes unprovable, the established bridge failure path
remains in force. No user or SDK signal was added.

The arc's RED tests covered an absent lock-claim API, absent native live-lock
recognition, and the canvas bridge abandoning a delayed live starter. GREEN is
now 1,195 Bun tests, 69 native tests, and all three TypeScript projects. The
original memory stress and packaged 500 ms poll proof remain green. The source
and remote old processes are clean; rebuilding/reinstalling this strengthened
artifact and repeating the Computer Use launch/relaunch proof are next.

Status: **memory and same-/cross-process startup regressions are fixed in source
and fully gated; the installed app still needs the strengthened rebuild and
real Computer Use acceptance rerun.**

The strengthened release build then completed and passed deep signature
verification. Its installed sidecar and release-bundle sidecar are byte-for-byte
equal at SHA-256
`4598f92f7091a77cc0c39da28d9793f369429c7fd924f78e7f781c981cd8fa87`.
No Tend native or daemon process was alive during replacement, and the final
artifact now occupies `/Applications/Tend.app`. The pre-fix and intermediate
apps remain only as temporary recoverable backups pending acceptance.

The decisive Computer Use launch could not start because macOS is locked and
automatic unlock failed. No alternate UI mechanism was used. Resume by
unlocking the Mac, then launch the exact installed path through Computer Use,
quit/relaunch it once during slow devbox provisioning, prove one sidecar and a
cancellable Opening state, and continue the workflow smoke/cleanup matrix.

Status: **final signed app installed; Computer Use acceptance paused solely on
the locked Mac before the first UI action.**

## 2026-08-10 — terminal-parity fixtures ready; lock-screen stop confirmed

The installed artifact was revalidated while the UI was unavailable. Its
sidecar remains byte-for-byte equal to the signed release-bundle sidecar at
SHA-256
`4598f92f7091a77cc0c39da28d9793f369429c7fd924f78e7f781c981cd8fa87`.
There is no local Tend native process, daemon process, PID lock, or socket, so
the eventual Computer Use launch will begin from an unambiguous local runtime
baseline.

A separate tmux copy of all four matrix contexts and all four Receipt
Archaeology workflow contexts now sits under the nonce-scoped private fixture
root. Only those disposable copies select `tmux()`; the original zellij copies
still select `zellij()`. Workflow dwell times are 20 seconds in both variants
so Computer Use can visibly capture Intake, Inspect, Prove, and Done without
changing production behavior or any public interface. All 16 context/view
pairs pass Tend's production `buildAndLoadContext` and
`buildContextViewModule` paths.

The stdin-fed, no-environment devbox preflight reported Pi 0.80.3, tmux 3.4,
the login environment's `/home/brian_theoai_ai/.local/bin/zellij` 0.44.1,
the user's existing zellij config present without reading or changing it, and
Git 2.43.0. The nonce checkout is clean at
`daec7d12f526eb045deb8bea6727e0e767e5dbc3`; no remote Tend daemon or PID lock
is live. The prior daemon state document remains for honest reconciliation,
and no terminal session or user configuration was killed, moved, installed,
or rewritten during preflight.

Computer Use then retried the exact `/Applications/Tend.app` path three times,
including after a bounded wait. macOS remained locked and automatic unlock was
unavailable every time. This is a physical UI precondition, not an
implementation ambiguity: terminal-driven app control would invalidate the
requested true-E2E proof. Resume after Brian unlocks the Mac; first prove the
slow-start quit/relaunch single-sidecar invariant and bounded RSS, then run the
full tmux matrix/workflow, clean it, and repeat the same proof with the devbox
zellij installation.

Status: **implementation, signed install, and both terminal fixture sets are
ready; the active E2E goal is blocked only on the locked Mac.**

## 2026-08-10 — cross-process launch green; packaged Linux worker re-entry fixed

After the Mac was unlocked, Computer Use launched the exact installed
`/Applications/Tend.app`, quit it during slow provisioning, and relaunched it.
The original sidecar remained alive and the new native shell did not spawn a
duplicate: the early PID lock continued to name the original sidecar while the
UI stayed in its cancellable Opening state. This proves the cross-process
startup fix through the installed app, not only through unit tests.

That acceptance run exposed a separate packaged-Linux-only defect. Context
discovery runs in a disposable worker to keep `Bun.build` allocations outside
the long-lived daemon, but the Linux runtime launcher dynamically imports an
external daemon bundle. The worker inferred its re-entry path from `Bun.main`,
which named the compiled launcher rather than the imported bundle, so remote
discovery failed with `The context discovery worker stopped unexpectedly` and
the sidecar repeatedly reprovisioned.

A behavioral RED test now launches the real compiled Linux router, imports an
external bundle, and asks that bundle to spawn its discovery worker. The fix is
an internal-only handoff: the launcher publishes the strictly validated
absolute external-bundle path under a private global symbol, and the worker
client uses that exact bundle for worker-mode re-entry. Native compiled and
source-mode launches are unchanged, and no public interface or Tend context
contract changed. The focused launcher tests pass 2/2. The complete gates are
now 1,196 Bun tests, 69 Rust tests, and all core, UI, and example TypeScript
checks. The sandbox alone denied Unix-socket binds; the exact affected tests
were rerun with normal local permissions and passed.

The rebuilt, deeply signed app replaced `/Applications/Tend.app`. Installed
and release artifacts are byte-identical: the macOS sidecar SHA-256 is
`1375f38ad43367a834a850e3a86de76b8246463e29cb6dc8e863dd81768e009a`
and the Linux daemon-bundle SHA-256 is
`ad0dc98e3f64c5ba3c4b21f5568ed597d5efb4b58f5ab8406946514960ab96b4`.
The devbox activated that fixed bundle and its daemon became ready at roughly
86 MB RSS. A production-protocol probe streamed revision 86 and loaded all four
workflow context views successfully.

One diagnostic termination had left its exact remote provisioning shell
orphaned under PID 3108164. Its token, uid, PPID, executable, argv, hardlinked
candidate, and lock were all revalidated before TERM; its trap removed both
artifacts. No user terminal session or config was touched. A successful update
run briefly reached roughly 417 MB local RSS while validating the compressed
103 MB Linux runtime; the subsequent clean sidecar started around 88 MB. The
functional smoke will keep sampling steady RSS so a one-time update high-water
is not confused with the former unbounded leak.

The app is now in a clean native-owned restart. Its workflow cards initially
reported the truthful Uploading state while reclaiming the prior SSH forward.
Next is to prove Ready plus one bounded sidecar, clean any stale disposable
sessions through the UI, then run the full tmux and zellij matrices.

Status: **installed launch/relaunch and packaged worker fixes are green; the
Computer Use terminal-parity matrix is in progress.**

## 2026-08-10 — quiet canvas stream fixed; first installed Shells proof green

The installed app reached one native process and one sidecar, with the local
sidecar steady around 93–104 MB RSS over fourteen minutes and the provisioned
devbox daemon around 69 MB. The production protocol returned the merged
snapshot and all four installed workflow views. Through Computer Use, the real
Shells card opened a managed shell, the user-facing terminal visibly printed
`E2E_SHELLS_27C74BFBCB3C`, and the card's own Kill control returned Shells to
zero sessions. The stale workflow coordinator was likewise killed through its
card, returning Intake to zero sessions.

During that proof remote cards periodically fell from healthy to the truthful
unreachable state even though the SSH master and daemon remained live. Direct
local and forwarded stream probes isolated an `ECONNRESET`: Bun 1.3.5 was
destroying a quiet raw Unix HTTP response at its server idle timeout. The
existing per-request timeout override did not protect this client/runtime
combination.

A raw `node:net` regression test now uses the native bridge's request framing,
reads revision 1, remains idle for 22 seconds, and then requires revision 2 on
the same socket. It was RED because the connection was destroyed, and is GREEN
after disabling the private Unix server's global idle timeout. Explicit Tend
shutdown still force-closes accepted connections. The redundant per-request
override was removed, leaving one policy at the server boundary. This changes
internal transport lifetime only; no context, SDK, or UI interface changed.

The full post-fix gates are 1,197 Bun tests with zero failures, 69 Rust tests
from the preceding native gate, and clean core, UI, and example TypeScript
checks. Architecture documentation now records both the quiet-stream policy
and the Linux launcher's private external-bundle handoff for worker re-entry.

Status: **the source fix and Shells E2E are green; rebuilding and installing
this final stream fix precedes the complete tmux and zellij matrices.**

## 2026-08-10 — architecture checkpoint: generation and lifecycle were conflated

The final rebuilt app was deeply signature-valid and byte-identical to its
release bundle. Its macOS sidecar stayed bounded around 73–86 MB and launched
as exactly one native process plus one sidecar. The UI briefly recovered the
remote workflow cards, then returned to unreachable after the old devbox
daemon's quiet-stream timeout. Exact manifest inspection proved the rebuilt
Linux bundle had not activated: the installed desired digest was
`4d9f3c4296ef22b5daab37ae979171529ebf59f3918adc021dc5265e7c49328d`,
while the active devbox generation remained
`ad0dc98e3f64c5ba3c4b21f5568ed597d5efb4b58f5ab8406946514960ab96b4`.

The root cause is architectural. `TEND_BUILD_ID` is the product version
`0.1.7`, so two different same-version bundles are indistinguishable to health.
The provisioner sees the old daemon as matching and skips artifact convergence.
Then every stream EOF re-enters `machine.daemon()` and the complete uncached
provisioning path—platform probes, transaction lock, recovery, GC, and
forwarding—only to reach the same incorrect match. Product/protocol
compatibility and deployable generation are one identity, while slow control
plane convergence and ordinary data-plane reconnect share one operation. No
module owns the complete per-machine lifecycle.

Brian stopped further implementation and requested an architecture reset.
Claude Code Fable 5 / high independently reviewed the original spec,
architecture, implementation, and tests using only Read/Grep/Glob. It verified
the diagnosis and recommended two identities plus one deep per-machine
supervisor. The SSH manifest remains transaction truth; an optional generation
on the private health wire would make the running daemon's active generation
observable. A supervisor would own desired/active generation, one channel,
stream/backoff, convergence scheduling, and shutdown. A healthy stream
reconnect would perform zero remote provisioning commands.

This recommendation changes no user-facing SDK, context, command, terminal,
UI, or product copy, but it does change the internal health wire and internal
module interfaces. Implementation and both E2E matrices are paused for Brian's
explicit decision. The installed app was quit through Computer Use; its
retained sidecar was proven against its exact PID lock, uid, executable, and
argv, then cleanly terminated. Its socket and lock disappeared.

Status: **runtime and implementation are paused at an internal-interface
architecture decision; no further patch or smoke work is underway.**

## 2026-08-10 — supervisor refactor approved; Slice 0 characterization green

Brian approved the internal generation wire and per-machine supervisor
architecture. The goal service could not replace the earlier system-blocked
E2E goal without falsely marking unfinished work complete, so the approved
architecture objective is recorded in the active task plan and in this ledger.
Two Sol/xhigh builders received their own bounded goals: one owns generation
identity, and one owned lifecycle characterization only. A third read-only
goal is evaluating how to avoid decompressing and retaining the 103 MB Linux
runtime per machine merely to learn the desired generation.

The characterization builder changed only `src/remote-contexts.test.ts`. Its
single coordinator-level scenario locks first-contact-only provisioning
narration; last-good title, draw, live session, view, and frame behavior;
canonical reconnect copy; 100 → 200 backoff and reset after a successful open;
semantic view retention/pruning; and joined shutdown. It deliberately does not
assert `daemon()` / provisioning call counts or SSH command sequences, so the
known reconnect implementation remains free to move behind the supervisor.
The lead independently reran the focused suite: 43 pass, 0 fail, 223
expectations. The event-loop polling ceiling was widened from 20 to 100 turns
after review to reduce refactor-time scheduling flakiness without changing any
behavior.

Persistent Claude Code Fable session
`45e6d7f0-0b63-4a21-aea3-8678ba2d4f10` is now the read-only reviewer for every
slice. Fable returned GO on Slice 0 with zero MUST findings. It recorded one
sanctioned future test adjustment: if the supervisor cancels an active backoff
during shutdown, remove the current assertion that stop must remain pending,
while retaining proof that shutdown joins all owned work. It otherwise found
the baseline sufficient and correctly free of implementation-level
provisioning assertions.

Status: **Slice 0 is green and reviewed; Slice 1 generation identity is in
RED/GREEN implementation, with supervisor production work still held.**

## 2026-08-10 — exact Linux artifact descriptor built; private generation wire green

The approved architecture objective is now the working plan: establish exact
artifact identity and bounded remote deployment, separate convergence from
ordinary stream reconnect, then introduce one per-machine supervisor that owns
the complete lifecycle. The system goal service still retains the interrupted
Computer Use matrix as `blocked` and refuses a replacement until that unfinished
goal is marked complete. It has not been falsely completed; this ledger and the
task plan are the source of truth for the approved replacement objective.

Fable 5 / high reviewed the descriptor design before implementation. Its key
constraints were: one canonical generation recipe shared with the SSH manifest,
strict size caps owned by the decoder, build-time proof that the compressed
runtime expands to the exact built executable, bounded expansion on the remote,
and an explicit deployment-only boundary before supervisor work. It also required
`head` plus an actual behavior probe before relying on the remote expansion cap.

The first build-only slice now emits a 340-byte packaged
`tend-linux-x64.artifact.json`. The descriptor strictly names SHA-256 and byte
length for the compressed runtime, expanded runtime, and daemon bundle. A fixed
golden test pins the generation recipe to the canonical two-line active manifest.
The real build produced a 40,044,507-byte archive, 103,699,408-byte runtime, and
228,938-byte bundle with generation
`7b24699d76144c2dd490fcde9f4c9db77cb9ce59d3ec64b01a98da5d1310760c`.
No long-lived daemon decompresses or retains the 103 MB runtime in this slice.

The private daemon health and hello wire may now carry that strict lowercase
64-hex generation. Legacy and local daemons omit it; unknown or malformed values
fail closed, and Rust preserves strict unknown-field rejection. Generation is
not yet used to converge or replace a daemon, so this checkpoint cannot create
the dangerous reconnect-to-deployment coupling that the supervisor refactor is
intended to remove.

Independent gates are green: 78 focused Bun tests with 791 expectations, all
core/UI/example type checks, and 21/21 Rust daemon tests using real Unix-socket
fixtures. Fable is reviewing the combined descriptor and private-wire evidence
in persistent session `45e6d7f0-0b63-4a21-aea3-8678ba2d4f10` before the next
builder receives bounded remote-deployment plumbing.

Status: **descriptor/build generation and the optional private wire are green;
remote descriptor consumption remains held for Fable's checkpoint review.**

Fable completed that checkpoint with **GO for Descriptor Slice B**. It confirmed
the descriptor caps, build correspondence proof, single TypeScript generation
recipe, Rust wire strictness, and acceptors-before-emitters ordering. Its one
MUST finding is now in Slice B: `healthBuild` must accept the optional generation
with the same strict dual-key shape as the stream client before any deployed
daemon emits it. The slice also owns a shared TypeScript/Rust generation verdict
table and correction of a stale Rust comment about optional build identity.
The build-only comparison was simplified from a 103 MB JavaScript element walk
to native `Buffer.compare`; 11 focused tests and all type checks remain green.

The Slice B builder's scoped goal excludes generation matching/replacement,
daemon generation emission, supervisor interfaces, and all public surfaces. It
owns only private descriptor plumbing, pre-mutation digest checks, proven remote
bounded expansion, exact post-expansion promotion gates, manifest-format
cross-checks, adversarial cleanup tests, and removal of obsolete local runtime
decompression. The next Fable checkpoint occurs before convergence work begins.

## 2026-08-10 — Descriptor Slice B green and Fable-approved

The private descriptor path now runs from Tauri resource resolution through the
local sidecar into the SSH gateway. One lazy 1 KiB descriptor decode is shared
across every machine in that daemon lifetime; successful and rejected reads are
both cached, preventing a changed package path from splitting a fleet across
different artifact facts. Archive and daemon-bundle reads reuse the existing
inode/mode/size-safe package reader and the decoder-owned cap constants.

Provisioning no longer expands the Linux runtime locally. Before any
artifact-driven remote mutation, the carried archive and daemon bundle must
exactly match the descriptor's byte lengths and SHA-256 digests. The remote
preflight now proves `head -c` behavior. Expansion writes at most the declared
runtime size plus one byte, then exact size and digest are the promotion gate;
the code documents why POSIX pipeline status cannot be trusted. Adversarial
understatement and truncation cases fail and execute stage cleanup. The obsolete
local `gunzipBounded` helper, its test, and the retained 103 MB allocation are
gone.

The shell manifest writer is executed in a test and its output is byte-compared
with the single TypeScript manifest recipe. Recovery and promotion validators
are pinned to the same canonical size and exact two-line content. A shared
TypeScript/Rust verdict table now owns the lowercase 64-hex generation rule.
Provisioner health accepts only the exact legacy key set or the exact extended
key set carrying a valid generation; it still does not compare generations.

Lead review found a strict-wire edge case after the builder's first green:
Serde `Option<String>` erased the distinction between a missing legacy identity
field and a present JSON `null`. A reusable `StrictOptionalString` now defaults
only when the field is absent; present `buildId` and `artifactGeneration` values
must be strings, so null/non-string values fail decode just as they do in
TypeScript. The Rust test was RED on both null cases and is now green.

Fable returned GO with no MUST findings. Its one SHOULD (prove rejected
descriptor reads remain cached) and one small constant-deduplication NICE were
both applied; the new cache test asserts behavior rather than Promise/Error
identity. The same persistent Fable session is performing a final delta check
of those changes before Slice C starts.

Independent gates are green: 258 focused Bun tests with 1,674 expectations,
all core/UI/example type checks, 21/21 Rust daemon tests with real Unix sockets,
`cargo check`, and scoped diff checking. The builder's intentionally narrower
final matrix was 185 Bun tests. Its scoped goal was created before edits and
completed only after Fable's GO; no convergence, supervisor, commit, staging,
installation, or live Tend process was introduced.

Status: **Descriptor Slice B is behaviorally green and reviewed; exact
generation convergence remains held for the final Fable delta confirmation.**

Fable's final delta review returned **FINAL GO for Slice C**. It confirmed the
strict missing-versus-null wrapper closes a real Rust/TypeScript divergence,
the rejection-cache test is behavior-focused, and the shared cap constants have
one owner. Descriptor Slice B is closed.

Generation convergence is intentionally split again. Slice C1 has its own
Sol/xhigh builder goal and may only capture generation once from the exact
owner-held active manifest during remote daemon startup, then emit the already
accepted optional field. It cannot compare identities, replace a daemon, alter
stream reconnect, rename the machine boundary, or introduce supervisor work.
Fable will review that observation-only slice before Slice C2 is allowed to make
generation actionable behind an explicit deployment-only boundary.

## 2026-08-10 — C1 captures active generation once at daemon startup

Slice C1 now makes the running remote daemon an honest witness of the active
transaction it started from. A new deep `stable-regular-file` seam owns the
O_NOFOLLOW, bounded exact read, fd restat, standing-path restat, and complete
inode/metadata continuity proof. The packaged-artifact reader now supplies only
its permission/error policy to that seam, removing its duplicate TOCTOU reader.
A deterministic custody test replaces the standing path after the fd is open
and proves the read is refused.

Remote startup requires one private absolute `--artifact-manifest-path`. Capture
is the first rollback-owned boot operation after SIGTERM/SIGINT ownership is
installed and before writer, pid lock, socket, or server publication. The file
must be a current-uid regular file with exact mode 0600, canonical manifest byte
length, stable custody, fatal UTF-8, and the exact two-line manifest grammar.
Only the derived branded 64-hex generation survives capture; health and hello
reuse that value and never read `active/` again. Local daemons require no
manifest and continue to omit generation.

The remote launcher now carries the active manifest path. Normal retirement,
damaged-active recovery retirement, and failed-start cleanup all include that
same flag/path in their exact `/proc` argv proof. Real-process tests launch the
remote sidecar, observe the generation on health and hello, atomically replace
the manifest, and prove both surfaces keep reporting the captured generation.
Eight startup-refusal scenarios prove no socket is published for missing,
relative, malformed, public, or symlinked manifest custody.

Independent C1 gates are green: 186 focused Bun tests plus the new custody seam
test, all core/UI/example type checks, and scoped diff checking. Fable returned
GO and confirmed the prior capture-once/never-lazy MUST is fully satisfied, with
no comparison, replacement, reconnect, supervisor, or public-interface leakage.

Fable identified one deliberate cutover boundary: the currently running pre-C1
devbox daemon has no manifest argv, so the new exact identity scripts correctly
refuse to signal it. We will not add a temporary legacy signaling arm. Brian
already authorized deleting old Tend versions; before C2 convergence is used in
the controlled install, the old daemon must be revalidated against its exact pid
lock, uid, executable, and old argv, then manually TERMed. This is now a hard
cutover prerequisite, preserving the rule that production code never signals an
ambiguous process.

Status: **C1 is green and Fable-approved; its final custody-test and clean-cutover
decision are in a same-session delta check before C2 starts.**

Fable's delta check returned **FINAL GO for closing C1**. It confirmed the new
standing-path swap test is a deterministic TOCTOU behavior proof and the manual
cutover decision satisfies the pre-C1 retirement MUST. The cutover prerequisite
is blocking: if the old pid lock/uid/executable/argv do not match exactly, stop
and investigate rather than signal. The C1 builder's scoped goal is complete
(229,989 tokens over about 16m53s); final focused evidence was 136 Bun tests with
800 assertions, all TypeScript projects, the exact Rust local-argv test, and
clean scoped diffs.

Status: **C1 is closed. C2 may add exact comparison only together with the
explicit deployment-only boundary; stream reconnect may not reach replacement.**

## 2026-08-10 — C2 exact convergence behind an explicit deployment boundary

C2 separates deployment convergence from data-plane reconnect. The internal
provisioner now exposes `deploy()` and a remote machine handle exposes
`deployDaemon()`; first contact and an unadopted retirement may cross that
control-plane boundary. Canvas-stream generations reuse their already adopted
channel client, so EOF and transient retry no longer re-enter SSH provisioning.
The lifecycle characterization was RED at four deployment calls and is GREEN at
one while preserving the last-good canvas, reconnect narration, backoff, view
custody, and joined shutdown behavior.

Remote health now decodes one strict identity containing product build and an
optional branded artifact generation. Desired generation is cached from the
small descriptor and derived only by the canonical `deriveArtifactGeneration`
owner. Adoption and newly-started readiness both require exact build and exact
generation. A same-build daemon with an absent or different generation is
replaced through the existing exact lock, uid, executable, active-manifest, and
argv transaction; malformed or extended identity remains ambiguous and is
never signalled. Wrong or absent generation after start executes the exact
failed-start cleanup.

Tests prove exact matches read descriptor metadata once with zero archive,
bundle, upload, or retirement work. Absent/different-generation replacements
force artifact installation and assert the exact descriptor-pinned bytes and
canonical manifest digests. Concurrent deployment deduplication and later
explicit re-probing remain intact, while multiple stream retries perform no
additional deployment action.

Independent C2 gates are green: 336 focused Bun tests with 2,152 expectations
across provisioning, SSH, channel/server, remote-context, hosting, and routing
surfaces; all core/UI/example TypeScript checks; and clean scoped diff checking.
The strengthened provisioner-only rerun is 24/24 with 98 expectations. No app,
devbox, installation, commit, staging, supervisor, or public-interface work was
performed.

The same persistent Fable session returned **GO**, with no MUST or SHOULD
findings. Its only NICE was to consider a shared identity decoder if a third
identity acceptor ever appears; no abstraction is warranted with the current
two acceptors.

Status: **C2 is closed and Fable-approved. The per-machine supervisor remains a
separate reviewed slice.**

## 2026-08-10 — one supervisor owns each canonical remote machine lifecycle

The supervisor slice replaces coordinator-owned deployment and stream retry
state with one internal `RemoteMachineSupervisor` per canonical machine id. The
coordinator installs that owner synchronously, with no await between map lookup
and insertion, so simultaneous authored aliases cannot create duplicate
deployment or stream loops. Its two control-plane entry points—first contact and
an unadopted persisted retirement—now call `connect()`; ordinary stream EOF never
calls deployment directly.

RED established the missing boundary first, then exposed the old behavior: two
simultaneous aliases produced two deployments/lifecycles, and shutdown remained
stuck behind a held non-cancellable retry sleep. A later lead review found a
smaller attempt-boundary race: an immediate `connect()` after an unavailable
result could arrive before the backoff controller existed and still be delayed.
A deterministic RED now pins that microtask gap. GREEN skips a not-yet-started
pause when an explicit next attempt is already pending, while a request arriving
after pause installation aborts that exact wait. All callers observing one
attempt share one promise; no waiter collection accumulates.

The supervisor alone owns stable channel adoption, stream generations, direct
reconnect, consecutive pre-open failure counting, escalation, the bounded
100/200/400/800/1600/2000 ms schedule, reconnect narration, fatal parking, and
cancel/join stop. Three consecutive attempts that end before `onOpen` make the
next action one explicit deployment; `onOpen` and successful deployment reset
both failure and backoff history. Aggregate deployment failure is preserved and
parked instead of blindly retried; an observing caller receives the exact error,
and a later explicit call may request one new convergence attempt. Cleanup-class
stream failure remains terminal and is propagated by stop.

Responsibility remains deliberately split. `RemoteDaemonProvisioner` still owns
the exact artifact transaction and was not changed. `SnapshotMerger` still owns
last-good bytes, ready-on-accepted-publication, and stale-stream rejection. The
coordinator still owns declarations, durable ownership, transfers, activation,
retirement, routing, and view-cache policy. Its single preparation hook warms
immutable view sources before supervisor publication and returns coordinator
pruning for immediately afterward. Initial successful contact therefore keeps
the existing one-time provisioning narration until a snapshot publishes;
recovery stays reconnecting until its recovered snapshot publishes.

Behavior evidence covers a durable initially unavailable declaration healing by
publishing a real snapshot without another coordinator call, healthy direct
reconnect with a transient pre-open failure and zero extra deployments,
three-failure escalation and reset, unavailable background convergence, exact
fatal observation/retry, canonical-alias deduplication, view warm/prune and
last-good preservation, retirement retry, held-backoff cancellation, in-flight
deployment cancellation through gateway stop, and cleanup failure propagation.

Shutdown order is now explicit: close/abort every supervisor, initiate
`gateway.stop()` immediately so an in-flight deployment can be released, join
all supervisors, drain admitted coordinator/ownership work, then inspect the
gateway outcome. Supervisors drop client, publisher, pending-attempt, backoff,
and parked-error references on stop. No app, devbox, provisioner, build, install,
stage, commit, or product/public-interface change occurred in this slice.

The same persistent Fable 5/high session returned **GO with no MUST findings**.
Its only NICE requested a one-line clarification that stream-attempt completion
is lifecycle-internal because explicit `connect()` already short-circuits on the
adopted client; that comment is applied. The stable pre-comment full Tend gate
was 1,232 tests, 0 failures, and 5,403 expectations across 76 files. The final
behavioral delta gate is 111 focused tests with 500 expectations, all
core/UI/example TypeScript projects, and clean scoped diffs; the lead owns one
non-overlapping full-suite rerun after this documentation-only delta.

The controlled-cutover prerequisite from C1 remains unchanged and blocking: the
pre-C1 devbox daemon lacks the manifest argv, so revalidate its exact pid lock,
uid, executable, and old argv before manually sending TERM. If any identity is
ambiguous, stop and investigate; production code must not signal it. Only after
that clean retirement may the new generation-aware supervisor be exercised by
the installed app.

Status: **the per-canonical-machine supervisor is behaviorally green and
Fable-approved; controlled cutover and live Computer Use remain later arcs.**

## 2026-08-10 — stable architecture verification before cutover

With every architecture builder stopped and no edits occurring during the
run, the lead reran the complete Tend suite as the authoritative post-review
gate. It passed **1,233 tests across 76 files, 0 failures, and 5,404
expectations** in 124.82 seconds. This includes the deterministic supervisor
microtask-race regression, exact-generation provisioning and adoption,
deployment-versus-reconnect behavior, SSH and daemon custody, remote hosting
and routing, tmux and Zellij adapter contracts, UI transport and rendering,
and all five shipped example contexts.

This supersedes the earlier pre-comment full-suite count and closes the
supervisor implementation slice without relying on partial output from a
compacted test process. No app, devbox, installation, staging, or commit work
occurred during this verification.

Status: **architecture implementation is stably green; controlled rebuild and
exact old-daemon cutover are now the active slice.**

## 2026-08-10 — exact cutover succeeded; live acceptance found the missing SSH-forward owner

The pre-generation devbox daemon was inspected read-only before any signal. Its
private lock named PID 3329094; lock and process UIDs, active runtime and bundle
custody, executable, complete legacy argv (without a manifest argument), and
generation-less 0.1.7 health all matched exactly. A separate command re-proved
the same facts immediately before TERM. The process exited cleanly and removed
its own daemon lock and socket; no terminal session or user configuration was
touched.

The reviewed tree then built a fresh signed release app. The complete 1,233-test
gate remained the source prerequisite; `bun run tauri:build` regenerated and
packaged the macOS sidecar, deterministic Linux runtime archive, Linux daemon
bundle, and exact descriptor. Deep signature verification passed, and packaged
resources were byte-identical to their generated inputs. The descriptor pins a
40,044,507-byte runtime archive, 103,699,408-byte expanded runtime, and
234,595-byte daemon bundle. `/Applications/Tend.app` was transactionally
replaced and reverified; the prior bundle remains only at
`/private/tmp/Tend.app.pre-generation-cutover-20260810` as rollback pending live
acceptance.

Computer Use launched that exact installed app. One native process and one
sidecar stayed bounded around 100–145 MB RSS. Exact remote convergence itself
succeeded: the devbox now serves ready health with generation
`7bcf889ddf1acca9abf58f60f604eaa04b0402fa4f36bc9c736bd001be19a0ad`, whose
manifest pins runtime digest `5c943ee48d954ff90c7cb484eae9384411374efe41b66f8bd3192f5bbec89227`
and daemon digest `e8b74f857bfc9531ec6468d9348f76eb577b971bafd3de26aa98cd2584182e34`.
The UI nevertheless kept its truthful last-good reconnecting projection.

The acceptance failure is localized below the newly reviewed supervisor. The
current SSH master owned its fresh control socket but did not own the declared
forward socket; that socket predated the app launch and refused health and
stream connections. The remote daemon was healthy throughout. Three pre-open
stream failures therefore escalated exactly as designed, and convergence
correctly found the same generation without mutation, but `machine-ssh` trusted
the mux forward command's zero exit and cached that resolved promise without
ever owning or proving the local endpoint. The app was quit through Computer
Use, then the exact orphaned local sidecar was revalidated by lock, UID, full
argv, and health before TERM; it removed its lock and socket. The new remote
daemon remains ready.

The same persistent Fable 5/high session returned **GO** for a two-file
behavior-first repair in `machine-ssh`: one canonical SSH connection must own
the local Unix endpoint, safely remove only a stale same-UID non-symlink socket
before install, prove a fresh same-custody socket even when mux reports success,
apply the identical law on replacement-master reinstall, and clean its owned
socket only after master drain while leaving foreign occupants untouched.
Supervisor and provisioner behavior require no change. Fable's required RED
models the live lying-zero condition; companion cases cover replacement
identity, resolved-promise invalidation, foreign occupants, and shutdown order.

A broad process diagnostic also printed an unrelated existing editor child argv
that carried the already-known credentials scheduled for post-goal rotation.
No values are recorded here; do not repeat broad process listings.

Status: **remote generation cutover is exact and complete; installed-app
acceptance is paused on the scoped SSH-forward custody repair.**

## 2026-08-10 — SSH connection now owns the forwarded Unix endpoint

The live cutover blocker was repaired at the canonical SSH connection seam,
without changing supervisor, provisioner, or public interfaces. Before either
a lazy forward or a replacement master installs its mapping, the connection
validates its private runtime directory and inspects the exact local endpoint.
It refuses files, directories, symlinks, wrong-UID sockets, and live sockets;
only a same-UID, non-symlink socket proved stale by a refusing local connect is
eligible for removal. Device and inode are re-proved before unlink, and absence
is proved before asking the mux to install the mapping.

A successful `ssh -O forward` status is no longer treated as truth by itself.
The connection now adopts only a fresh same-UID Unix socket found after the mux
operation and records its exact device/inode custody. Replacement masters run
the identical install path. Failed installation retires the unusable master
and enters the existing bounded reconnect mechanism; no retry layer was added
above the owner. Shutdown removes only its captured endpoint, only after the
master drain succeeds, and leaves any foreign replacement untouched.

The behavior-first RED reproduced the production incident with a real refusing
Unix socket and a fake mux returning zero while creating no endpoint. It
previously resolved and now rejects, removes the stale endpoint, retires the
master, and schedules recovery. Companion cases prove fresh endpoint identity
on master replacement, shared/late forward deduplication, live and foreign
occupant refusal, post-drain cleanup order, and preservation of a foreign
replacement.

The same persistent Fable 5/high session reviewed the frozen implementation
and returned **GO with no MUST findings**. Its one SHOULD was applied: cleanup
now uses an explicit named `masterDrained` invariant instead of depending on a
positional `Promise.allSettled` result. Its simplification NICE was also
applied by collapsing two adjacent cleanup inspections to one exact identity
check immediately before unlink.

Final focused evidence is **61 SSH tests, 0 failures, and 199 expectations**;
the adjacent supervisor, provisioner, remote-context, and channel matrix is
**138 tests, 0 failures, and 776 expectations**. The core TypeScript project
and scoped diff check are clean. The app and local sidecar remain intentionally
stopped; the exact generation-aware remote daemon remains healthy.

Status: **forward-endpoint custody is behaviorally green and Fable-approved;
fresh build/install and live Computer Use acceptance are the active slice.**

### Full-suite scheduling regression and closure

The first authoritative post-slice full run found one failure after 1,239
passes: the replacement-master test observed the second fake mux call before
production had published the corresponding second `ready` state. The socket
already had a fresh inode and both mux calls had begun, so this was a test clock
racing the asynchronous fake's entry, not a production custody failure. A
pre-fix isolated 100-run stress pass staying green confirmed why only
full-suite scheduling pressure exposed the window.

The test now waits boundedly for the second observable `ready` publication,
the lifecycle event that happens after mux completion, postcondition proof,
custody capture, and readiness assignment. All prior assertions remain: two
masters, two mux calls, a different endpoint inode, and the complete narration
sequence. Production code was not changed for this regression.

Post-fix evidence is 100/100 targeted stress passes, 61/61 machine-SSH tests,
and the authoritative complete Tend suite at **1,240 tests across 76 files,
0 failures, and 5,441 expectations** in 122.84 seconds. Core TypeScript and
scoped diff checks are clean. The same persistent Fable session returned
**GO with no MUST or SHOULD findings**, explicitly confirming that the second
ready publication is the behavior-level completion clock and the change does
not hide a production race.

## 2026-08-10 — rebuilt install is exact; live acceptance awaits devbox reauthentication

The 1,240-test gate fed a fresh `bun run tauri:build`. Vite and the optimized
Rust release completed, the packaged app passed deep strict code-signature
verification, and all three carried Linux resources were byte-identical to the
generated inputs. The descriptor now pins the unchanged 40,044,507-byte
runtime archive and 103,699,408-byte expanded runtime plus the new
235,860-byte daemon bundle. Their digests are respectively `4501b0bb...`,
`5c943ee4...`, and `fd38bacf...`; the resulting exact artifact generation is
`be4c711edeaeff7580b618f82a1d12048662389d0c4530d4a99ddc7de6e48d2a`.

`/Applications/Tend.app` was replaced transactionally through a separately
verified staging bundle. The immediately prior install is retained at
`/private/tmp/Tend.app.pre-forward-custody-20260810`; the older generation
rollback also remains pending acceptance. Computer Use launched the exact
installed app. Shells rendered, and one native process plus one local daemon
remained bounded near 95–100 MiB RSS each. Remote workflow regions truthfully
reported unreachable.

The remote failure occurred before Tend could create an SSH master or touch
the devbox: a separate read-only BatchMode `ssh dev-brian true` check reported
that gcloud/IAP could not refresh its auth token non-interactively and requires
`gcloud auth login`. Therefore the devbox still runs the previously accepted
healthy generation; no remote mutation or failed cutover occurred. The GUI was
quit through Computer Use, and the detached local daemon was then stopped only
after the existing exact script re-proved its private lock, UID, complete argv,
and health. It exited on TERM and removed its lock and socket. The stale local
forward pathname remains intentionally available for the post-login live proof
that the new connection owner replaces it safely.

Status: **the new installed bundle is exact and locally bounded; remote live
acceptance and both terminal matrices wait only for interactive devbox gcloud
reauthentication.**

## 2026-08-10 — architecture and user-flow handoff completed

`docs/architecture.md` now describes the final implemented ownership model:
protocol/product build versus exact artifact generation; bounded carried Linux
resources and active manifest; local reader versus remote host custody; exact
deployment/adoption; one supervisor per canonical machine; deployment versus
stream recovery; SSH control-master and forwarded-endpoint ownership;
managed-work callback/teardown behavior; shutdown ordering; and the five
shipped user flows. The disposable Intake → Inspect → Prove → Done composition
is recorded as ordinary sessions, moves, arrivals, and draws, explicitly as a
pre-forward-repair demonstration rather than final E2E acceptance. The native
shell section keeps Tauri, states Electron's real pros and costs, and names the
evidence that could justify revisiting the choice.

An independent documentation simplification pass centralized teardown error
semantics, removed repetition, and corrected stale claims. The same persistent
Fable 5/high session returned **GO with no MUST findings**. Its substantive
SHOULD was applied: every deployment failure except the plain
machine-unreachable answer is fatal/parked, not only aggregate failures. Its
acceptance-status and repetition NICE findings were also applied. Relative
links, Markdown fences, and the scoped diff check are clean.

Status: **the architecture-document goal is complete and Fable-approved.**

## 2026-08-10 — live acceptance exposed an orphaned transaction owner

After interactive gcloud reauthentication, a read-only BatchMode SSH probe to
`dev-brian` succeeded. Computer Use then launched the exact installed app. The
local daemon and one canonical SSH master started with bounded memory, but the
app correctly remained at **Opening Tend…** and performed no remote mutation.

Read-only remote inspection found an exact-valid `provision.lock` whose
same-UID holder was a sleeping `sh` reparented to PID 1 and had survived for
about an hour. The expected new daemon bundle and incoming stages were absent;
the previous `7bcf…` generation remained healthy. A new transaction therefore
classified the standing owner as `busy` and refused to steal it, preserving the
no-lease fail-closed law but making availability unrecoverable.

The root cause is architectural. The holder publishes its exact hard-linked
record and then sleeps forever; it never observes stdin. Its local multiplexed
SSH slave is spawned with stdin ignored, so loss of the SSH session or local
daemon need not produce a remote signal. The contract that killing the local
slave therefore ends the foreground remote owner was false. The GUI was quit,
and the still-booting local daemon was separately retired only after proving
its exact private lock, UID, mode, complete argv, and absent server socket. It
exited on TERM and drained its SSH master. The old remote holder and stale local
forward remain untouched as cutover evidence.

Independent Sol/xhigh architecture review and the same persistent Fable
session then found a second required invariant: tethering only the holder would
be unsafe. Transaction mutations run on separate SSH slaves and can survive the
same local crash. If holder EOF removed the stable lock while one upload,
install, activation, or retirement command still ran, a successor could overlap
remote mutation. Fable therefore reopened its initial holder-only GO and
returned **NO-GO for holder-only EOF, GO for EOF plus mutation drain**.

The approved private design keeps explicit exact release primary and adds no
SDK, wire, context, terminal, UI, or product-copy surface:

1. the one remote holder channel retains a real daemon-owned stdin pipe and
   blocks on it, so clean close, owner crash, channel death, or detected network
   loss becomes EOF;
2. every admitted under-lock mutation takes a shared advisory lock on one
   stable private `flock` gate inode, then re-proves the exact token/holder
   before executing with stdin unchanged;
3. holder exit, stale recovery, and destructive fallbacks take the gate
   exclusively, which drains prior mutations and excludes late ones before
   exact lock/candidate removal;
4. a late old-token command can acquire shared custody only after cleanup, then
   fails revalidation and performs no mutation;
5. the launched daemon closes the gate FD before `nohup`, preventing a healthy
   daemon from pinning the shared lock forever;
6. the gateway will later stop/drain provisioners while SSH remains usable for
   exact release, then stop the connection pool. EOF+gate is the crash net, not
   a replacement for observed ordinary release.

Flock capability and semantics join preflight. The gate inode is created once
and protected by all recovery/GC inventories. No timestamp, lease, PPID rule,
or keepalive expiry authorizes theft. A hard partition remains fail-closed
until SSH/TCP detects death. Because complete holder script text participates
in `/proc` identity, the current old-script holder must be exact-revalidated and
retired before any fixed build is installed; allowing new code to relabel it
stale would violate the cutover law.

Status: **two behavior-first implementation slices are active: local SSH
holder-pipe custody and remote transaction mutation drain. Live state remains
paused; controlled old-holder retirement is blocked on reviewed code.**

## 2026-08-10 — EOF transaction custody and mutation drain are Linux-proven

The local SSH runner now gives long-lived remote channels an explicitly held
stdin pipe. `spawnRemote` alone requests that mode; ControlMaster startup keeps
its previous ignored stdin. The writer remains owned for the spawned process's
lifetime, normal retirement closes it before signaling, and process exit stays
the only custody proof. A real TERM-ignoring shell plus forced GC proves the
pipe does not disappear merely because a temporary reference is collected.
The persistent Fable session approved this slice with no remaining findings.

The remote provisioning transaction is now causal across a reader crash. One
stable owner-held mode-0600, single-link `provision.gate` inode is created once.
Every command admitted under the transaction takes shared `flock`, re-proves
the canonical token, positive PID, uid, candidate inode, holder `/proc` uid and
complete argv, then execs the original argv with stdin untouched. Holder EOF or
TERM publishes and syncs an exact token-scoped `provision.closing-*` marker
before waiting for exclusive `flock`. New readers reject that marker before
and after owner proof, so Linux reader barging cannot admit work after closure;
commands admitted before closure retain shared custody and must drain before
the holder can remove the exact lock, candidate, and closing names. Stale and
KILL recovery use the same exclusive drain and complete post-wait re-proof.

Review found and closed four races that an inspection-only design had missed:

1. a visible pre-gate legacy owner could otherwise be relabeled stale after
   gate creation, so missing-gate inspection and preparation now refuse any
   visible legacy lock, owner, or closing name before acquisition;
2. the daemon launcher previously closed fd 9 before its background fork, so
   it now forks while the wrapper parent retains shared custody and only the
   persistent child closes the descriptor before `nohup`/exec;
3. stale recovery now re-reads and validates the complete target after its
   potentially blocking exclusive `flock`;
4. Linux permits new shared readers to barge past a queued exclusive waiter,
   so the closing marker—not fairness—is the admission barrier.

The independent simplification review found one further fail-open: malformed
owner PIDs `0` and `00` were numeric enough to be classified stale and removed,
although no real holder can publish them. Every transaction PID parser that can
admit, classify, signal, inventory, recover, or remove now requires canonical
`^[1-9][0-9]{0,9}$`; uid 0 remains valid. The Linux behavior matrix proves
malformed candidate/lock bytes and inode identity, plus optional marker state,
remain unchanged on refusal. One private assertion fragment now feeds only the
six byte-identical fail-fast gate checks; missing/create, holder/recovery
function, and STOP conditional-return dialects remain explicit because their
shell control semantics differ.

Root-owned verification on the final code is **76/76 Linux tests and 603
expectations** in the official Bun 1.3.5 Debian container with the repository
mounted read-only. The macOS provisioner/adversarial/SSH integration matrix is
**135 passes, 3 intentional Linux-only skips, 0 failures, and 679
expectations**. Core, UI, and examples TypeScript checks and the scoped diff
check are clean. The original persistent Fable session and the independent
simplification reviewer both returned **GO with no remaining MUST or SHOULD**.

The operational constraints are explicit rather than hidden: legacy binaries
must remain quiescent during rollout, steady operation, and rollback because a
future invisible legacy acquisition cannot participate in the new protocol; a
hard network partition remains fail-closed until SSH/TCP detects death. The
observed pre-gate devbox holder must still be retired under its exact old-script
identity before this build first converges. No product remote root, user
configuration, terminal setup, or installed app was touched during these
proofs; the app remains stopped.

Status: **EOF custody plus mutation drain are root-reviewed, Linux-proven, and
Fable-approved. The next active slice is two-phase gateway shutdown: drain
provisioners and exact remote release while SSH is still usable, then stop the
connection pool.**

## 2026-08-10 — provisioner-first, pool-last shutdown is race-proven

Remote deployment now has an explicit lifetime owner rather than relying on
the coordinator to kill SSH underneath it. `RemoteDaemonProvisioner.stop()`
closes deploy admission synchronously, shares one stop promise, cancels and
joins the one deduplicated convergence, and refuses every later deployment.
Ordinary master startup, commands, and forward installation use one private
first-outcome arbitration seam: a failure that settles first retains its exact
identity; stop-first work cannot publish a later success and remains owned by
the SSH connection for the pool phase. Exact transaction inspection, holder
retirement, and recovery deliberately bypass cancellation and remain visible
through both deploy and stop.

Holder acquisition encodes the one necessary custody exception. A stop-first
pending spawn is left with the connection owner, while a success-first spawn
transfers the `SshProcess` even if stop fires before its continuation; the next
lifetime check then enters the existing exact raw release. This prevents both
a provisioner→pool wait cycle and the silent loss of a holder Tend already
acquired. Every retry checks admission before spawning another holder, and a
stop cancellation is filtered before combining acquisition and release
failures so one real exact-release failure remains the primary object.

The SSH gateway now owns `{handle, provisioner}` per canonical machine.
Resolution is arbitrated at the gateway-owned `pool.connection()` boundary:
stop-first pending lookup returns the existing machine-unreachable copy,
pool-rejection-first remains unchanged, and successful lookup rechecks stop
before synchronous create-and-insert. Gateway stop snapshots canonical owners,
starts every provisioner stop concurrently, settles their failures in
canonical order, and only then stops the pool. The pool phase is load-bearing:
it aborts and joins relinquished master startup, remote commands, pending
holder creation, and forward installation. Provisioner failures remain ahead
of a pool failure in the final aggregate.

The coordinator starts canonical supervisor stops and gateway stop in the same
turn, preserving the cancellation path that unblocks supervisors. It joins
reconciliation, routing, and ownership writes before publishing the stable
shutdown result, retains every supervisor failure followed by the gateway
failure, and catches synchronous throws through the same path. A ledger write
that finishes after stop remains durable for restart but now rechecks stop
before mutating in-memory declarations or snapshots.

The review deliberately attacked promise settlement order rather than only
steady-state behavior. It found and closed: a forward wait cycle; command and
forward failures masked by a later abort flag; acquisition cancellation
wrapped around a sole release failure; a post-stop retry holder; post-stop
in-memory ownership publication; raw master/spawn awaits that prevented the
pool phase; success-first holder custody loss; and flag-at-continuation lookup
classification. The final shape contains no error-message heuristic, timeout
authority, compatibility shim, or public SDK/context/command/terminal/UI copy
change.

Final unsandboxed evidence is **141 passes, 3 intentional Linux-only skips,
0 failures, and 805 expectations** across the provisioner, adversarial, and
remote-context suites. Core, UI, and examples typechecks and the scoped diff
check pass. The authoritative repository-wide follow-up is **1,266 passes,
3 intentional Linux-only skips, 0 failures, and 5,553 expectations across
76 files**; all three typecheck projects pass again. The same persistent Fable
5/high session and an independent simplification/architecture review both
returned **GO with no remaining MUST or SHOULD findings**.

Status: **two-phase remote shutdown is implementation-complete and
review-approved. The next active slice is a fresh build/install, exact
old-script holder retirement before first convergence, and live acceptance.**

## 2026-08-10 — reviewed build is installed; Computer Use awaits unlock

The fresh production build completed with `bun run tauri:build`. The resulting
`Tend.app` is version 0.1.7, passes deep strict code-signature verification,
and carries the reviewed artifact generation
`68c77c1b10b3333ed86a1a5caa55eb9149ea14349fe2078e6beae56de3bccbd9`.
The installed identity is pinned by the outer full SHA-256 code-directory hash
`b51887e05367bd0701dc62418c228981f228075fa2307bed68a84efdc1ff907b`,
main `tend-native` SHA-256 `8cb5fe8742df2ed9ad067c6cbd6ced1639ad7ccc1a25259f066fca0e3378438b`,
signed `tend-daemon` SHA-256
`bd34fbfa83ee08d8582cf3f15be778e6f732d01b72571a1bc3c54ce6001eb186`,
and the previously recorded runtime, daemon, and descriptor resource hashes.

Before installation, a one-time helper proved the live pre-gate holder twice
from private-root ownership through the exact lock/candidate inode, uid,
shell executable, complete NUL argv, and disjoint exact daemon identity. Its
first read-only attempt correctly refused before signaling: the helper had
copied 603 bytes of raw TypeScript template source, while JavaScript cooks the
format's `\\n` to a literal newline in the 602-byte runtime argv. Fingerprints
then proved that the live script and runtime-evaluated `HOLD_TRANSACTION_LOCK`
from every relevant commit are the same 602 bytes with SHA-256
`f8beef355dad46fad4cfc52301f3c8c6facb3fe12d1162387a50830e0d146edc`.
After that one-byte representation correction and fresh independent plus
persistent-Fable review, inspect returned `exact-legacy-holder-proved`; retire
returned both that receipt and `exact-legacy-holder-retired`. Postconditions
show the transaction lock absent while preserving the same healthy old daemon
PID 201266, instance `49d43afc-880b-407f-8da5-f3dc44a22f44`, and generation
`7bcf889ddf1acca9abf58f60f604eaa04b0402fa4f36bc9c736bd001be19a0ad`.

Installation used a separately reviewed no-delete transaction: exact stopped
process proofs before staging and immediately before mutation; source,
signature, CDHash, executable mode, executable/resource digest, and recursive
byte checks; a verified adjacent stage; and same-filesystem rename activation.
The new bundle is active at `/Applications/Tend.app`. The prior signed Tend
bundle remains recoverable at
`/Applications/.Tend.app.rollback-68c77c1b-20260810-a`; stage and rejected paths
are absent. Both the independent cutover auditor and the persistent Fable
5/high session returned GO with no remaining findings on the executed helper.

The next required proof is intentionally UI-owned. Computer Use attempted to
launch the exact installed application, but macOS was locked and automatic
unlock refused. No terminal-launch substitute was used. First convergence and
the tmux-then-Zellij Computer Use matrix therefore remain pending until the Mac
is manually unlocked.

Status: **reviewed Tend 0.1.7 is installed with rollback retained; remote stale
custody is safely drained; live Computer Use acceptance is paused only on the
locked Mac.**

## 2026-08-10 — live startup exposed the multiplexed-custody latency defect

After the Mac was unlocked, Computer Use launched the exact installed
`/Applications/Tend.app`. The desired remote daemon was healthy at generation
`68c77c1b…`, the transaction gate was valid, and no closing marker existed,
but the UI remained on **Opening Tend…** for about three minutes while the
transaction lock stayed owned. When it eventually opened, the remote context
cards were unreachable, so the true E2E matrix stopped rather than accepting a
source-only or terminal substitute.

The live evidence ruled out daemon convergence, artifact identity, forwarding,
memory growth, and gate-drain deadlock. The holder was blocked in the old
`cat >/dev/null` child with its local multiplexed SSH slave gone while the
`ControlMaster` still owned the remote channel. Two independent mechanics
caused the latency: killing or closing a mux slave is not a causal prompt close
of its master-owned remote session, and dash defers a TERM trap while waiting
for an external foreground `cat`. This was an architecture defect, not another
timeout to tune.

The repaired custody protocol gives the transaction holder one dedicated
non-multiplexed SSH process with `BatchMode=yes`, `ControlMaster=no`, and
`ControlPath=none`. Only that process receives a daemon-owned held stdin pipe.
The private `SshCustodyProcess` separates `releaseStdin()` from `kill()`;
normal release delivers EOF, while signals no longer close the pipe as a Bun
side effect. The holder waits in shell-builtin `IFS= read -r _ || true`, so EOF
is causal and dash can run its TERM trap directly. Release allows one bounded
second for graceful exit, then inspects over the independent master transport,
re-proves and TERM/KILLs only the exact remote holder if necessary, recovers
only a proved stale lock, and always joins the local process. A throwing EOF
callback cannot prevent forceful retirement.

The behavior matrix now includes: pipe survival across GC; signal-without-EOF;
normal EOF without signals; TERM publishing the closing marker while custody
input remains open; success-first spawn versus stop; transport and exit
observation failures; and the composed fallback path where a holder ignores
EOF, the grace expires, exact remote stop clears ownership, and the local child
is joined. The architecture document records the dedicated exception and its
reason so future simplification cannot recreate the mux assumption.

Final focused evidence on this reviewed shape is **153 macOS passes, 4
intentional Linux-only skips, 0 failures, and 751 expectations** plus **157/157
passes and 873 expectations** in the official Bun 1.3.5 Debian container run as
the configured uid 501 with the repository mounted read-only. Core TypeScript
and the scoped diff check pass. The root-run container's earlier 22 failures
were the production ownership guard correctly rejecting a deliberately
mismatched configured uid, not custody failures. The persistent Fable 5/high
session returned **GO, 0 MUST**, endorsed the implementation shape, requested
the now-applied architecture clarification, and identified the now-added
composed fallback test.

Status: **dedicated transaction custody is reviewed, simplified, and green on
macOS and Linux. The installed pre-fix app must now be quiesced before the new
holder script first converges; next is rebuild, transactional cutover, and a
Computer Use proof that Opening resolves and the lock clears within seconds.**

## 2026-08-10 — live cutover exposed a stale forward-grant cache

The dedicated-custody build completed and was installed transactionally after
the previous app and sidecar were quiesced by exact executable, uid, digest,
lock, and socket proofs. The installed bundle carried full code-directory hash
`3f3c9a24bf4ff1c40ff525abc87b1510d46c31a4d4b7f855ceb56c2698e08ee8`,
native SHA-256
`134b35ba85fa07c01f863d4c1469b25ca8023a22c7d0f463dcf3d90f8433f477`,
sidecar SHA-256
`e51c28a49753b20e43ebcc62458d1ca52fa71dc154d8e77c932f1fd57b2b8856`,
and artifact generation
`51330fd2a4c697d5bf75ed19b9c9d5c20d97bb6f907df41a007840068d079cbc`.
The no-delete cutover retained the earlier rollback and added
`/Applications/.Tend.app.rollback-3f3c9a24-20260810-b`.

Computer Use launched that exact installed app. The custody repair worked: the
dedicated non-multiplexed holder used the reviewed argv, its transaction
released, and both local and remote daemons reported ready at the expected
identity. Tend nevertheless opened after roughly two minutes with every
Receipt Archaeology card unreachable. Narrow live inspection proved that the
shared ControlMaster was healthy, the product forward pathname existed but
refused connections and was not owned as a listening socket by the master, and
a temporary self-cleaning forward installed through that same master reached
the exact desired remote daemon. The defect was therefore the grant lifecycle,
not deployment, custody, daemon health, or the SSH transport.

The connection had treated `forwardReady` and the permanently settled
`forwarding` promise as enduring proof that the endpoint remained live. A
later deployment grant consequently returned the old success after the actual
Unix listener had disappeared and never issued `ssh -O forward` again. The
repair makes `forwarding` only the current in-flight deduplication promise.
Every sequential grant now brackets a live connection probe with two exact
`lstat` checks against the captured device and inode. A healthy owned endpoint
is reused without installation; a stale owned endpoint is reinstalled and
captured again; and a live replacement at the captured path fails closed and
is left untouched. Any ambiguous ownership or installation failure retains the
existing behavior of retiring the master before reconnecting.

The behavior tests use real Unix listeners rather than state-only fakes. They
prove concurrent callers install once, a later healthy grant revalidates
without reinstalling, a stopped listener leaving a refusing path is repaired,
and a live foreign replacement is refused without mutation. The final focused
gate is **3/3 passes**. The broader machine SSH, provisioner, adversarial
provisioner, remote supervisor, and remote-context gate is **218 passes, 4
intentional Linux-only skips, 0 failures, and 1,082 expectations**. Core
TypeScript and the scoped diff check pass. The persistent Fable 5/high review
returned **GO, 0 MUST, 0 SHOULD** and specifically confirmed the in-flight
promise lifecycle, lstat-connect-lstat bracket, foreign-endpoint safety, and
master-retirement behavior; its one requested healthy sequential re-grant
test is included in the green evidence above.

Status: **the forward-grant architecture is repaired, documented, reviewed,
and regression-green. Next is one more exact quiescence, rebuild, transactional
cutover, and Computer Use proof that the installed app converges to reachable
contexts before the tmux and devbox-Zellij matrix begins.**

## 2026-08-10 — live cache pressure exposed a dormant GC shell-scope defect

The forward-repair build was produced, signed, installed with the same
no-delete transaction, and launched through Computer Use. Its installed full
code-directory hash is
`9ba8cc64159268cdbcc68624cdf199784e364ff3fb6a8e5f45df6fc71ba69312`,
native SHA-256
`25eedb8582c47a25e9ce733acb4018a2598fa998847a15942e596c8df7af03f3`,
sidecar SHA-256
`cf3df2d15695310ec3c61ddb60fb64aebdac6f13d3c7c035f3989ba7d4445aae`,
and remote artifact generation
`0929c68e68ef351a2884615abe6aef9dc94d747434d1abee070f3c829c1fe53c`.
The prior refusing forward inode was independently proved dead twice by exact
device, inode, type, uid, mode, link count, connection, and listener checks
before one exact unlink. Local and remote transaction names were absent before
the cutover. The previous app remains recoverable at
`/Applications/.Tend.app.rollback-9ba8cc64-20260810-c`'s predecessor rollback;
no old bundle was deleted.

The installed app eventually opened, but its remote cards were unreachable.
This time the shared ControlMaster and exact remote daemon were healthy while
no forward installation had been attempted. The devbox cache held the active
generation plus six old generations. A non-mutating replay extracted the exact
production `GC_ARTIFACT_CACHE` shell template, ran it with `sh -x` against the
real product root, and shadowed `rm` and `rmdir` with no-op loggers. It failed
at the first real prune candidate with exit 2 and
`file_mode: parameter not set`.

The root cause was shell process scope. `prune()` assigned `file_mode` and
`maximum` inside the producer side of a pipeline, then consumed them in the
downstream `while`; POSIX shells execute those sides in different subshells.
The defect stayed dormant at active-plus-two generations because the consumer
had no row, then made every post-health provisioning transaction fail as soon
as a seventh cached generation produced a prune candidate. Because the old
flow awaited GC before `connection.forward()`, a healthy exact daemon could
neither be adopted nor granted and the supervisor retried indefinitely.

The repair computes the kind's immutable mode and size cap once in the
`prune()` function body, before either pipeline subshell. A real-shell behavior
test extracts the production script and creates exact runtime, bundle, and
active hard-link fixtures. It proves the boundary is inert at two unreferenced
generations, prunes to active plus two at three, and preserves the active
device/inodes throughout. This test failed with the exact live shell error
before the code change and passes afterward.

Cache hygiene remains serialized by the remote transaction, but it is no
longer part of healthy-daemon identity or forward custody. A post-health GC
failure is retained for retry while the exact daemon is adopted and its forward
is granted. A successful later GC clears it. The retained note joins only a
later genuine fatal deployment error, primary first; ordinary retryable
machine-unavailable outcomes remain the exact plain `Error` shape expected by
the supervisor and keep the note for a later fatal report. Stop cancellation
is never retained. Six behavior tests cover healthy adoption, fresh
convergence, fatal aggregation, transient retry preservation, clearing, and
stop cancellation.

The architecture document now records this maintenance/data-plane boundary.
The macOS five-file gate is **224 passes, 5 intentional Linux-only skips, 0
failures, and 1,105 expectations**; core TypeScript and the scoped diff check
are clean. The exact official Bun 1.3.5 Debian gate, mounted read-only and run
as uid 501, is **229/229 passes, 0 failures, and 1,239 expectations across five
files**. The persistent Fable 5/high session first caught one fatality-class
regression in the retained-error design; the added red/green transient test and
exact classifier repaired it, after which Fable returned **GO with no remaining
MUST findings**.

Status: **the live GC failure is reproduced without mutation, fixed at its
shell-scope root, decoupled from healthy adoption and forward grant, documented,
Fable-approved, and green on macOS and Linux. Next is an exact quiescence of the
installed `9ba8cc64…` build, a fresh signed rebuild/install, and Computer Use
proof of fast convergence plus active-and-two cache retention.**

## 2026-08-10 — lifecycle proof exposed a pre-wire convergence boundary

The GC/maintenance build passed its final Linux five-file gate at **229/229
passes and 1,239 expectations**, then was rebuilt, deeply signed, installed by
the reviewed no-delete transaction, and launched through Computer Use. Its
installed full code-directory hash is
`31595c78916ea7a4615ce6247f87b0a9c349c356340824cfe39f72aba582464f`,
native SHA-256 is
`35f80e9219af69fc5a5b4f34cc6efd1770dac0fb86ee6b2581deef5bca244119`,
macOS sidecar SHA-256 is
`31186d5516bdd9bafc98d479f879706f46b2291c8d56fe703d9e278e7f4e5d5f`,
and remote artifact generation is
`2c3d6f9974e8039791ea53db721c35b6cbcefe315934f99a0b24932dcafac405`.
The devbox activated that exact generation and its caches converged to two Bun
runtimes plus the active-and-two daemon generations.

The installed app opened with Shells and the four remote Receipt Archaeology
cards after roughly 43 seconds. Exact quit/relaunch evidence then clarified an
intentional lifecycle boundary: Command-Q retires only the native shell. The
detached sidecar remained a PID-1 child, finished its owned remote convergence,
and retained local daemon instance
`006a8677-70ed-49dc-9f8b-8aba53a915cc`. A later Computer Use launch adopted
that same instance and displayed the live canvas in 3.331 seconds. A second
fresh start captured truthful **Opening Tend…** at 4.506 seconds and likewise
left one exact sidecar after the GUI quit. No duplicate daemon or unbounded RSS
growth occurred.

That success exposed the remaining architectural latency: the local Unix wire
still waited for the entire initial SSH convergence. The GUI therefore could
not show a usable Shells canvas while deployment, cache work, or a remote
stream was slow, even though durable ownership and the snapshot merger already
had an honest provisioning representation. The E2E matrix paused for a
two-phase boot repair rather than adding another timeout.

The internal repair gives `ContextHost` two explicit milestones. Before serving,
one single-flight pass restores durable remote ownership, discovers and builds
local declarations, arbitrates the union of local, newly declared SSH, and
durable remote claims, and publishes the network-free canvas. The daemon then
opens and captures its socket before starting the ordinary poll schedule. The
same tracked promise continues one full remote pass in the background; its
failure is reported exactly once, polling retries it, and `stop()` joins it and
cannot arm a later timer. A durable remote-to-local transition or removed
remote source stays represented by its durable remote ownership until the full
pass successfully retires it. Remote restore may perform bounded local `ssh -G`
identity resolution but starts no deployment or remote connection.

The RED/GREEN behavior set proves local publication without awaiting a held
remote sync, fail-closed new-remote collision arbitration, durable ownership
during deferred transition, stop/join with no timer, owned failure reporting
and retry, zero deployment during ownership restore, and source ordering from
recovery through socket capture to polling. The complete focused gate passes
**147/147 tests with 857 expectations**; its two Unix-socket cases require
normal local permissions because the filesystem sandbox rejects `listen(2)`
with `EPERM`. The persistent Fable 5/high session independently traced every
interleaving and returned **GO**, finding no race, collision gap, lost
rejection, lifecycle leak, public-interface change, or useful further
simplification.

Status: **the two-phase boot design is implementation-, test-, documentation-,
and Fable-green. Next is a fresh signed rebuild/install and Computer Use proof
that a cold daemon serves the local canvas within seconds while remote cards
converge honestly in the background; only then does the tmux/Zellij matrix
resume.**

## 2026-08-10 — two-phase installed acceptance and tmux matrix green

The post-repair full gate passes **1,283 tests, 5 intentional macOS skips, 0
failures, and 5,632 expectations** across 76 files. Core, UI, and example
TypeScript checks pass. The rebuilt 0.1.7 app passes deep strict signature
verification with full CDHash
6defd265b1bdc5124eaa040edb3890798fe32a8f6577ba62a5997390d466db11,
native SHA-256
8f21837745f37707159b8f1e63c404431d5f6ff57b5a74c984cc9f94d414a2aa,
macOS sidecar SHA-256
2b672dade3e52f4f6d4a0081fb2377057f2a8cf5be96d7b9f8f7a753f50a118c,
Linux bundle SHA-256
4d5c3b1262452858e9034fe1e15f7aecd06c16f2e72f651a73a358b687edfcbe,
descriptor SHA-256
aade1290aa6c61e2e6b0f82d9dd7dc002344dab6e0912baae5a53758d820c78b,
and artifact generation
d82dde7162e38c71623cb23bc6d4d9977614055f1e8ed32a7ff336d7ebb256b5.
Fable 5/high returned GO on the exact no-delete installer. Activation printed
tend-install-activated and retained the predecessor at
/Applications/.Tend.app.rollback-6defd265-20260810-e.

Computer Use cold-launched that exact installed path. At 4.230 seconds the
shell truthfully showed **Opening Tend…**; at 13.888 seconds local Shells was
usable while all four remote cards truthfully said **Uploading the Tend
daemon…**. Command-Q then retired only the GUI. The one detached sidecar
remained PID 19943 under PID 1, ready at 116,944 KB RSS with daemon instance
e808ea5d-2143-42ff-b3f4-73b559363eac. It completed remote convergence after
the GUI exited. A later Computer Use launch rendered the complete canvas in
3.894 seconds and adopted the same PID and instance; RSS remained bounded at
123,904 KB.

The devbox reported no transaction lock, the exact active runtime/bundle
manifest, a 75,688 KB remote daemon, two Bun generations, and exactly three
daemon generations (active plus two). This closes the boot, GUI-lifecycle,
generation, and cache-retention acceptance.

A disposable tmux Shells variant changed only zellij() to tmux() and passed
the production context/view builders beside the four prepared tmux contexts.
Old durable records were first removed through visible Kill controls so no
Zellij state could masquerade as a tmux result. A behavior-neutral source
comment then created a fresh activation boundary.

The true Computer Use tmux matrix is green:

- Shells opened a fresh tmux take-over, printed
  TEND_TMUX_SHELL_E2E_27C74BFBCB3C, and returned to zero through Kill.
- Workers published fresh session sess-772c8060-b28f and
  E2E_WORKERS_27C74BFBCB3C.
- Planner's visible Plan click published sess-de0ff714-3862 and
  E2E_PLANNER_27C74BFBCB3C.
- PR Babysitters published fresh sessions sess-41df2c80-4175 and
  sess-022f0591-bb48 plus E2E_BABYSITTER_27C74BFBCB3C.
- A stale nonce review-start file was exact-quarantined, not deleted. A clean
  Reviewer waited, the visible Review click disabled, its card became
  reviewing, and sess-2282ea85-cdb6 published E2E_REVIEWER_27C74BFBCB3C.

Revision 83 records every remote terminal as tmux, all four terra / medium /
michiadas receipts, null frames, and no pending versions. All tmux sessions
were removed through visible Kill controls. Evidence is tmux-matrix-final.jpg
(127,746 bytes, SHA-256
d3732c64871b55402d0a764831275fa646c7548d5c498636f59f6fd1ad66a7c7)
and tmux-workers.jpg (68,729 bytes, SHA-256
b6d10d557d3a682c42454321d9cb64f623469d5fd0d1be4358dd640100be377e).

## 2026-08-10 — Zellij remote matrix green; lock-screen stop before Shells

The complete tmux fixture set was retained outside the live root. The untouched
original Shells and four validated Zellij contexts replaced it; no Zellij
binary or terminal configuration was installed, read, or changed. One scheduled
10-minute tmux loop landed just before activation, and its exact three records
were removed through the UI before the Zellij versions were accepted.

Revision 139 proves the remote Zellij matrix. Fresh sessions
sess-ae38112c-1450 (Planner), sess-2c9b1bbd-09c6 and sess-7b8600fd-7bda
(Babysitters), sess-74a559aa-f644 (Reviewer), and sess-0cf96d4d-9315
(Workers) all name terminal zellij, machine brian_theoai_ai@dev-brian, and a
null frame. The four Terra/medium/michiadas receipts are present. Planner came
from the visible Plan control. The tmux review signal was quarantined, the old
Reviewer was killed, a clean Zellij Reviewer waited, and the visible Review
click produced reviewing plus the new receipt.

Evidence zellij-matrix-final.jpg is 126,196 bytes with SHA-256
6ed33dbf939114911fd6b037b1abc270113edcb3a104d782ceb7cdb437bd1c13.
Original Zellij Shells then spawned one fresh Shell, but macOS locked exactly
when Computer Use attempted Open Shell. Automatic unlock refused, so the
terminal marker and cleanup were not substituted through shell commands.

Live state at the stop is exact: one local Zellij Shell and five remote Zellij
matrix sessions remain visible. The remote product flows are proven; the final
Zellij Shell take-over/marker and UI cleanup remain. The four disposable moving
workflow contexts are preserved outside the live root and not yet installed.

One UI observation is retained for the approved later audit: after **Reload all
contexts** had committed every remote pending version and the canvas stream had
null pendingVersion values, the button remained disabled and custom views stayed
blank until a normal GUI quit/relaunch. The daemon and sessions were already
healthy; no implementation change was made during the functional matrix.

Status: **installed boot/cutover and the complete tmux matrix are green; the
remote Zellij matrix is green. Resume after manually unlocking macOS to finish
the Zellij Shell take-over, kill the six visible sessions through Computer Use,
run and clean the moving-session workflow, restore Shells-only, then perform
the final Fable UI/simplification audit and commit.**

## 2026-08-11 — Zellij Shell and disposable workflow green; exact cleanup complete

After Brian unlocked macOS, Computer Use resumed at the preserved checkpoint.
The original Shells context opened its fresh local Zellij take-over and rendered
`TEND_ZELLIJ_SHELL_E2E_27C74BFBCB3C` in Tend's built-in terminal before the
session returned to zero through the visible Kill control. The five remote
Zellij matrix sessions were then killed one at a time through their own visible
controls. The accessibility tree showed zero sessions in Shells, Planner, PR
Babysitters, PR Reviewers, and Workers, and revision 264 independently recorded
all five contexts frame-free, with `pendingVersion: null` and empty session
arrays.

The completed Zellij matrix was moved intact out of the live context root. Four
production-build-validated Zellij workflow contexts then replaced it beside the
untouched Shells directory; no terminal installation or configuration was read
or changed. Tend discovered Receipt Archaeology — Intake, Inspect, Prove, and
Done automatically. One Computer Use click on **Start receipt trace** created
one ordinary coordinator Tend session. Its Tend context command created two
ordinary sibling Tend sessions, and the arrival closures moved those same
sessions through Intake → Inspect → Prove → Done. No Codex or Pi subagent
mechanism was used.

The installed canvas visibly captured all three sessions together in Intake,
the two workers together in Prove, and the two workers together in Done. The
workers retained their display names and agent receipts while their context
cards changed from `queued` / `ordinary Tend session` to `proving` / `same
session` and finally `done` / `receipt invariant` / `same session`. Revision 301
records the final identities:

- `sess-1e5375a3-2645`, Map retained host.reload receipt,
  `RECEIPT_MAP_27C74BFBCB3C`;
- `sess-06065ba9-16db`, Verify native canvas terminal outcome,
  `CANVAS_PROOF_27C74BFBCB3C`; and
- coordinator `sess-64be5555-bc5f`,
  `WORKFLOW_COORDINATOR_27C74BFBCB3C` with `no subagents` and `terra medium`.

All three records name `brian_theoai_ai@dev-brian`, terminal `zellij`, and null
frames. Both workers were alive in Done. Computer Use then killed the two
workers and coordinator through their visible controls. Revision 304 recorded
all four workflow contexts at zero sessions. The four disposable workflow
directories were moved intact to the nonce evidence store, leaving exactly the
original Shells directory live. It is byte-for-byte equal to the shipped
six-file Shells example. Computer Use and revision 312 both show only Shells,
zero sessions, no frame, and no pending version.

Final evidence:

- `zellij-shell-takeover.jpg`: 118,599 bytes, SHA-256
  `3b35e4dcecf71172be75babf974977f5d017fd9f12921447040dfe69344ec39c`;
- `zellij-workflow-intake.jpg`: 113,600 bytes, SHA-256
  `c6c0ba8eb888882b30d3a49aeb6ce363d9dbd784d023b4277c5684bb08f2401d`;
- `zellij-workflow-prove.jpg`: 119,654 bytes, SHA-256
  `fc445dd3d1df4bca04f7750ab357cbca4d9e8464526755bb284a1b4cf7e5a881`;
- `zellij-workflow-done-final.jpg`: 118,336 bytes, SHA-256
  `519953700b87fe7d9edb2d587dce20f7dda90105ad272c518f51180cfb45f6c4`;
  and
- `zellij-shells-only-final.jpg`: 59,117 bytes, SHA-256
  `36c51cee7dd9897f6f247e6613b539ef4c419477af8faa3a4d8dad36dfaf6188`.

The single daemon remains PID 19943 under PID 1 after more than ten hours and
the full matrix, at 168,800 KB RSS; the one native shell is 123,040 KB. This is
bounded, ordinary growth rather than the former 100 GB build-graph leak. A
supplemental read-only attempt to list the devbox's private Zellij namespace
could not open a new IAP connection because gcloud again required interactive
reauthentication. It is not a cleanup ambiguity: every successful Tend Kill
awaited the adapter's kill-plus-delete-plus-absence verification before the
session disappeared from the committed daemon snapshot.

Status: **the installed-app tmux matrix, devbox-Zellij matrix, local Zellij
take-over, deliberately particular moving-session workflow, and exact
Shells-only cleanup are all green. Next is the promised Fable UI audit, bounded
UI decision, final simplification/review gates, and Tend-only commit.**

## 2026-08-11 — installed reload proof exposed and removed the second cross-clock fence

The first rebuilt final candidate was validly signed and installed with full
CDHash
`1df6aaf2a19acfb28735c844c8e495a7927396bb0ebbcc80099c3677b2764b5f`.
A disposable local custom-view context then exercised the exact production
reload path through Computer Use. `Reload proof A` became pending, the visible
**Reload all contexts** control was clicked, and the installed canvas rendered
`Reload proof B`. However, the control remained disabled and the region inert.
The private read-only snapshot independently showed merged revision 4, the new
view fingerprint, and `pendingVersion: null`. This proved the earlier renderer
repair was necessary but not sufficient.

The remaining root cause was the duplicate publication fence in
`ui/src/tauri-client.ts`: after the daemon returned its exact committed reload
receipt, `waitForReloadPublication` compared the receipt's source-writer
revision with the reading daemon's merged canvas revision. Those clocks are
independent. Because the transport promise never returned, the App could not
register the exact presentation waiter that already knew how to settle the
new view.

The repair removes that false seam instead of adding another condition:

- the client now owns only exact committed-receipt validation, retained-answer
  replay/acknowledgement, refusal, and abort;
- the App alone owns publication and presentation, keeping the region inert
  across stale snapshots or outages until the exact view fingerprint, default
  state, or removal is observable;
- `reload-publication-lost`, the client publication waiter, and their counters
  were deleted because ordinary stream recovery already carries the same
  user-visible connection sentence; and
- the receipt revision remains part of the internal receipt contract but is
  documented as a source clock the renderer must never compare to its merged
  canvas.

TDD recorded the live defect directly: a receipt at source revision 40 beside
merged revision 3 stayed unresolved under the old client (**0 / 1**). The same
test now resolves without another snapshot, while a new App behavior test
proves an old snapshot during an outage keeps the fence and the recovered exact
view releases it. Tests coupled to the deleted client waiter were removed or
rewritten around commitment and presentation behavior. Current gates are
`tauri-client` **42 / 0**, `App` **58 / 0**, all UI **227 / 0** with 868
expectations, and all core/UI/example TypeScript checks green. Repository grep
finds no remaining reload revision comparison or deleted waiter symbol.

Fable 5/high first returned **GO** on the seam design, then returned a final
code-level **GO with zero MUST and zero SHOULD findings**. It independently
confirmed acknowledgement order, ambiguous replay, abort/unmount, stream loss,
late presentation, coalesced third edits, hidden/removed targets, mismatch
fencing, and the simplification. The architecture document now records the
single-owner boundary.

Status: **the second cross-clock fence is removed and the implementation,
behavior tests, UI suite, types, simplification, and Fable review are green.
Rebuild, transactional install, repeat the same Computer Use A→B proof, restore
the original Shells-only setting, then run final full gates and commit.**

## 2026-08-11 — final installed reload proof and Shells-only restoration green

The final 0.1.7 application was rebuilt after the single-owner reload repair.
Its signed bundle has full CDHash
`0ec7f0738145bab512f4854489510adec0637c2ad41553f016212eae5379d6f0`,
native SHA-256
`0d6276ce5dbdb019599469f713960afd17ea1f1b6328749088bc307570e93f03`,
and macOS sidecar SHA-256
`2b672dade3e52f4f6d4a0081fb2377057f2a8cf5be96d7b9f8f7a753f50a118c`.
The Linux runtime, daemon bundle, and descriptor remain the already-reviewed
`4501b0bbbf57aa884c9a4d1caf01b05ff9598e42f0ad05a26e7de2bc830ed25e`,
`4d5c3b1262452858e9034fe1e15f7aecd06c16f2e72f651a73a358b687edfcbe`,
and
`aade1290aa6c61e2e6b0f82d9dd7dc002344dab6e0912baae5a53758d820c78b`.
A fail-closed installer verified the stopped predecessor, source bundle,
staged copy, signature, executable modes, and every digest before atomically
activating `/Applications/Tend.app`. The installed bundle is byte-identical to
the build output; the prior candidate is retained only as the installer
rollback at `/Applications/.Tend.app.rollback-0ec7f073-20260811-g`.

Computer Use cold-launched that exact installed path against a disposable
local custom view. Editing **Reload proof B** to **Reload proof C** made the
visible **Reload all contexts** action appear. One UI click committed the
reload, rendered C, removed the action instead of leaving it disabled, and
released the region. The private snapshot independently recorded revision 2,
view fingerprint `14317195371252666050`, `pendingVersion: null`, and zero
sessions. Evidence `final-reload-proof.jpg` has SHA-256
`60ab688ae9f7682e4ba57dabcf330a26f9e00e7442730c65eae040c1f8792369`.

The Settings UI then restored
`/Users/brianmeier/.config/tend/contexts`. A verified clean GUI/sidecar stop and
true cold launch proved the persisted setting took effect: the installed app
shows exactly Shells, zero sessions, **Open shell**, and **No shell sessions**.
Revision 1 independently records only `shells`, view fingerprint
`17634569445789987653`, no frame, no pending version, and no sessions.
Evidence `final-shells-only.jpg` has SHA-256
`6eab1896162c1f0e219b0b62f7ca40d15a9461dc37963a1a20e3bc0000c0071f`.
At 34 seconds the native app used 98,992 KB RSS and the single sidecar used
51,408 KB RSS; both processes point to the final installed bundle and the
restored contexts path.

Frozen-code verification is complete: all Bun suites pass **1,288 tests, 5
intentional skips, 0 failures, and 5,648 expectations** across 76 files; Rust
passes **70 / 0**; the focused client is **42 / 0**, App is **58 / 0**, all UI
is **227 / 0** with 868 expectations, and core/UI/example TypeScript checks
pass. Fable 5/high returned final **GO** with zero MUST and zero SHOULD findings
after checking the commitment/presentation seam, replay and acknowledgement,
abort and outage recovery, coalesced edits, hidden or removed targets, and the
deletion of the duplicate client publication waiter.

The separate Pi tool-discovery design question is preserved as research ticket
20. It explicitly compares eager schemas, one stable meta-tool, and a hybrid
without authorizing a public-interface change.

Status: **all requested functional arcs, true Computer Use tmux and devbox
Zellij matrices, disposable moving-session workflow, reload regression proof,
signed install, exact Shells-only restoration, architecture documentation,
simplification, Fable review, and full gates are green. The remaining UI audit
findings require Brian's interface decisions and are reported separately.**

## 2026-08-11 — Fable UI audit complete; interface questions retained

The persistent Fable 5/high session completed the promised read-only UI audit
against the rebuild plan, architecture, actual renderer code, and the final
Computer Use evidence. No file, interface, or product string changed. Several
earlier screenshot-only suspicions were corrected after source inspection:
Tend's icon controls have deliberate tooltips and accessible names; settings,
drawers, frames, reload fences, and drag previews have a strong accessibility
skeleton; authored workflow chips and CTAs belong to context views rather than
Tend core; and the prominent purple top-left pill is the Computer Use capture
indicator at the macOS traffic-light position, not Tend chrome.

Fable's prioritized findings are:

1. Tend process liveness and authored workflow state currently share one visual
   register, so `done` beside green `RUNNING`, or a successfully finished
   one-shot session beside critical `NOT RUNNING`, reads as contradiction.
2. Context-initiated moves are instantaneous snapshot changes. Session identity
   is retained, but movement across contexts is invisible unless the user
   performs the drag or compares screenshots.
3. The terminal attachment window slices the live canvas without enough
   separation, and the product has not chosen whether take-over should default
   to a floating window or a true full-screen take-over.
4. Small muted text and faint cream borders need a measured WCAG contrast pass.
5. One-line session titles truncate at their differentiating suffix; a tooltip
   or middle truncation can improve this without changing the pinned card law.
6. Stable discovery order is working as specified. Pipeline authors can order
   stage directories, but the template documentation does not explain that.
7. Authored views receive a bare dispatch promise and therefore tend to
   hand-roll incomplete pending/refusal CTA behavior; an optional `tend/ui`
   helper could remain within the droppable-view contract.
8. The intentional odd-last-region-wide rule becomes a sparse letterbox for a
   single context.

The smallest coherent follow-up arcs are: distinguish Tend's liveness voice;
make non-drag movement legible; settle and polish take-over composition; apply
contrast/truncation/single-context polish; and add an authored-view pending CTA
helper plus stage-order documentation. Only the contrast, title-tooltip, and
single-context polish arc is decision-free.

The audit leaves four interface questions for Brian:

- Is a dead session an error, or a normal resting/terminal state for one-shot
  work?
- Is take-over fundamentally a floating attachment above a live canvas, or a
  true take-over by default?
- Should context-initiated moves animate, briefly highlight arrival, or remain
  an intentionally calm instant swap?
- Does discovery order remain the complete canvas-ordering story, documented
  for authors, or should Tend eventually own an ordering affordance?

Status: **the functional goal and audit are complete. Further work is a new UI
arc gated by the four product decisions above; no interface assumption was
silently implemented.**

## 2026-08-11 — UI follow-up decisions approved; implementation goal active

Brian resolved all four Fable audit questions:

- a stopped session is a normal resting terminal state, not an error;
- take-over opens full-screen by default and can shrink to a floating window;
- context-initiated session moves animate; and
- Tend owns a deterministic ordering affordance, defaulting to most recently
  updated contexts first.

The active goal implements those decisions as four vertical TDD slices with a
simplification and review checkpoint between each. The stopped-session,
take-over, and move-continuity work remain renderer-local. Deterministic recent
ordering must be based on daemon-owned revision state rather than renderer
arrival timing, so reconnects and restarts cannot silently reorder the same
snapshot. The ordering preference will remain app-owned and will not change the
public SDK, context, command, or terminal contracts.

Status: **code mapping is in progress. No UI or behavior change has landed in
this arc yet.**

## 2026-08-11 — UI slices 1–2 green; ordering design corrected before code

Slice 1 now separates Tend's process voice from authored workflow status.
Alive sessions read `running`; stopped sessions read `resting`. Both are quiet
monospace lifecycle facts rather than authored stamp geometry, and resting no
longer borrows the critical/error tone. The tracer RED observed the old
critical **not running** stamp; the focused suite is now **38 / 0** and UI
types pass. The simplification pass collapsed the two branches to one liveness
element and kept the public `Stamp` atom unchanged for context authors.

Slice 2 now opens each newly taken-over session full-screen. The visible and
accessible control says **Shrink … to floating window**, revealing the already
retained floating geometry; the inverse says **Open … full screen**. Exactly
one session can own full-screen at a time, while other open sessions remain
floating underneath. A full-screen take-over is an `aria-modal` dialog, the
app bar, canvas, and archive drawer become inert, focus enters the window frame,
and **Return to canvas** restores focus to the invoking session card. The
manager and App behavior suites pass **64 / 0** with 247 expectations, and UI
types pass. The simplification checkpoint extracted the one shrink operation,
renamed the internal toggle around full-screen semantics, and stopped the
full-screen callback from firing on unrelated pointer geometry changes.

Fable returned GO on those renderer-local slices and NO-GO on the original
recency proposal before ordering code began. Its finding is the reload class of
bug: local and remote daemons mint independent document revisions, so raw
context update revisions must never be compared after merge. The corrected
design has each source daemon detect user-visible context changes from its wire
projection, while the reading daemon re-mints an observed remote advance on its
single merged revision clock. Persisted state admits the new source field as an
optional migration default of 0; the live wire requires it. Internal-only
token, launch, or terminal-id changes cannot reorder the canvas.

Status: **liveness and full-screen-first take-over are implementation-, test-,
accessibility-, simplification-, and Fable-green. Animated move continuity is
next; deterministic ordering follows only on the corrected single-clock seam.**

## 2026-08-11 — UI slice 3 move continuity green

Context-, agent-, and remote-initiated moves now retain visual identity across
snapshot replacement. The renderer compares the last committed session
locations, measures only ordinary Tend session cards present in both views,
and flies a lightweight ghost from the old region to the new one. A custom
view, a filtered source or destination, or an unmeasurable card degrades to the
ordinary snapshot swap without becoming a new renderer contract. Reduced
motion skips both layout measurement and the ghost while retaining a polite,
atomic move announcement.

The user's own drag does not replay as a second flight: App records a one-shot
session acknowledgement after the drag preview, removes it if the move RPC is
refused, and the transition layer consumes it when the canvas publishes the
move. Move ghosts sit below all attachment windows, so background changes
cannot paint over floating or full-screen take-over. Animation-end removes
each ghost, with a bounded 800 ms cleanup fallback for hidden or interrupted
windows.

The focused behavior proof passes **3 / 0** and UI types pass. Fable first
returned NO-GO on the attachment-window stacking and duplicate local-drag
motion; both were fixed. Its second review returned **GO** with no remaining
MUST correctness or lifecycle defect. The simplification checkpoint kept the
feature renderer-local, reused the stable `data-session-id` seam already owned
by `SessionCard`, skipped forced layout work under reduced motion, and
separated the persistent live region from the decorative ghost.

Status: **move continuity is behavior-, accessibility-, simplification-, and
Fable-green. Deterministic user-controlled context ordering is next, using the
corrected single-clock merge architecture.**

## 2026-08-11 — UI slice 4 deterministic ordering green

The app bar now owns an explicit **Order contexts** selector. Its persisted
default is **Recently updated**; **Directory order** restores the reading
daemon's stable discovery order. Recent ties retain discovery order, search
filters the already-ordered canvas, and pointer-down freezes the visible ids
until finish, cancellation, or blur so a context cannot move beneath an active
drag. A refused preference save leaves the served order standing and prints the
native refusal.

Recency is one truthful reading-daemon clock, never renderer arrival time and
never a comparison of unrelated daemon revisions. Each hosting writer stamps
only its serialized public context projection; private launch, token, and
terminal-custody changes do not count. The reading daemon seeds persisted local
stamps, treats each remote context's first observation as a neutral revision-0
baseline, and re-mints every later visible local or remote change on its merged
revision. A visible Tend frame change deliberately counts as an update. Since
remote history is not durably replicated into the reader, a reader restart
truthfully re-baselines first remote observations instead of inventing recency.

The persisted document migrates missing stamps to 0, while both live decoders
require a safe non-negative integer. Native settings omit the default recent
value, preserving ordinary downgrade compatibility; malformed values fail
closed. The public context-author props remain unchanged.

The simplification checkpoint centralized the serialized-visible comparison
beside the wire projection. Its canonical JSON pass honors JSON boundary
semantics while ignoring object prototypes and key insertion order, preventing
opaque draws rebuilt in a different key order from floating a context forever.
The merger reuses the same comparison for its publication guard instead of
serializing the whole canvas through a second rule. Reversed nested key order,
null-prototype draws, stable ties, first-remote baselines, remote raw-revision
isolation, malformed wires, legacy settings, save refusal, and drag freezing
all have named behavior tests.

Focused gates are green: writer/document/merger **57 / 0** with 134
expectations; App **66 / 0** with 238 expectations; App/canvas/native client
**126 / 0** with 413 expectations before the final comparator refinement; the
remote channel **13 / 0** outside the sandbox that forbids temporary Unix
sockets; core/UI/example TypeScript checks; and native ordering **2 / 0**.
Fable 5/high returned an initial **GO with no MUST findings**, then a final
**GO with no MUST or SHOULD correctness findings** after reviewing the shared
canonical comparator and settings refinement.

Status: **all four approved UI slices are behavior-, accessibility-,
simplification-, and Fable-green. Architecture/rebuild documentation, complete
gates, rebuild/install, and Computer Use proof remain.**

## 2026-08-11 — UI follow-up 0.1.8 installed and Computer Use green

The four approved UI slices are complete in the real installed application.
Before cutover, Fable found that the first candidate still shared build identity
`0.1.7` with the installed daemon. The release identity was therefore advanced
as one ring to `0.1.8` in the TypeScript wire vocabulary, Cargo package and
lockfile, and Tauri bundle configuration. Current-build provisioning fixtures
moved with it; deliberately synthetic `0.1.7-a` / `0.1.7-b` multi-build cases
remain historical test data.

The rebuilt ad-hoc signed bundle passed deep strict signature verification and
reports both bundle versions as `0.1.8`. Its pinned identities are:

- CandidateCDHashFull
  `adf2153e3a52df472dc7b7926657ec1b134dfa861279ca9ccc2a34d03b30ddca`;
- native SHA-256
  `2df4402f9d6fd0f89ed5348bd1b13fb9fdef93e44e6ca6409f4eb5cfab1c78d8`;
- macOS sidecar SHA-256
  `a125f215a75b543b52b94c7b61c46773a0fdfff25f08c20f624f74a3d29368a0`;
- Linux runtime archive SHA-256
  `4501b0bbbf57aa884c9a4d1caf01b05ff9598e42f0ad05a26e7de2bc830ed25e`;
- Linux daemon bundle SHA-256
  `563740be8e47d81f55a9bea3e86efdb401b47431f8b28de9a09ecc4325b6c760`;
  and
- Linux descriptor SHA-256
  `26e9967fdc31da9259d69b16e7d10dcfaf8e5b7756f810b51ec5910307d5b446`.

The one-shot cutover transaction pinned version, full CDHash, native hash, and
sidecar hash against the reviewed source before staging; proved stage equality
and executable modes; activated with same-volume renames; and re-pinned every
identity on `/Applications/Tend.app`, restoring its predecessor on any failure.
Fable 5/high re-reviewed that exact transaction and returned **GO with no MUST
or SHOULD findings**. Activation printed `tend-install-activated`; the installed
bundle is byte-identical to the build output. After acceptance, all eight exact
obsolete rollback bundles were removed as previously authorized. The active
`/Applications/Tend.app` remains.

Complete frozen-code gates are green:

- Bun: **1,308 pass, 5 intentional platform skips, 0 fail**, 5,708
  expectations across 76 files;
- Rust: **72 pass, 0 fail**;
- core, UI, and examples TypeScript checks: green;
- production renderer and native bundle builds: green; the existing 617.93 KB
  renderer chunk warning remains informational; and
- `git diff --check`: green.

Computer Use launched the exact installed path and exercised the product, not
the visual harness:

- the app bar exposed **Order contexts**, defaulted to **Recently updated**,
  persisted **Directory order**, and restored the recent default;
- a visible **Open shell** click created one Zellij session whose neutral
  lifecycle read **running**;
- opening the session replaced the canvas with the full-screen take-over and
  exposed **Shrink Shell to floating window**; shrinking restored the live
  canvas with the terminal in its floating geometry;
- the terminal received `exit` and then Zellij's normal quit chord through
  Computer Use. The same retained card changed to neutral **resting**, gained
  **Revive Shell**, and lost its attachment window. Its visible Kill control
  then returned Shells to zero sessions; and
- a disposable, local-only four-context workflow spawned one ordinary Zellij
  session and moved that same identity through Intake → Inspect → Prove → Done
  from context code. The installed accessibility live region announced each
  transition, including **Moving proof moved from Move proof — Prove to Move
  proof — Done**; the Done card retained its display name, terminal, and
  `same session` card fact. The first fixture draft sat exactly on the 5-second
  RPC deadline and truthfully timed out, so its delay was shortened and the
  entire leg rerun cleanly with no UI refusal. No production code changed for
  that correction, and no model, remote host, or terminal configuration was
  involved.

The disposable workflow session was killed through its visible control, its
contexts directory was removed, and the app setting was restored through the
Settings UI to `/Users/brianmeier/.config/tend/contexts`. A true GUI/sidecar
cold restart now shows exactly Shells, zero sessions, **Recently updated**, and
no frame or pending work. Final evidence is
`.scratch/rebuild/evidence/ui-followup-20260811/shells-only-final.jpg`, 57,022
bytes, SHA-256
`4c345b538cae15ae195f1d02a0ae76e89f841ec6d981b82474b7b9565e655b83`.
At the final restored three-minute sample, the one native process used 107,040
KB RSS and the one sidecar 67,376 KB. Seventy seconds later they were 107,056
KB and 67,536 KB respectively: effectively flat at idle, with both processes
on the installed `0.1.8` paths and the sidecar's exact argv naming the restored
Shells contexts directory.

Status: **all four approved UI arcs, documentation, simplification/review,
complete gates, 0.1.8 cutover, and true installed-app Computer Use acceptance
are green. Shells-only is restored; no push was performed.**

## 2026-08-11 — Shells spacing repair installed and visually accepted

The installed Shells empty state exposed two independent missing layout seams:
the shell rendered `RegionTitle` without the existing
`context-region__header` wrapper, so its intentional 28px separation from the
context interior never applied; and the copy-owned Shells view returned a bare
fragment, so **Open shell**, command failure text, and the empty/session body had
no authored stack spacing. The shell now restores the semantic header wrapper,
which also restores the existing intake-anchor target; the template visual
harness uses the same wrapper so it cannot understate production spacing. The
shipped Shells view now composes its controls and body with the design system's
existing `artifact-stack`. No public interface, copy, command, or behavior
changed.

Behavior-first regression checks first failed on both absent wrappers and then
passed after the two surgical fixes. The full unsandboxed gate is green at
**1,308 pass, 5 intentional platform skips, 0 fail**, 5,711 expectations across
76 files. Rust is **72 / 0**; core, UI, and example TypeScript checks pass; the
production renderer and signed native bundle build pass; and `git diff --check`
is clean. The existing 617.99 KB renderer chunk warning remains informational.

The rebuilt 0.1.8 app keeps the exact prior sidecar SHA-256
`a125f215a75b543b52b94c7b61c46773a0fdfff25f08c20f624f74a3d29368a0`
and changes only the native/app payload. The installed candidate is deeply
signature-valid and pins CandidateCDHashFull
`9bb2af616c5cb2104938666e178691dc91608b0f0014ae9d47cd33d4c15a2e58`
and native SHA-256
`487162515b4fd22472fa347ade6ce9ddb2f880e3334a453cab270914f81a8eae`.
It replaced the stopped predecessor through verified same-volume staging; the
superseded rollback was removed after activation, leaving no Tend staging or
rollback bundles in `/Applications`.

Computer Use launched the exact installed app for the before/after audit. The
shared header repair immediately separated `0 SESSIONS` from the first control.
The live Shells context was still the byte-exact unmodified prior template
(`b35fcec3…`) because Tend deliberately never overwrites copy-owned context
source. A recovery copy was retained during the change; that exact live template
was updated to the reviewed shipped source and committed through the visible
**Reload all contexts** action. The temporary recovery copy was removed after
acceptance. The final installed canvas has clear separation at both boundaries,
retains exactly Shells with zero sessions and Recently updated order, and has no
pending reload or error frame. Evidence:

- before: `.scratch/rebuild/evidence/spacing-fix-20260811/01-shells-empty-before.jpg`;
- final installed/live-context state:
  `.scratch/rebuild/evidence/spacing-fix-20260811/03-shells-empty-live-context-after.jpg`;
- direct comparison:
  `.scratch/rebuild/evidence/spacing-fix-20260811/04-before-after.jpg`.

The prior persistent Fable conversation could not resume because its deferred
marker had expired, so a fresh read-only **Fable 5 / high** session
`620d753e-cad5-4fc2-b7ec-64c0a6f0a680` reviewed the exact code and images. It
returned **GO with no MUST or SHOULD findings** and confirmed that the repair
reconnects two existing layout contracts rather than adding CSS or another
abstraction. Its only in-scope NICE observation tightened the Shells regression
from a substring class-name check to exact `classList.contains`; that focused
suite remains **3 / 0**.

Status: **Shells spacing is fixed in shipped source and the live installed app;
all gates and visual acceptance are green. No commit or push was performed.**

## 2026-08-11 — Installed dark-mode audit: Fable GO

The exact installed `/Applications/Tend.app` 0.1.8 bundle was reviewed through
Computer Use in both its resting Shells canvas and Settings dialog. The audit
captured fresh light and dark states at the same window size, paired them for
direct comparison, and inspected the shipped appearance tokens, shared artifact
primitives, Settings markup, and Shells context view. No source or installed
bundle changed during this read-only review.

Evidence from this run is under
`.scratch/rebuild/evidence/dark-mode-review-20260811/`:

- `01-shells-light.jpg` and `04-shells-dark.jpg` — resting Shells canvas;
- `02-settings-light.jpg` and `07-settings-dark-clean.jpg` — Settings without
  the click halo covering the selected option;
- `05-shells-light-dark-comparison.jpg` and
  `06-settings-light-dark-comparison.jpg` — paired theme comparisons;
- `08-settings-dark-checked-focus.jpg` — keyboard focus confirmed by the
  accessibility tree on the checked Dark radio; and
- `09-shells-light-restored.jpg` — the user's light preference restored after
  the audit.

The existing persistent read-only **Fable 5 / high** session
`620d753e-cad5-4fc2-b7ec-64c0a6f0a680` returned a final, unqualified **GO**:
**no MUST and no SHOULD findings**. It found complete dark-token coverage, no
light-theme leaks, a coherent warm obsidian/brass direction, quiet resting
hierarchy, correct `color-scheme: dark`, and strong concrete text/token contrast
across the visible surfaces.

Fable's first pass mistook a transient blue Computer Use accessibility highlight
around Settings for shipped UI. A second interaction-free capture showed the
same state without the ring; Fable explicitly retracted that finding and its
derived archived-drawer risk. The clean capture also verified the selected Dark
label. A real Tab traversal then focused the checked Dark radio and proved its
brass inset focus ring is visibly functional. Fable retained only optional NICE
polish: the ring's concrete colors measure below the 3:1 non-text guideline
against the selected fill despite being visible; decorative alpha/color-mix
hairlines are not fully resolvable from screenshots alone; and the intentionally
disabled order control becomes extremely quiet behind the modal scrim. None is a
use blocker or warrants changing the interface.

Accessibility scope remains honest: this run verified the resting canvas,
Settings, and one real keyboard-focused control, not every hover, active, error,
drawer, reduced-motion, zoom, or assistive-technology state, and it does not
claim full WCAG conformance.

Status: **the installed dark theme is ready to use as-is. Light mode is restored;
no implementation change, commit, or push was performed.**

## 2026-08-11 — 0.1.8 reviewed state committed on main

Brian approved committing the exact installed and reviewed Tend state from the
monorepo's main worktree. The commit boundary contains the four approved UI
follow-up slices, the single-clock context-recency architecture, session-move
continuity, full-screen-first take-over, neutral resting liveness, lifecycle and
remote-custody hardening, 0.1.8 release identity, architecture and rebuild-plan
updates, the Shells spacing repair, and the compact Computer Use evidence. It
excludes every unrelated Registro and repository-root change.

The frozen scope was reverified immediately before staging: Bun passes **1,308
tests, 5 intentional skips, and 0 failures** with 5,711 expectations across 76
files; Rust passes **72 / 0**; core, UI, and example TypeScript checks pass; the
production renderer build passes with only the existing informational chunk-size
warning; and the Tend diff passes `git diff --check`.

Status: **the complete installed/Fable-reviewed 0.1.8 Tend state is committed on
local main. No unrelated sibling-app change was staged, and no push was
performed.**

## 2026-08-12 — Workers collaboration and reactive-context planning

Two read-only Fable 5 / high architecture passes reviewed the rebuild law, the
current Tend core and shipped contexts, and Brian's current Workers/Pi profile.
The second pass added the approved frontline/background Worker distinction and
worked its roster, hierarchy, lifecycle, messaging, workspace, and UI
consequences to implementation depth. No product, SDK, config, install, or
runtime state changed.

Their reconciled plan is recorded at
`.scratch/workers-collaboration/plan.md`. It keeps caller identity, permissioned
commands, generic context-owned session lifecycle dispatch, and durable bounded
mail in Tend core; keeps Worker roles, hierarchy, workspace policy, reactive
objects, and Pi-profile behavior in user-owned configuration; specifies a
Workers UI grounded in Tend's existing design system; and delays Tend-profile
subagent removal until the complete visible Worker collaboration replacement
has passed E2E. The plan originally had three blocking product decisions and
five non-blocking implementation/product choices.

Status: **the initial design was complete and recorded; implementation remained
paused for Brian's decisions and approval.**

Brian resolved the three blocking product semantics: agents may send to any
session on their hosting daemon while reading only their own inbox; background
Workers report, rest, and wait for explicit Dismiss without timed
auto-archival; and supervisor loss cancels and archives the supervised
background subtree instead of creating orphans. Worker archival must also
reclaim every Tend-managed isolated shallow clone so collaboration cannot grow
disk usage indefinitely. The plan now specifies a durable cleanup queue,
safe managed-root boundaries, descendant cascade behavior, and clone
reprovisioning before restoring a Worker.

Brian then reaffirmed a core Tend invariant: the UI and agents use the same SDK,
so archive cannot have a Workers-only UI route or a cleanup implementation that
only some callers reach. The plan now adds a generic context-owned session
lifecycle seam inside the single core kill/archive/restore implementations.
The session durably remembers only its lifecycle-owner context; core stops the
terminal and dispatches the context cleanup before committing removal, while
the Workers context alone knows which managed clone is safe to delete. Move
preserves that lifecycle owner. Cleanup failure leaves a stopped, visible,
retryable session instead of leaking disk or pretending archive succeeded.

Status: **the blocking decisions are recorded; implementation remains paused
until Brian approves the resulting plan.**

Brian approved renaming context-authored `commands` to **actions**. The plan
now distinguishes Tend verbs, context actions, agent-facing tools, and actual
terminal commands. The pre-1.0 migration is intentionally clean rather than
dual-surfaced: `ContextConfig.actions`, `ActionSection`, and
`actions.<context>.<action>` replace the old SDK/config, type, and route/tool
names end to end. The implementation arc includes app dispatch, errors, tests,
shipped and personal context source, architecture/user documentation, and
website copy; stale copied contexts receive one targeted rename error rather
than a permanent compatibility alias. `CommandCaller`/command access in the
design are correspondingly renamed to `ActionCaller`/action access, with
context provenance remaining separate from authenticated action principals.

Brian initially requested a separate Fable implementation-planning pass plus
model-routed builders and reviewers. Before that pass produced output, he
superseded the choreography in favor of one primary Claude Code builder and one
later Codex review. The active plan now begins with a self-contained
implementation handoff: objective, repositories, dirty-worktree cautions,
binding decisions, safety boundaries, read order, arc method, and stop
conditions. The same builder implements the serial arcs and performs the
required between-arc red/green, simplification, self-review, second-green, and
progress updates; Codex independently reviews the finished diff and evidence.
No private Fable report, ticket pass, model routing, or reviewer relay is a
prerequisite.

The attempted Fable planning process was stopped before it returned a report or
changed source. No builder or implementation change was made during this
planning simplification.

The plan's new top-level handoff is sufficient on its own: it names the local
Tend/site root, remote personal-config source, Beehive and live-config safety
boundaries, dirty-worktree files to preserve, binding decisions (including no
workspace `lifetime` field), one-SDK invariant, serial red/green/refactor/review
method, exact final Tend gates, the unrelated SIGTERM RED-test exception, and
the final Codex review boundary. CP-0 and the five formerly recommended
defaults are recorded as approved so the builder is not forced into another
planning round.

Status: **the self-contained plan is ready to paste into one Claude Code
session; no implementation has started.**

## 2026-08-12 — Arc D: the collaboration amendment is law

Brian handed `.scratch/workers-collaboration/plan.md` to one builder session
and resolved the final open choices before work began: the editable
personal-config source is the local `~/dev/ai-sharing/brian-setup` clone
(freshly pulled to `e40be9e`; four dirty local pi files are preserved in the
ai-sharing stash `workers-collab: local pi files superseded by devbox push`
for Arc P reconciliation); in-place personal-context edits may break the
installed 0.1.8 app's context loading until cutover; lifecycle-cleanup failure
stays a caller-visible speakable refusal with no new frame kind; and the
`await` bound rose to a 10-minute default with a 2-hour per-call maximum
because agents legitimately wait on slow model turns.

`docs/rebuild-plan.md` now admits the approved public contract dated
2026-08-12: `sessions.send` as the tenth verb with `sessions.messages` and
`sessions.await` as catalogue reads (`kind: "verb" | "read"`, still one list
read twice); the end-to-end `commands` → `actions` rename with a single
targeted migration error and no alias; `ctx.caller` (`ActionCaller`) and
`access: "user"` enforcement at both tool projection and the daemon boundary;
bounded mail (16 KiB bodies; a mailbox retains at most 1,000 messages and
1 MiB and refuses further send speakably; snapshots carry only
`mail: { revision, count }`; pages cap at 32; the read cursor is
client-owned); the `sessionLifecycle` authoring section with the recorded
`SessionLifecycleOwner` dispatch fact and the custody-stop → hook → commit
ordering (60-second per-invocation bound, fail-closed, move never reruns or
rewrites it); the projections-never-fork invariant in §4; objects-before-
sessions for the pr-babysitters and pr-reviewers templates; and the §11
doctrine entries "Roles are userland" and "Observation is not execution".
The mailbox byte cap deliberately landed at 1 MiB rather than the 4 MiB
floated in planning: the one writer persists the whole document per write,
and mail must never recreate the memory incident.

`src/rebuild-plan.test.ts` was the arc's red/green: the old nine-verb ratchet
failed against the amendment and now pins the ten-verb list, the mail reads,
the actions namespace, the caller/access contract, `SessionLifecycleOwner`,
the one-implementation sentence, and the userland-roles doctrine (2 pass /
0 fail). `git diff --check` is clean. No code, config, or install changed;
the intentionally RED SIGTERM sidecar test remains untouched and unrelated.

Status: **the law admits the collaboration contract; implementation may now
reach the public interfaces, starting with the Arc N rename.**

## 2026-08-12 — Arc N: context commands are actions, end to end

An Opus implementer executed the rename under this session's review, guided by
an exploration pass that mapped all four route-literal parse sites
(`procedures.ts`, `daemon-server.ts` agent scope, `remote-routing.ts`, the pi
extension's refresh barrier), both construction sites, and the false-positive
hazards (the Tauri-native `invokeCommand`, `AttachCommand`, SSH command
machinery, and the templates' shell `command.ts` runners — all untouched).

`ContextConfig.actions` / `ActionSection` / `ActionInputSchema` /
`InferActionInput` replace the command names; `src/tend/command-schema.ts`
moved by git mv to `action-schema.ts` with its test; the wire and tool
namespace is `actions.<contextId>.<action>` with no alias or dual
registration; the app dispatcher is `dispatchAction` and `RegionProps.dispatch`
names an action; every speakable error, shipped template, view, test, the
architecture document, and the website sentence renamed. Brian's personal
contexts under `~/dev/ai-sharing/brian-setup/tend` renamed too (that tree is
untracked in ai-sharing — no git baseline exists; worth committing later). A
pre-rename config now hears the one targeted migration error:
`defineContext does not know the key "commands" anymore — context commands
became actions; rename the section to "actions".` — written red-first in
`src/tend/index.test.ts`.

Gates, re-run independently by the reviewing session: Bun **1312 pass /
5 intentional skips / 1 fail**, and the one failure is verified by name to be
the intentionally RED `SIGTERM bounds a real daemon even when admitted context
code never settles` from the separate paused shutdown goal — zero unexpected
failures. Core/UI/examples TypeScript checks pass; renderer build passes with
the known informational chunk-size warning; sidecar artifacts build; Rust
**72 / 0**; Brian's personal tend suite **22 / 0**; a repo-wide straggler
sweep for the old names returns nothing; `git diff --check` is clean. The
simplification pass found a pure surgical rename with nothing to simplify.
Brian's protected dirty files (`machine-ssh.*`, `context-discovery.*`, the RED
sidecar test) are byte-identical to their pre-arc state.

Status: **the public actions concept is real end to end; Arc B1 (caller
identity and action access) is next.**

## 2026-08-12 — Arc B1: actions know their caller; user-only actions are real

An Opus implementer built the arc red-first under this session's review. The
SDK exports `ActionCaller` (`{kind:"user"} | {kind:"agent", sessionId}` — the
token never rides it), `ActionAccess`, and `ActionProps = ContextProps &
{ caller }`; an action's `run` now receives `ActionProps` while loop and
arrival ctx are unchanged. `ActionSection` gained the optional
`access: "all" | "user"` field, validated closed with the speakable
`The action "<name>" access must be "all" or "user".` Absent means "all", so
every existing action behaves identically.

Enforcement is double-walled from one config fact: each activation builds its
full tool list and an agent list that omits `access: "user"` actions, and
hosting's `actionTools({kind})` projects by audience, so the `tools` read and
therefore the pi adapter never show an agent a user-only action; and
`invokeAction` — after re-resolving the credential and deriving the caller —
refuses an agent with `The action "<name>" is the user's; the Tend session
credential cannot reach it.` before `run` executes. The walking-skeleton E2E
proves all four matrix rows over the real socket: agent tools omit, user tools
include, the Bearer-credential POST answers the pinned 400 refusal, and
`ctx.caller` stamps `{kind:"agent", sessionId}` / `{kind:"user"}` from the
wire truth alone.

Gates, re-run by the reviewing session: Bun **1315 / 5 skips / 1 fail** with
the one failure verified to be the intentionally RED SIGTERM sidecar test;
TypeScript core/UI/examples pass; Rust **72 / 0**; Brian's personal tend
suite **22 / 0**; `git diff --check` clean. Deferred deliberately: one
consolidated `docs/architecture.md` update covering B1–B4 lands after B4.

Status: **caller identity and action access are enforced at both projection
and invocation; Arc B2 (durable mail and bounded waiting) is next.**

## 2026-08-12 — Arc B2: durable mail and bounded waiting are real

An Opus implementer landed the tenth verb and the two reads under this
session's review. `sessions.send` commits author-stamped, bounded mail through
the one writer (16 KiB bodies; 1,000 messages / 1 MiB per mailbox with
speakable backpressure refusals; per-mailbox revisions from 1; retry dedupe on
the existing invocation store; sending never revives a resting session and an
archived recipient refuses). `sessions.messages` pages ascending by revision
(≤ 32 per page), reads live-then-archived so the preserved archive mailbox is
readable, and scopes a session credential to exactly its own inbox.
`sessions.await` parks in a waiter registry outside the document
(`src/session-mail.ts`), fed by one writer subscription — no polling, no
writer occupancy — with one guarded settle path for all five outcomes
(standing answer, commit wake, timeout, caller abort via the new
`ProcedureExecutionContext.signal`, shutdown drain that rejects every parked
wait before retirement proceeds); handle-side waits ride `tend.manage`, so
activation retirement cancels them. "Gone" means off the canvas — killed or
archived — and message-awaits belong only to session credentials; both pinned
by test.

The catalogue is now twelve descriptors with `kind: "verb" | "read"` and four
compile-time pins (missing OR mis-kinded entries fail to compile);
`TendVerbName` stays the ten writes. The remote landmine is closed:
send/messages joined the forwarded session verbs and await forwards with a
per-call deadline override (clamped timeout + 10 s) on the daemon channel
client. Every strict decoder now admits the session `mail` summary
(state document optional-decode for old files; required on the live wire
through daemon-channel-client, canvas-stream, client, snapshot-merge), and
`RegionProps.sessions` carries it — the law's §8 block was amended to match,
with the ratchet still green.

Gates, re-run by the reviewing session: Bun **1360 / 5 skips / 1 fail** (the
intentional RED SIGTERM test — 0 unexpected); TypeScript all three projects;
Rust **72 / 0** with zero Rust changes; renderer + sidecar builds; Brian's
personal suite **22 / 0**; `git diff --check` clean. New coverage includes 30
session-mail tests, document-compat, revocation-cancels-wait, deadline
override, and a two-agent walking-skeleton E2E (send, own-inbox refusal,
parked wake, retry-once, summary through the renderer decoder).

Status: **mail and bounded waiting are law-conformant end to end; Arc B3
(default mail affordances) is next.**

## 2026-08-12 — Arc B3: the default card speaks mail

An Opus implementer landed the affordances red-first; this session reviewed
the diff, re-ran every gate, and the implementer verified both themes live
(vite harness + browser: drawer opened in the `mail` and `mail-dark` fixture
states, user/context bodies in print and agent bodies in the hand, a real
send driven end to end). The default card now carries the quiet mail toggle
with its unread summary (client-owned cursor: per-card seen-revision state
advancing only past successfully rendered mail), a drawer that fetches
nothing until opened and then pages `sessions.messages` forward to the end of
the bounded mailbox, and a send affordance whose author is stamped by the
daemon — the input imposes no local cap because the 16 KiB bound has one
owner. `TendSessionVerbsPort` gained `send`/`messages` with a strict
`decodeMailboxPage`; `SessionAffordances` mirrors kill/rename; the view
surface pins grew `SessionMail` plus the Mail/Send lucide icons in both
directions of the cross-process ratchet; droppable-source specifiers are
unchanged. Flagged, deliberately untouched: dead `.session-card__reply-*`
CSS from 0.1.7 awaits a later consolidated cleanup.

Gates, re-run by the reviewing session: Bun **1378 / 5 skips / 1 fail** (the
intentional RED SIGTERM test — 0 unexpected); TypeScript all three projects;
renderer + sidecar builds; Rust **72 / 0** untouched; Brian's personal suite
**22 / 0**; `git diff --check` clean.

Status: **default mail affordances are live in the droppable source; Arc B4
(one-path session lifecycle) is next.**

## 2026-08-12 — Arc B4: one path through archive, kill, and restore

An Opus implementer landed the lifecycle seam red-first; this session
reviewed the dispatch code and re-ran every gate. `defineContext` accepts the
closed `sessionLifecycle` section; spawn records the document-internal
`lifecycleOwner` only when the spawning context's active config declares it;
move never rewrites it; old documents decode (optional-key compat). The one
archive/kill implementation now runs: same-id in-flight guard → terminal
custody stop → the owner's `remove` hook on its CURRENT activation, outside
the writer lock, bounded at 60 s through the Timers seam → only then the one
committed disposition; restore dispatches the owner's `restore` hook before
the record returns. Every failure — hook error, timeout, unavailable owner —
refuses speakably, leaves the stopped session resting and visible, and
retries safely; fail-closed extends to restore (the safe half is staying
archived). Cascades to other owned sessions re-enter the same verb path;
archiving the very session a hook is handling is refused, not recursed. A
moved-away session is still released by the context that made it — on the
owner's current activation, with the session arriving only as the event
summary. The walking-skeleton E2E proves user wire call, context closure,
agent-credentialed action, and restore all reach the same hook, falsified in
both directions. The implementer also closed a real remote gap: forwarded
archive/kill/restore now carry a 70 s channel deadline so a slow remote hook
is not abandoned by the flat 5 s unary bound.

Gates, re-run by the reviewing session: Bun **1399 / 5 skips / 1 fail** (the
intentional RED SIGTERM test — 0 unexpected); TypeScript all three projects;
renderer + sidecar builds; Rust **72 / 0**; Brian's personal suite **22 / 0**;
`git diff --check` clean.

Status: **the core collaboration primitives (caller identity, mail, bounded
waiting, lifecycle dispatch) are complete; the Workers arcs in Brian's
configuration begin, alongside one consolidated architecture-doc update.**

## 2026-08-12 — Arc W1: the durable Workers roster replaces the cap

An Opus implementer rebuilt Brian's workers context around the plan's §5.2
roster; this session reviewed the code directly (the brian-setup tree is
untracked, so review was by reading, not diffing). `MAX_LIVE_WORKERS` and the
in-memory `pendingWorkers` counter are gone repo-wide. New userland modules
`lib/worker-roster.ts` (private 0700 state directory, 0600 temp-plus-rename
atomic writes, lstat/symlink refusal, exact-shape validation, intent-before-
spawn) and `lib/worker-delegation.ts` carry both roles with the plan's
workspace defaults over the existing validated `managed-workspaces` module.
`delegate` and `inspect` are agent-callable actions; origin is stamped from
`ctx.caller` wire truth (`originFromCaller`), never input. The personal
suite grew 22 → **43 pass / 0 fail**.

The reviewing session added the missing build gate: all five personal
contexts (workers, planner, pr-reviewers, pr-babysitters, shells) build and
validate through Tend's real `context-build` against the amended SDK —
workers answering `delegate, inspect, resume-conversation`. W1 scope
deliberately excludes mail adoption, cascade, dismiss/stopTree, and clone
reclamation — that is Arc W2.

Status: **the roster is durable, intent-first, uncapped, and caller-
authenticated; Arc W2 (collaboration and lifecycle) is next.**

## 2026-08-12 — Arc W2: Workers collaborate, cascade, and clean up after themselves

An Opus implementer landed the collaboration arc in Brian's configuration;
this session verified the suite, the five-context build gate, and the restore
path directly. The workers context now declares the B4 `sessionLifecycle`
hooks: `remove` persists a durable cleanup intent (`cleanup.json`, same
private-list discipline as the roster) before side effects, walks supervision
and archives every supervised background descendant deepest-first through
the one `tend.sessions.archive` path (each nested call re-entering core and
its own hook), reclaims only its validated isolated clone after proving it
via the new `ManagedWorkspaces.list()`, and drops the intent last; `restore`
reprovisions the recorded repository/branch at the same managed path and
refuses if the clone is not where the roster recorded it. Frontline Workers
are structurally unsweepable (never anyone's child); moved-out Workers
detach themselves and their subtrees. The implementer's own testing surfaced
and fixed a real hazard: the activation drain now never deletes the
workspace of a still-visible Worker whose archive refused — the queued
intent waits for the retry. `dismiss` and `stopTree` are user-only actions
riding the same verb (partial stopTree answers {stopped, spared, failures});
delegation briefs carry the supervisor's sessionId so Workers report over
`sessions.send` and coordinators wait on `sessions.await`; `inspect` joins
an exact mail summary by paging the public read, while the loop draw
deliberately omits a per-tick unread count rather than fake one (F1 may
revisit). The draw is the grouped `WorkersProjection` with cleanup failures
drawn explicitly.

Gates, re-run by the reviewing session: personal suite **59 / 0** (was 43);
all five contexts build through real `context-build` (workers answering
`delegate, inspect, dismiss, stopTree, resume-conversation`); the michiadas
tree is untouched by this arc. Judgment calls accepted, including
no-synthesized `outcome` (reports are mail) and permissive dismiss (the CTA
is the user's; state is drawn).

Status: **collaboration, cascade cancellation, crash-safe reclamation, and
restore reprovisioning are real and tested; W3/F1/F2 (the Workers UI) is
next, with installed-app Computer Use deferred to the Arc A live phase.**

### W2 addendum — the W1 flags folded in (62/0)

The W2 implementer checked all six W1-report flags against its shipped work.
Two produced real changes, re-verified by the reviewing session (personal
suite **62 / 0**, five contexts OK, tsc exit 0 over the whole personal tree):
`discardPending` now lets an explicit user dismiss-by-slot reclaim a
crash-orphaned pending delegation's prepared clone (never the activation
sweep — a pending entry cannot prove its session absent elsewhere), with
`dismiss` taking exactly one of sessionId or slot; and supervisor loss keeps
a Worker in its tree while the tree's frontline head is still present,
dropping only the supervisor link. Recorded subtleties: `settle()` is
deliberately two atomic writes (roster archived, then intent dropped —
a crash between re-drains to a validated no-op), so any future cross-context
lock must cover both files; and `inspect`'s reconcile now also drains the
cleanup queue, so it can trigger idempotent reclamation. The pending-card
dismiss CTA and the intact-tree grouping were handed to the W3 UI arc as
binding states.

## 2026-08-12 — UI descoped; SDK firmness reviewed

Brian stopped all UI work mid-W3: context UI is user configuration and stays
flexible, and he will build it himself later. The W3 folder-model rework
(spec + view, personal suite 79/0, both themes browser-verified, zero
public-interface change) remains in the tree as input, not a deliverable.
The plan carries a dated amendment; Arc A narrows to the functional E2E.

In its place, the lead session wrote the evidence-based SDK-firmness review
(`.scratch/workers-collaboration/sdk-firmness.md`). Verdict: the SDK
supports everything asked — every behavior maps to a shipped mechanism with
tests, and the whole Workers model including the folder UI landed without
any core change beyond the approved law amendments. Named honestly: the
mailbox ceiling is the one real future risk (bounded conversation never
drains while a session lives — a long-lived coordinator will eventually make
its senders refuse; watch at CP-3, amend with a drain affordance if daily
use hits it); pinned view imports, no loop-side mail summary, spawn-time
card slots, and the userland roster lock are known, designed-around limits.

Status: **SDK firm; Arcs P and R proceed; Arc A becomes the functional live
proof.**

## 2026-08-12 — Arc P: the Tend profile cannot create hidden Pi subagents

An Opus implementer landed the profile enforcement in brian-setup/pi under
this session's review. In the `tend` workflow profile: the two subagent
tools are withheld from the served set AND blocked at tool_call (Pi's API
has no unregisterTool, so withhold-plus-block is the registration-level
equivalent — the model is never served the tool and a resumed transcript
cannot call it); the MCP code-mode `agent()` helper and generic tool proxy
refuse with one sentence defined once (`The Tend workflow profile does not
create hidden Pi subagents — delegate through this context's Tend actions,
or switch back with /workflow-profile native.`); child launches strip
TEND_SOCKET/TEND_SESSION_TOKEN under tend only; the pi-subagents skill and
docs are profile-conditioned. Keying is the LIVE profile (module singleton
written on every selection; env only a pre-selection fallback): a
mid-session /workflow-profile switch changes the surface both ways with no
restart, and a rejected profile name changes nothing. Native is proven
unchanged at four levels, including real subagent process-tree suites
(77/1 skip/0 fail) and byte-identical tool-array round-trips.

The stash reconciliation folded Brian's unpushed bootstrap_tend function,
README workflow-profiles documentation, and AGENTS.tend.md wiring into the
pushed tree (stash left intact), while keeping the pushed model settings.
The committed AGENTS.tend.md dangling symlink (devbox-absolute) was
materialized as real content — the pre-existing red in pi/tests is gone.
The reviewing session removed the stale `.gitignore` rule that made the
whole workflow-profile directory invisible to git (it was a machine-specific
symlink until today; it is now real source, visible as untracked). Noted
for deploy: the devbox checkout still has the symlink and will need it
replaced by the real files when this commits and pulls.

Gates: pi/tests 21/0 (was red); extensions suite 328 pass / 1 skip / 7
environmental failures proven pre-existing against a HEAD-restored copy
(missing monorepo checkout, Linux /proc, custom core, node_modules);
personal tend suite 79/0 re-verified; bootstrap dry-run clean; strict tsc
over the changed surface exit 0. Deferred to live acceptance: one manual
/workflow-profile tend tool-list check in a real pi session.

Status: **the supported Pi subagent surfaces are enforced away in the Tend
profile with native byte-identical; Arc R (object-first reactive contexts)
is next.**

## 2026-08-12 — Arc R: seeing is automatic, starting is the user's

An Opus implementer converted both trees to object-first discovery; this
session re-ran every gate and fixed the stale architecture.md flow bullets
it flagged. Shipped templates: planner's `plan` is user-only with a stale-
identity refusal; pr-babysitters draws authored PRs and never spawns or
auto-revives (revive is execution) — the user-only `babysit` re-reads and
spawns one focused session; pr-reviewers draws review requests with NO
checkout or waiting session structurally (the loop takes no workspaces
argument), `review` point-reads → prepares → spawns in pinned order, a
merged PR leaves through the one archive path with a `sessionLifecycle`
hook deleting the managed checkout before commit (failed removal refuses,
session stays recoverable), and the whole waiting-shell signal-file
protocol was deleted rather than left dead. A hosting-level test proves the
agent tool projection carries none of the three CTAs. Brian's copies follow
the same shape onto devbox/Pi specifics with new bounded gh/linear readers
(pagination-to-exhaustion, repeated-cursor and foreign-URL refusals),
`subject:slot` display-name identity joining objects to sessions and
lifecycle hooks reclaiming exactly the named clone.

Gates, re-verified: core Bun **1410 / 5 skips / 1 fail** (the intentional
RED SIGTERM test only; two load-induced timing flakes in intermediate runs
passed in isolation and in the final run); TypeScript all three projects;
personal suite **116 / 0** (was 79); five contexts + five views build; both
repos `git diff --check` clean; michiadas changes confined to examples/.
Accepted judgment calls: loops reconcile (archive-on-closed/merged) but
never create; merged-only archive for reviewers; no `restore` hook on
pr-reviewers (restore would need a network re-prepare — flagged to Brian);
Brian's Linear decoder pins no team key; `linear`/`gh` presence on
dev-brian is unverified and joins the Arc A live checklist.

Status: **reactive contexts are object-first in both trees; Arc A
(ai-pr-review adoption, then the functional live E2E) is the last arc.**

## 2026-08-12 — Arc A (source side): ai-pr-review speaks Tend

An Opus implementer gave the ai-pr-review skill its Tend execution mode;
this session verified the gates and reviewed the skill content. Selection is
profile-conditioned exactly like Arc P's pattern: SKILL.md gains one
additive "Workflow Profile Routing" section (native mode byte-unchanged
below it) routing the `tend` profile to a new `tend-mode.md`, which changes
only Phase 4's mechanism — each review lane runs as a visible background
Tend Worker delegated through `actions.workers.delegate`, reports fan in
over `sessions.send`/`sessions.await`, and synthesis stays with the
coordinator. The mode never probes the withheld subagent tools ("a refusal
is noise, not information") and handles the context-scoping truth honestly:
a session spawned by PR Reviewers' Review button holds no delegate action,
and the skill says so and offers the two real options (delegate a frontline
Worker with the review as its goal, or a labelled single-pass review with
Brian's agreement) rather than silently degrading — no hidden fallback
exists in either direction.

The live-acceptance runbook is written at
brian-setup/tend/docs/live-acceptance.md: preflight P1–P3 (source gates,
installed build identity, Arc R's linear/gh-on-devbox check) and A1–A17
covering the full functional matrix — discovery-without-creation, approval
→ prepare → spawn, closed-PR refusal, frontline + nested background
delegation, model-route verification, shared-checkout discipline, peer
inspect, bidirectional mail with a parked wait, report → rest → dismiss,
confirmation-gated posting, supervisor cascade + reclamation, stopTree
sparing frontline, daemon-restart reconciliation, move/revive, the
no-hidden-subagent tool-list check, and native-unchanged.

Gates, verified by the reviewing session: pi/tests **31 / 0** (was 21),
personal tend suite **123 / 0** (was 116), five contexts + five views
build, ai-sharing `git diff --check` clean, michiadas untouched by this
arc. The build phase of the workers-collaboration plan is complete; the
LIVE phase (install ritual, devbox, real Pi sessions) awaits Brian's
explicit go, following the runbook, with the Codex review after.

### Arc A addendum — the full source-side report

Details beyond the reviewing session's independent verification, now on the
record: (1) `delegate` gained an optional validated `model` input (the
skill's per-lane model routing is a non-negotiable and every lane would
otherwise launch on the profile default) — spread into the recorded launch,
deliberately NOT persisted to the roster so revive replays the route and the
strict decoder is untouched; six red-first tests including refusals before
clone and intent. (2) AGENTS.tend.md's "do not wait for a child result"
flatly contradicted the mandated send/await fan-in; the bullet now permits
bounded waiting on durable visible artifacts (session mail included) while
still forbidding private channels — the old sentence's absence is pinned by
test. (3) The shared-checkout choice is named with both hazards: dismissal
never reclaims shared paths (deliberate, outside the isolated namespace),
and two concurrent Tend-mode reviews of one branch must not share the
checkout. (4) The extensions-suite drift (326/9 vs the 328/7 baseline) is
environmental (missing ~/monorepo on this Mac); no failing file reads
anything this arc changed.

Two flags for Brian: the Workers view has no Delegate CTA (UI descoped), so
the first Worker of a fresh tree starts via the user RPC on the socket —
runbook covers it, a CTA belongs to his later UI work; and a pre-existing
drift in poll-for-reviews.ts:436 references a nonexistent "Programmatic
Runs" SKILL.md section — left unfixed because fixing it changes native
behavior, wants its own decision.

### Arc A follow-up — the Programmatic Runs drift is fixed

Brian approved fixing the drift the Arc A implementer found:
`poll-for-reviews.ts` instructs its background reviewer to follow the
skill's "Programmatic Runs section", which did not exist. The section now
does — added to ai-pr-review/SKILL.md above "Authored PR feedback",
defining exactly the adaptation the extension's contract already
compresses (no Phase 1; one reviewer pass plus verifier discipline; draft
only with Phase 7 never running; Phase 8 cleanup still applies; the
caller's task text wins on schema/path). The extension needed no change —
its reference is now accurate — and a new ratchet test pins both halves
together so the reference cannot drift again. pi/tests: **32 / 0**;
`git diff --check` clean. The remaining Arc A flags (no Delegate CTA,
untracked brian-setup/tend, no committed personal tsconfig) stay noted per
Brian.

## 2026-08-13 — the live acceptance is an integration suite

Per Brian's direction, the manual runbook became `tend/acceptance/` — an
opt-in suite (`TEND_ACCEPTANCE=1 bun test acceptance/`, five files, ~30-45 s)
running the real daemon over a real socket, real state directories, real
roster/cleanup files, real git clones over the real ssh transport (local
bare fixture repos via GIT_SSH_COMMAND), real lifecycle hooks deleting real
directories — with deterministic scripted agents holding real credentials in
place of LLMs, and Brian's actual controllers/lifecycle/roster code under
test via copied fixture contexts whose only test-owned line is the machine
declaration. Coverage maps A1–A15 plus A11's choreography mechanics;
A16/A17 point at Arc P's suites; the runbook is now an Automated section
plus the residual live checklist (install identity, devbox CLIs, real
model-route pgrep, real review quality, real pi tool list, one native
subagent run).

The suite earned its keep immediately: **it found a shipping-blocking
defect** — `validOrigin` validated the wire-stamped Tend session id against
Pi's conversation-UUID shape, so every agent-delegated lane would have
refused live (`The Pi session id is invalid.`) while every unit test's UUID
fixture passed. Fixed with a separate `validTendSessionId` (Pi's validator
still guards resume) plus regression tests; the reviewing session verified
the fix and the suite red/green around it.

One flake was then driven out rather than tolerated: A9's park timed out on
~half of loaded-machine runs. Root cause was scripted-agent cursor drift —
the sync loop could burn a park waiting for mail it already held, and the
final park raced its own cursor; `src/session-mail.ts` is untouched and its
standing-check → register → re-read ordering was verified correct by the
reviewing session. The agents now read the whole mailbox before deciding to
park (`awaitUntil`) and re-park on expiry per the law's own pattern without
ever dressing a timeout as a wake (`parkForMessage`); the park-proof elapsed
assertion survives. Evidence: a **10/10 loop** of the full acceptance suite
on the reviewing session's machine.

Gate note: a concurrent session's adversarial run plus Spotlight churn
pushed the machine to load ~40, where the default suite's 30 s/6 s
timing-bounded tests (remote-hosting, context-transfer, walking-skeleton
reload fences) flake in aggregate; all pass in isolation even under that
load, and the default suite's quiet-machine profile remains 1410 pass /
10 skips (5 + 5 acceptance) / 1 intentional RED. Personal suites: 125/0
(tend, +2 session-id regressions) and 32/0 (pi).

Status: **the acceptance suite is reliable and has already paid for
itself; the residual live checklist (P1–P3, L1–L4) and the Codex review
remain, both on Brian's word.**

### Acceptance-suite addendum — the full A9 root-cause report

The harness author's deterministic reproduction confirmed and enriched the
reviewing session's verdict. Core was exonerated by direct probe: a re-park
after a timed-out park wakes on the next send, and the standing check
answers a stale cursor in one millisecond — no waiter-registry miss exists.
The flake was two compounding test-side defects: `awaitMail` cursor drift
(a peer's hello swallowed into the introduction read left the sync loop
parking 20 s for mail already held — one burn per peer, the exact ~48 s
signature) and the test's readiness barrier legitimately outrunning alpha's
single park bound. Fixed at the source (`awaitUntil` judges the whole
conversation before parking; `parkForMessage` re-parks under guard and
never dresses a timeout as a wake), and — the find that mattered most —
the same class was fixed pre-emptively in `coordinator.ts`, where it would
not have flaked but *silently synthesized from fewer reports than were
sent*: a wrong quiet answer, now a loud guard failure. A separate A11
sequencing flake (asserting a lane's rest before the lane rested) was
fixed by waiting for the end being asserted. A9 now also pins the exact
woken revision, both clocks' elapsed, `parks === 1`, and a `synced−sent
< 5 s` regression guard the old burn fails outright. Evidence: 10/10 green
under deliberate 16-way load with the run-time spread collapsed to
37–45 s (no hidden waits remain), matching the reviewing session's own
independent 10/10 loop; default suite unchanged at 1410 / 10 skips / 1
intentional RED.
