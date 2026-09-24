# AG-03: pick the program a session starts on

Every way to start a session offers the same provider picker the conversation's
dropdown is: the station's **+**, ⌘K's row for it, **Delegate…** from a shape on
a board, and the phone's intake screen. The picker is icon-first — the program's
mark and a chevron; the name is the tooltip and the accessible name only — wears
the station's declared agent until a program is picked, shows an unavailable
program blocked with the daemon's reason, and starts the session on the pick.

Everything here was shot on 2026-09-24 on the real app from this branch, in one
isolated world (a second, identical world for the phone frames, after the fix
noted below; and, after the second review made the phone's picker a bottom
sheet, every phone frame and phone video again in two more identical worlds —
5. below). Nothing touched `~/.config/tend`.

## How it was taken

- **The app:** a daemon started from this branch with isolated state, the
  desktop renderer in headless Chromium over it (the runbook's live harness on
  :5207), and the real phone page served by the same daemon's phone gateway
  (:7420), paired with a code. `kit/world.sh` builds the world, `kit/shots.sh`
  runs a step through #307's tour driver (`../2026-09-23-307-rulings/tour/drv7.mjs`)
  in the four frames. The phone reshoot (5. below) ran its worlds beside another
  agent's on this machine: the harness on :5243 and :5244 (`PORT`), the gateway
  on :7431 and :7432 (`gateway.json`'s `port`, seeded before the daemon starts;
  `PHONE_PORT` tells `shots.sh`), and the driver's RPC on the world's own
  harness (`RPC_URL`, which the driver now honors).
- **Frames:** `desktop-light-*` and `desktop-dark-*` are 1440×900;
  `phone-light-*` and `phone-dark-*` are 390×844 at device scale 2, touch on.
  Dark is the system appearance, which Tend follows.
- **Programs:** deterministic stand-ins, no model and no network. `pi`, `claude`,
  `codex` and `opencode` on the daemon's PATH run the acceptance suite's fakes,
  as in #307's tour. Each answers `You said: <the whole message>`.
- **Stations:**
  - **Chats** (`kit/contexts/chats/`): #307's tour context — agent pi, with
    Claude Code, Codex, OpenCode, the test program and three authored programs
    in its catalog (Acme agent: ready; House agent: not signed in; Kimi CLI:
    not installed) — given a view of its own, so its + is an intake (one
    field, the conversation's name) and so Delegate… from a shape reaches it
    (`present` exports a `boardIntake`).
  - **Workers** is the shipped station, customized with `program: "claude-code"`
    as #307's tour had it, so its picker's default is Claude Code.
- **Steps:** `kit/ag03-chats.mjs` (01–07) and `kit/ag03-workers.mjs` (07–08).
  Setup is the only thing done over RPC (the world, and the box drawn onto a
  board for Delegate…). Every surface shown is driven in the UI.
- **`local-ci.txt`** is the gates: check-types, check-deps, the affected
  suites and the whole suite, with every failure shown as a known sandbox
  failure (failing identically on the base branch, or passing alone).
- **`capture-output.txt`** holds each run's printed facts: the picker's
  `aria-label`, `title` and mark, the rows' text, which rows are blocked and
  checked, the started conversation's control line, and the delegated
  conversation's link chip. The fakes' model names are redacted from the
  printed facts as `[model]` (no model names in evidence); the frames show
  the composer line as the fakes report it. The desktop-dark Delegate… part failed twice and
  was rerun (`AG03_FROM=07`): a press meant for the box landed on a sidebar row
  that carried the same words, and the box was already drawn. The driver was
  fixed (the press is scoped to the sheet, the box's words are per frame, an
  earlier box is taken off first); the failed attempts' logs are kept.

## The tour

| # | Surface | Files (each in 4 frames unless noted) |
|---|---|---|
| 01 | **The station's + opens its intake with the picker**, wearing the station's agent (π) by its mark before any read; the trigger's text is empty. (The desktop frames were shot before the review fix below: their printed facts read `Provider: pi` and `pi`, the id; the trigger now reads `Provider: Pi` and `Pi` from the first paint, as the reshot phone frames' facts do.) | `*-01-intake-picker-default.png` |
| 02 | **The picker's rows:** the same rows the Provider menu shows, one per program, the current one checked, the shipped programs *Installed*, Acme agent ready, House agent *not signed in* with its sign-in sentence, Kimi CLI *not installed* with its install sentence. Blocked rows are dimmed and still reachable; pressing Kimi CLI changes nothing (`capture-output.txt`: `02 blocked ["House agent","Kimi CLI"]`, `02 checked ["Pi"]`). On the phone the rows open as a bottom sheet under a *Provider* header, the check at the row's end, as the screen's other choice rows open. | `*-02-picker-rows.png` |
| 03 | **Codex picked:** the trigger wears Codex's mark (`Provider: Codex`). | `*-03-picked-codex.png` |
| 04 | **Start:** the conversation lands on Codex — its composer control reads `[Codex mark] [model] medium`, the fake's model and effort. | `*-04-started-on-codex.png`, `*-04-started-on-codex-zoom.png`; videos `desktop-light-ag03-start-on-codex.webm`, `phone-light-ag03-start-on-codex.webm` |
| 05 | The fake Codex answers `You said: hello from the start picker`. | `*-05-codex-answered.png` |
| 06 | **⌘K's row for the station** (*New conversation*) opens the same intake, with the same picker, wearing π. | `desktop-*-06-palette-row.png`, `desktop-*-06-palette-intake-picker.png` |
| 07 | **Delegate… from a box** on the Codex conversation's board: the box's island offers Delegate…; the Chats page opens beside the sheet with its intake, the box's words as the name and the picker wearing π; the rows are the same; Claude Code picked, **Start** lands the delegated conversation on Claude Code (`[Claude Code mark] [model] high`), linked to the box (the header chip `proof › rank the open PRs by pr…`, the box now its card). | `desktop-*-07-conversation-board-box.png`, `desktop-*-07-box-island-delegate.png`, `desktop-*-07-delegate-intake-picker.png`, `desktop-*-07-delegate-picker-rows.png`, `desktop-*-07-delegated-on-claude-code.png` |
| 07w | **Workers' + (New worker)**: the intake carries the picker wearing Claude Code's mark — the station's `program` setting — and its rows are the machine's catalog (on the phone, a bottom sheet over the form, like the Repository, Branch, Model and Where rows under it). | `*-07-new-worker-picker-claude-code.png`, `*-07-new-worker-picker-rows.png` |
| 08 | **pi picked, Start worker:** the Worker lands on pi — π on the Workers page's row and on its composer (`Fake Pi high`), where Claude Code would have been. | `*-08-new-worker-picked-pi.png`, `*-08-worker-landed-on-pi.png`, `*-08-worker-conversation-on-pi.png`, `*-08-worker-conversation-on-pi-zoom.png`; videos `desktop-light-ag03-worker-on-pi.webm`, `phone-light-ag03-worker-on-pi.webm` |

