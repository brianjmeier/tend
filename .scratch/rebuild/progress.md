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
