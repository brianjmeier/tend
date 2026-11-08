# Brian's first try of the Rust app (2026-11-05)

Brian ran the Rust app from `~/tend-rust` and listed what was wrong. Each row gives what he saw, what we found, and the fix. "Lean" marks a call I made that he has not ruled on.

## A. Window and shell (app only)

1. [x] **Full screen.** The tab bar keeps the gap for the traffic lights, which are hidden in full screen. Drop the gap in full screen.
   Done (9n): the shell reads the window's full-screen style on each resize and the window drops the lights' room (`data-full-screen`).
2. [x] **Top bar.** Dragging the top bar should move the window, and a double-click should zoom it (the macOS title-bar setting). The buttons and tabs inside it stay clickable.
   Done (9n): a press on the bar between its presses moves the window; a double-click does what `AppleActionOnDoubleClick` says (zoom by default, minimize, or nothing).
3. [x] **Tabs.** Dragging a tab out of the window opens it in a new window. Remove the "Drop here for a new window" strip. When there is only one tab, it cannot be dragged.
   Done (9n): a tab let go outside its window, where no window took it, opens in a window of its own; the strip is gone; a window's only tab doesn't drag. Not tried with a real pointer: the driven window takes none.
4. **Esc and clicking outside** close every modal, popover and the ⌘K menu.
   Moved (2026-11-05) to `05-dioxus-done-right.md` slice 2: each overlay moves onto its primitive.

## B. Home

5. [x] **Tendy chat list.** The bulleted options in the Home Tendy chat render badly: the list is indented and loosely spaced. Fix the markdown list style for every chat, not just this one.
   Done (9n): prose lists keep their markers (the reset had taken them) and an item's own paragraphs add no space, in every chat.
6. [x] **Tendy chat size.** The Home Tendy chat can be resized; the size is kept per window.
   Done (9n): the chat's top left corner drags (and takes the arrows); the window's layout keeps the size.
7. [x] **Home's Tendy is bigger.** The corner Tendy is a larger figure.
   Done (9n): 64×64 on Home, twice the sprite's own size; drawn first in `design/system/08-tendy.html`.

## C. Garden

8. **Agents under scarves.** The bare Tendy icons under a scarf mean "an agent wearing this scarf", but nothing says so. Lean: each agent is a row under its scarf with its name, its state, and its last line, and the row opens it. Follow `design/gardens.html`.
   - [x] Done: each agent is a row under its scarf, face, callsign, state word and the last line its conversation says (read again when its state changes); the row opens it.
   - [x] The last line comes from the daemon now: each session's row on the board carries `lastLine` (the last non-empty line of its agent's last answer, else of the person's last words, markdown stripped), and the garden's agent row reads it as a prop instead of reading the whole transcript. Drawn first in `13-gardens#scarves`. The phone keeps the row under its scarf's face.
9. **No "New agent" popover.** "New agent" opens the composer straight away, as a draft in the garden. The scarf and the model are picked on the composer, like the TS new-agent drafts.
   - [x] Done: New agent opens a draft composer across Errands' Goal; scarf, machine (when linked) and model are selects in its foot, with Discard draft and Start. Its words are kept as typed, so a draft left (Esc, or leaving the board) rests and opens again with them; Start is held while one is starting. Drawn first in `13-gardens#goal`.

## D. Agent view

10. **Same as TS.** Stay close to the TS agent view:
    - The chat is the main thing on the page, and the composer stays at the bottom.
    - The STATE card goes. Name, scarf and state fold into one header line.
    - [x] Done (9n): one header line; the chat runs to the pane's foot with its composer there, and each side scrolls on its own. Drawn first in `design/gardens.html` (Template 3).
11. [ ] **Garden beside the chat.** The agent's garden (its board) shows next to the chat, in a split Brian can resize, so he and the agent can both draw on it. This is the flow he asked to keep.
    Half done (9n): the garden stands beside the chat, full height, behind the seam that resizes it. Left: the person drawing on it. Rust has no drawing surface for the person yet (agents draw regions through `board.draw`); it needs a design and a wire verb.
12. [ ] **The `pi` chip opens the file picker.** The program chip sits inside the attach button's click area. Separate them; a press on the chip opens the program and model picker.
    Half done (9n): separated. The attach label's zero-size file input still took presses over the chip in WebKit (`elementFromPoint` on the chip found the input); it is now held inside the label. Left: the picker behind the chip, a `dropdown_menu` primitive fed the session's ladders as props.
