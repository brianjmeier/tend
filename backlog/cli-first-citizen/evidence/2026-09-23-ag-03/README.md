# AG-03: pick the program a session starts on

Every way to start a session offers the same provider picker the conversation's
dropdown is: the station's **+**, ⌘K's row for it, **Delegate…** from a shape on
a board, and the phone's intake screen. The picker is icon-first — the program's
mark and a chevron; the full name is only the tooltip, the accessible name
(`Provider: <name>`) and the menu row — wears the station's declared agent until
a program is picked, shows an unavailable program blocked with the daemon's
reason, and starts the session on the pick.

Every frame and every video here was shot on 2026-09-24 on the real app at
`54f51b6c` (the branch's last code commit), in one isolated world, desktop and
phone, light and dark. Nothing touched `~/.config/tend`. The folder was
`2026-09-24-ag-03` before this reshoot; the frames it held (some from before the
two reviews) are all replaced.

These are historical captures from before the current-main replay and its
queued-start repair. They show the picker and successful starts; the queue's
visible waiting and unmount behavior is covered by the interaction tests in
`queue-review-addendum.md`. The current-main replay has its own local CI in
the replacement PR.

## How it was taken

- **The app:** a daemon started from this branch with isolated state, the
  desktop renderer in headless Chromium over it (the runbook's live harness,
  here on :5271), and the real phone page (`bun run build:mobile` at this head)
  served by the same daemon's phone gateway on :7441, paired with a code.
- **The kit** (`kit/`): `world.sh` builds the world (`AG03_RUN`, `REPO`, `PORT`,
  and `PHONE_PORT`, which it seeds into `gateway.json` before the daemon starts,
  since another daemon on this machine holds the default 7420); `shots.sh` runs
  one step file through #307's tour driver
  (`../2026-09-23-307-rulings/tour/drv7.mjs`) in the four frames. The step files
  are `ag03-chats.mjs` (01–07), `ag03-claude.mjs` (09–11) and `ag03-workers.mjs`
  (07w–08). Setup is the only thing done over RPC (the world, and the box drawn
  onto a board for Delegate…). Every surface shown is driven in the UI.
- **Frames:** `desktop-light-*` and `desktop-dark-*` are 1440×900;
  `phone-light-*` and `phone-dark-*` are 390×844 at device scale 2, touch on.
  Dark is the system appearance, which Tend follows.
- **Programs:** deterministic stand-ins, no model and no network. `pi`, `claude`,
  `codex` and `opencode` on the daemon's PATH run the acceptance suite's fakes,
  as in #307's tour. Each answers `You said: <the whole message>`. The frames
  show the composer line as the fakes report it; the printed facts in
  `capture-output.txt` redact the fakes' model names as `[model]`.
- **Stations:**
  - **Chats** (`kit/contexts/chats/`): #307's tour context — agent pi, with
    Claude Code, Codex, OpenCode, the test program and three authored programs
    in its catalog (Acme agent: ready; House agent: not signed in; Kimi CLI:
    not installed) — given a view of its own, so its + is an intake (one
    field, the conversation's name) and Delegate… from a shape reaches it.
  - **Workers** is the shipped station, customized with `program: "claude-code"`
    as #307's tour had it, so its picker's default is Claude Code.
- **`local-ci.txt`** records the gates at the historical capture head: `--list`, the five shards,
  `test:gate`, the fault harness, streaming performance, check-types and
  check-deps, each run alone, with every failure shown failing the same way on
  the base branch or passing alone.
- **`capture-output.txt`** holds each run's printed facts: the picker's
  `aria-label`, `title` and mark, the rows' text, which rows are blocked and
  checked, each started conversation's control line, and the delegated
  conversation's link chip.

## The tour

| # | Surface | Files (each in 4 frames unless noted) |
|---|---|---|
| 01 | **The station's + opens its intake with the picker** wearing the station's agent (π) from the first paint: `Provider: Pi`, title `Pi`, and no text on the desktop trigger. On the phone the picker is the form's first row, *Provider*, the whole row the press. | `*-01-intake-picker-default.png` |
| 02 | **The picker's rows:** the Provider menu's own rows, one per program, Pi checked, the shipped programs *Installed*, Acme agent ready, House agent *not signed in* with its sign-in sentence, Kimi CLI *not installed* with its install sentence. Blocked rows are dimmed and still reachable; pressing Kimi CLI changes nothing (`02 blocked ["House agent","Kimi CLI"]`, `02 after pressing Kimi … Pi`). Desktop: a popover under the row. Phone: a bottom sheet under a *Provider* header. | `*-02-picker-rows.png` |
| 03 | **Codex picked:** the trigger wears Codex's mark (`Provider: Codex`). | `*-03-picked-codex.png` |
| 04 | **Start:** the conversation lands on Codex — its composer control reads `[Codex mark] [model] medium`. | `*-04-started-on-codex.png`, `*-04-started-on-codex-zoom.png` |
| 05 | The fake Codex answers `You said: hello from the start picker`. | `*-05-codex-answered.png`; videos `desktop-light-ag03-start-on-codex.webm` (01–07), `phone-light-ag03-start-on-codex.webm` (01–05) |
| 06 | **⌘K's row for the station** (*New conversation*) opens the same intake, with the same picker, wearing π. Desktop only. | `desktop-*-06-palette-row.png`, `desktop-*-06-palette-intake-picker.png` |
| 07 | **Delegate… from a box** on the Codex conversation's board: the box's island offers Delegate…; the Chats intake opens beside it with the box's words as the name and the picker wearing π; the same rows; Claude Code picked, **Start** lands the delegated conversation on Claude Code (`[Claude Code mark] [model] high`), linked to the box (the header chip `proof › rank the open PRs by pr…`, the box now its card). Desktop only: a phone has no board island. | `desktop-*-07-conversation-board-box.png`, `desktop-*-07-box-island-delegate.png`, `desktop-*-07-delegate-intake-picker.png`, `desktop-*-07-delegate-picker-rows.png`, `desktop-*-07-delegated-on-claude-code.png` |
| 09 | **Start on Claude Code from the station's +:** the rows again, Claude Code picked, the trigger wears its mark (`Provider: Claude Code`). | `*-09-picker-rows-claude-code.png`, `*-09-picked-claude-code.png` |
| 10 | **Start:** the conversation lands on Claude Code — `[Claude Code mark] [model] high`. | `*-10-started-on-claude-code.png`, `*-10-started-on-claude-code-zoom.png` |
| 11 | The fake Claude Code answers `You said: hello from the start picker`. | `*-11-claude-code-answered.png`; videos `desktop-light-ag03-start-on-claude-code.webm`, `phone-light-ag03-start-on-claude-code.webm` |
| 07w | **Workers' + (New worker):** the intake's picker wears Claude Code's mark — the station's `program` setting — and its rows are the machine's catalog (on the phone, a bottom sheet over the form, like the Repository, Branch, Model and Where rows under it). | `*-07-new-worker-picker-claude-code.png`, `*-07-new-worker-picker-rows.png` |
| 08 | **Pi picked, Start worker:** the Worker lands on pi — π on its composer (`Fake Pi high`) where Claude Code would have been. | `*-08-new-worker-picked-pi.png`, `*-08-worker-landed-on-pi.png`, `*-08-worker-conversation-on-pi.png`, `*-08-worker-conversation-on-pi-zoom.png`; videos `desktop-light-ag03-worker-on-pi.webm`, `phone-light-ag03-worker-on-pi.webm` |

The runs went in that order, in one world: 01–07 in the four frames, then
09–11, then 07w–08. So later frames' sidebars list the earlier frames'
conversations and Workers.

**One failed attempt, kept.** The first desktop-light run of 09–11 started its
conversation on Claude Code (the station's list shows it, `claude-code`), but
the driver looked for it in the sidebar before the sidebar had folded it under
*+ 1 more*, and timed out. The step now waits for the row on the station's page
before opening it; the rerun is named `… on Claude Code (take 2)`. Its log is
the first `desktop-light` Claude section of `capture-output.txt`.

## What the tour found, across the branch's proof runs

1. **Fixed on this branch.** `contexts.programs` answered *The program source
   session identity is invalid* for every program that ships launch files: the
   catalog was judged under a launch-file name no session could wear. The
   judgement for a session not yet started now uses a session-shaped name
   (`sess-unstarted`) that no real session can collide with, and nothing is
   written under it (`conversation-host.test.ts` covers a program with files).
2. **Fixed on this branch.** On the phone the picker's menu hung from the
   trigger and ran off the 390px screen. After the second review the picker's
   rows open as a bottom sheet on the body (`SheetFrame`, as the intake
   screen's other choice rows do), and a sheet's scrim or a press on the sheet
   no longer closes the intake screen under it.
3. **Fixed after the first review:** the trigger's tooltip and accessible name
   read the catalog id (`pi`, `claude-code`) before the first read; the
   snapshot now carries the agent's name and mark, so they read the full name
   from the first paint (every `01` and `07w` fact above). The field's word was
   *Program* beside a control named *Provider*; it is *Provider*.
4. **By design, not changed:** a Worker's own desk draws its board as a region
   of the desk, and that board offers *Link…*, not *Delegate…* (Delegate… is
   offered only where an intake can answer it, on a conversation's sheet). The
   Delegate… proof is on the Chats conversation's sheet (07).
5. **In the proof tooling, not in Tend:** #307's driver read its RPC from
   `:5207` whatever `RPC_URL` said (fixed there), and `ag03-chats.mjs` read the
   board stream from `:5207` too (fixed here, it follows `RPC_URL`). A second
   daemon on this machine binds the phone gateway's port beside a first without
   a word; the kit now seeds its own port. Whether the gateway's arm should
   refuse a port another daemon holds is left as an open question on the
   ticket.
