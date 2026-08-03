# Rebuild progress — plain terms

Updated 2026-08-03, end of the first build session. The law is
`docs/rebuild-plan.md` (NINE verbs since amendment 01). The ticket
ledger is `issues/` here; every resolved ticket carries an `## Answer`
with its decisions. Gate reports: `gate-arc-a.md`, `gate-arc-b.md`.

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

## Arc C — IN FLIGHT (ticket 12 claimed)

Done and committed (daemon half):
- `sessions.draw` writes the caller's card slot (context slot for
  contexts and the user; agent slot comes with arc D).
- The §8 view pipeline: `tend.view.tsx` bundles browser-target
  (externals synthesized to read the renderer's globals — salvaged
  archive `context-view.ts`), served at
  `GET /v1/views/<contextId>/<fingerprint>`, snapshot carries
  `view {href, fingerprint}`; a view-only edit rebundles WITHOUT
  reactivating (proven); a broken view narrates `reload-failing` while
  the context keeps running; 512 KiB cap.

IN FLIGHT RIGHT NOW: a headless Fable agent ("face-restore") is
restoring 0.1.7's chrome in ui/ — card slots rendering (DefaultCardDraw
{title?, chips?, tone?}, agent slot in the hand via
`session-card__agent-status`), the icon rows (revive/pencil/box/X),
the rename inline form, the Session-history drawer, drag-to-move, the
port's archive/restore/rename/archived additions, fixtures and tests.
Its report will be at
`/private/tmp/claude-501/-Users-brianmeier-dev-michiadas/1c8d511b-8d56-4648-9518-a7ce011de545/scratchpad/face-restore-report.txt`
(worktree edits uncommitted). **Next session: check that report and the
worktree diff first.**

Still to do in arc C:
- Fold in / verify the face-restore work; commit it.
- The renderer's view loader (a new `ui/src/RegionView.tsx`): fetch the
  bundle over the bridge (`native_daemon_request` GET — needs its
  `uds.rs` allowlist arm for `GET /v1/views/...` + a cargo test), blob
  import against `tend-view-runtime`'s published globals, RegionProps
  `{draw, sessions (with card slots), frame, dispatch}` where dispatch
  calls `commands.<ctx>.<cmd>` (add a `dispatchCommand` to the client
  port — tauri-client is SHARED with face-restore's edits, integrate
  after it lands), error boundary → DefaultContextView + labeled
  failure. Wire into App's ContextRegion (view present → loader,
  absent/broken → default interior).
- Ticket 13: the types installer (`install-context-types` writing
  tsconfig + vendored d.ts for tend / tend/ui / tend/terminals into the
  config dir — carried as a test, §12) and the copy-component
  affordance (§9 droppable source).
- Then the arc C gate (simplify + review), then arc D.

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
  Judge by 0 fail. At last close: 345 bun / 0 fail · tsc clean ·
  builds · 61 cargo / 0 fail.