13. [x] **"Refused: the switch to claude-code did not settle."** The daemon's switch launcher is still the `NoSwitch` stub (`crates/tend-daemon/src/sessions.rs`, "waits on D11"). Two fixes:
    - Wire the real launcher from D11's launch inputs.
    - Find out why this session asked to switch at all. Brian only typed "Hi".
    Why it switched: nothing pressed it. Home's agents' ladder is `[claude-code own]` by default, and New agent's Model list offers only Pi's catalog, so a picked model started the session on pi, off that ladder. When the "Hi" turn ended, D6's idle rule ("an idle off its ladder moves onto it") walked it up to the ladder's first rung, claude-code, and the stub refused the switch. TS walks only a run with a `home`, one Tend moved or a pin set; the port had dropped that. Read from the code, not Brian's install (out of bounds): if his `models.agents` names pi, or pi refused the turn, the second path is D6 leaving a refused route for the ladder's other rung, which is meant and now switches for real.
    Done: D6's `Standing` carries `started_here`, which D11 fills as `route == home`. A conversation standing where the person or its ladder started it moves at an idle or a wake only off a spent account; a pin still moves it at its next idle. `Switcher` replaces `NoSwitch`: it relaunches the session's program on the route asked, in its own folder, with its launch folder, skills and helper credential, and the board names the new program once D5 says it switched. Left (shortcut in the code): a switch waits in no memory line and joins no memory share. The person's own switch from the composer chip still needs row 12's picker; today a person switches through a pin.
    - [x] New agent's Model list offers every program's models now: each program lists its own on request with no conversation (Claude Code `initialize`, Codex `model/list`, OpenCode `--pure models`, Pi `get_available_models`), each list standing an hour and its last one kept while a read fails; the select groups them under their program. A pick that a rung of the serving ladder runs starts on that rung whole (its credential and effort), so the idle rule has nothing to move.

## E. Settings (app, with small daemon reads)

14. **Structure.** Settings has no structure. Port the TS layout: a section list on the left and one page per section (General, This Mac, Models, Scarves, Safety, Pantry, Updates).
15. **"Models on offer and each scarf's fence"** and **"each scarf's own settings"** are unusable. Each becomes a plain table:
    - one row per model, or one row per scarf;
    - the choices are toggles or selects;
    - no free text where a list can be offered.
    - [x] Done (14 and 15): the Settings template places its regions on seven pages, listed on the left as tabs (the `tabs` primitive); a region's page is its section's, and a new `owned { page, owners }` section puts a tool's or scarf's own settings on the page the template names (Pantry: `databases`; Safety: `safety`, `gate`; Models: `models`; General: the rest; Scarves: a row per scarf). The fence is a table, a row per scarf with a select per program (any sign-in, account homes, key tags, its own sign-in, not allowed); the models on offer a table, a row per model with a switch per agent scarf for its provider (the `switch` primitive). Both write `fence.<scarf>` through the one settings write. Drawn first in `gardens.html#settings`. Left: the ladders (`models.agents`, `models.ladders`) and a few lists (`github.*`, `machines.linked`, `plan.columns`) are still JSON fields, as no list of choices exists for them yet; a Settings template someone wrote over the shipped one keeps its old regions, so it shows no Appearance, Updates or each scarf's own settings until it is rewritten or removed (none is written by Tend itself).

## F. Daemon

16. [x] **Pantry says Docker is not installed. It is,** at `~/.kiri/bin/docker`, which is on Brian's login-shell PATH. The daemon only had the PATH it was started with. Fix: at boot, the daemon reads the login shell's PATH once, as the TS daemon does, and every tool lookup uses it.
    Done: at boot the daemon asks `$SHELL -ilc` for its PATH once (10 s budget) and adds its folders after the inherited PATH, so what started the daemon still decides a program found on both (`crates/tend-daemon/src/launch_path.rs`). Every module is composed on that world: its env names the PATH, a program named without a folder (`docker`) is found on it, and a command that sets no PATH starts with it. A shell that cannot tell it leaves the inherited PATH, with one warning. Not retried later, as TS does.

## Order

- **A–E** are app work. Two agents, one after another, or one each once slots free up:
  - shell, Home and agent view (1–7 and 10–12);
  - garden and Settings (8, 9, 14 and 15).
- **13 and 16** wait for the daemon slot, after step-9k.
