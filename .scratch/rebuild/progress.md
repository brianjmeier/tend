# Rebuild progress — plain terms

Updated 2026-08-03, fourth build session, arc-C amendment implementation.
The law is
`docs/rebuild-plan.md` (NINE verbs since amendment 01). The ticket
ledger is `issues/` here; every resolved ticket carries an `## Answer`
with its decisions. Gate reports: `gate-arc-a.md`, `gate-arc-b.md`.

Current operating rule (Brian, 2026-08-03): use Sol xhigh for all
delegated work. Every arc gets one builder, then a simplification pass
and an independent adversarial review before the next arc. The root
agent verifies all four gates itself, makes explicit-path commits, and
does not push. Never touch `~/.config/tend/`; Brian owns the cutover.

## How to continue (Brian's operating rule for the next session)

Keep the MAIN session's context small: spawn **one Sol xhigh subagent
per arc** to do the building; the main session only briefs it (point it
at the plan + this file + the arc's tickets), reviews its report, runs
the between-arcs gate (separate Sol xhigh simplify + review subagents),
and asks Brian the questions. Each subagent creates and closes its own
goal. Test-first evidence and the independent gate are mandatory; a
builder's self-review is not the between-arcs review.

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