Delegate… is a desktop surface: a phone has no island. The phone's start is
the intake screen (01–05, 07w–08), where the picker is the form's first row —
the whole row is the press, and its rows open as a bottom sheet.

## What the tour found

1. **Fixed on this branch.** `contexts.programs` answered *The program source
   session identity is invalid* for every program that ships launch files: the
   catalog was judged under a launch-file name no session could wear. The
   judgement for a session not yet started now uses a session-shaped name
   (`sess-unstarted`) that no real session can collide with, and nothing is
   written under it (`conversation-host.test.ts` covers a program with files).
2. **Fixed on this branch.** On the phone the picker's 300px menu hung from the
   trigger, which sits past the row's label, so its right third ran off the
   390px screen and the reasons were cut. The first fix hung the menu from the
   form row; the second review ruled a popover the wrong idiom on the phone's
   intake screen, whose every other choice row opens a bottom sheet, so the
   picker's rows now open as one (5. below). The desktop frames are from the
   first world (the desktop is unchanged by either fix).
3. **By design, not changed:** a Worker's own desk draws its board as a region
   of the desk, and that board offers *Link…*, not *Delegate…* (Delegate… is
   offered only where an intake can answer it, on a conversation's sheet).
   The Delegate… proof is on the Chats conversation's sheet (07).
4. **Fixed after review; the desktop frames not reshot** (they predate these;
   the phone frames were reshot under 5.; the tests named in the ticket's
   2026-09-24 review comment cover each):
   - the trigger's tooltip and accessible name read the catalog id before
     the first read (`07 workers picker default … "title":"claude-code"`,
     `01 picker default … "title":"pi"`); the snapshot now carries the
     agent's name and mark, so they read the full name from the first paint;
   - the field's word was *Program* beside a control named *Provider*; it is
     *Provider* now, and on the phone the whole 44px row is the press (the
     desktop frames show the earlier chip beside the word);
   - a station with no view of its own now starts through the same picker
     (its + opens the default interior's intake holding the picker alone),
     so the Chats station needed no view of its own for that.
5. **Fixed after the second review; the phone frames reshot.** On the phone
   the picker's rows open as a bottom sheet on the body (`SheetFrame`, the
   same frame the intake screen's other choice rows and the phone's menus
   use), never a popover inside the screen's scrolling column. Every
   `phone-*` frame and both phone videos are from this reshoot (01–05 and
   the start video in one fresh world, 07w–08 and the worker video in
   another, so the Workers' goal text stayed clean); the printed facts are
   the last four sections of `capture-output.txt`. Two things the reshoot
   found, both in the proof tooling, neither in Tend:
   - #307's driver read its RPC from `:5207` regardless of `RPC_URL`, so a
     world on another harness port waited on the wrong daemon's Workers
     (`until` timed out with the Worker standing on the page); the driver
     now honors `RPC_URL`.
   - Another agent's daemon on this machine already held the gateway's
     default port, and a second daemon bound it beside the first without a
     word (the phone page then took its HTML from one and its assets, its
     pairing and its session from the other: 404 on a stylesheet, then
     *device-unpaired*). The reshoot's worlds took their own ports. Whether
     the gateway's arm should refuse a port another daemon holds is left as
     a question for the ticket, not changed here.
   Also fixed by that review, without a frame of its own: a sheet's scrim or
   a press on the sheet no longer closes the intake screen under it (the
   same held for a Repository or Branch row's sheet before), and a submit
   written with `await` keeps its pick across its awaits.
