# 03 · Drift from the plan, found 2026-11-02

Status: ready-for-agent

## Why
Brian found the UI was built against the TS screens instead of the Tend Gardens design, and asked
what else drifted. Three checks ran at 848be9dd2: real-window screenshots against
`design/gardens.html`, every Port or Rebuild row, and the bb and SDK review items. The plan check
read code only. The screen check ran no agent turn, so the ask card, chat turns and phone layouts
were judged from code. Rulings that answer these are in `gardens-build-plan.md`.

## What to do, in order
Tick each off here with its commit.

### 1. Foundation
- [ ] Gardens are real: create, confirm, delete; per-garden settings and lifecycle; no `gardens.list`-only surface; New garden.
- [ ] Upkeep is an ordinary garden with reach over every machine; no `KEEPER` in core.
- [ ] State survives restart and handover: scarf stores, asks, monitors, mail outbox, pairing, memory floor.
- [ ] Code Tendies start at boot and from the app (`tendies.start`, `tendies.press`, `Actions` provider); a code Tendy can draw (`tend-daemon/src/lib.rs:1409`).
- [ ] The Home Tendy starts (`home_tendy` is only set in `tend-view/src/fixture.rs:102`).
- [ ] Core leaks gone; the leak list also names keeper, station, pantry, coderabbit. CodeRabbit nudge not hard-coded.
- [ ] Direct `Cx::verdict` limited to a scarf that picks the verdict tool (`tend-runtime/src/host.rs:332`).

### 2. Stylesheet
- [ ] Compile and load `tend-app/tailwind.css`, set `data-appearance`, load fonts, commit the design page's sprites.

### 3. Screens, smallest first, a real-window screenshot for each
- [ ] Top bar: ⌘K box, dotted counts, clock; quiet tabs; New agent out.
- [ ] Faces and colours: D2 slots, real scarf per session (`tend-daemon/src/reads.rs:72-75`, `tend-app/src/desktop/live.rs:471`).
- [ ] Code Tendies region: faces, one line each.
- [ ] Code Tendy board: state, facts, Buttons, Log, Scarf.
- [ ] Home foot: health line, replacing the Home health region.
- [ ] Stand-up.
- [ ] Gardens region: card shape, Home not listed, end met, New garden.
- [ ] Asks region: two groups, past-time wording, Open, code-Tendy asks.
- [ ] Tendy region: Home Tendy chat.
- [ ] Agent board: layout, four states, verbs in a menu, Desk hidden with no worktree.
- [ ] Settings: the seven designed regions, This Mac, refused calls moved to the Safety gate's board, logs to Upkeep's.
- [ ] Garden board: goal, plan grid (columns, Auto per step), notes, scarves.
- [ ] Phone pass: asks first, plan rows.

Root cause in `tend-view/src/fill.rs`: `Source::Standup`, `PlanGrid`, `Notes`, `Log` and `Buttons`
return none, and `tend-app/src/desktop/live.rs` never fills `home_tendy`. Keep the board engine,
`face`, `ask`, `grid`, `conversation`, `desk`, `terminal`, `palette`, `press`, `time_left` and the
`live.rs` ports; rewrite the regions, the templates and Settings' presentation.

### 4. Agent tools and daily habits
- [ ] Agent tools: monitors, `files.give`, reveal, `workflows.run`, peers, transcript reads, `board.read`.
- [ ] PR work: Auto merge press, file gates, named gates, setter ownership.
- [ ] Composer: attachments, slash commands, stash, history, @mentions, model at start.
- [ ] Take over, CodeMirror, ask notices, retry policy connected, one ladder per scarf set.

### 5. Devices and releases
- [ ] Phone root, pairing door, phone edit menu, signing.
- [ ] Updates running, Rust release pipeline.
- [ ] Devbox tested live; away banner; slow, busy, updating; reload, restart, sync with TS meanings.

### Smaller
- [ ] Merged work ends at once, not at the 3-day sweep; storage line has sizes per machine.
- [ ] Board images, who-is-looking, saved filters, report filing, reports reads.
- [ ] Codex and OpenCode recordings; question and auth failure recorded per program.
- [ ] Separate dev instances via `for_checkout`; `narrowed_to` used by adapters.

## Waiting on Brian
- Grants: mint, revoke and calls (lean: leave out).
