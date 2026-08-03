# Rebuild progress — plain terms

Updated 2026-08-03, second build session, mid-arc-C. The law is
`docs/rebuild-plan.md` (NINE verbs since amendment 01). The ticket
ledger is `issues/` here; every resolved ticket carries an `## Answer`
with its decisions. Gate reports: `gate-arc-a.md`, `gate-arc-b.md`.

Second-session amendment to the operating rule: Opus 5 may build
*really simple* tasks (one surgical file, everything enumerated in the
brief, kept small); Fable 5 builds everything arc-sized. Headless
spawns don't inherit interactive permissions — an Opus headless run
could not run `cargo`; verify its gates yourself.

## How to continue (Brian's operating rule for the next session)

Keep the MAIN session's context small: spawn **one Fable 5 subagent per
arc** to do the building; the main session only briefs it (point it at
the plan + this file + the arc's tickets), reviews its report, runs the
between-arcs gate (simplify + review subagents), and asks Brian the
questions. If the Agent tool dies with "fork failed: Device not
configured", spawn headless instead:
`claude -p "$(cat prompt.txt)" --model claude-fable-5 --permission-mode acceptEdits`
backgrounded with a `wait` so one notification covers it.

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

IN FLIGHT RIGHT NOW: a headless Fable agent ("arc-c-completion") is
building the rest of arc C — the `RegionView.tsx` view loader (bundle
fetch through the client port, blob import against
`tend-view-runtime`'s globals, RegionProps per §8, error boundary →
default view), `dispatchCommand` on the client port, App wiring
(view present → loader), the `visual.tsx` fixture-options one-liner,
ticket 13's types installer (into a GIVEN dir, carried as a test) and
copy-component machinery (no new chrome — the affordance surface is a
Brian question), and the `## Answer` blocks on tickets 12/13. Its
report lands at
`/private/tmp/claude-501/-Users-brianmeier-dev-michiadas/94094cc2-2b41-4355-863e-cfed6002095a/scratchpad/arc-c-completion-report.txt`
(worktree edits uncommitted — the orchestrator commits).

Then: verify + commit, the arc C gate (simplify + review subagents),
then arc D (ticket 14).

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

## Standing decisions worth re-reading

- Ticket answers in `issues/*.md` — each records its builder decisions.
- `amendments/01-archive-restore-rename.md` — the approved ninth-verb
  law.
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
