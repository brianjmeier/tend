# Local test findings — 2026-07-25 (§1 smoke, operator: Brian)

Source: first §1 pass on the freshly installed build (`780d7ddc`). Status
values: `todo` / `doing` / `done` / `design` (needs a direction call) /
`investigate`.

## Quick fixes

| # | Finding | Root cause | Status |
|---|---------|-----------|--------|
| F1 | Native traffic lights overlap the maximized session window's title | Overlay titlebar: `.app-bar` clears them with `padding-left: 102px` under `data-shell="tauri"`, but `.session-window--maximized .session-window__bar` (fills the viewport) does not | todo |
| F4 | Named workers still show the raw session id | `session-card__identity` renders `session.id` whenever a displayName exists | todo |
| F6 | Move CTA should not exist (drag-and-drop is the only move) | Pointer drag-and-drop between contexts already works; the `session-card__move` menu is redundant chrome | todo |
| F11 | Tab should autocomplete the first option in path suggestion dropdowns | `PathField` Tab handler just closes the popover | todo |

## Settings rework (one coherent pass)

| # | Finding | Direction (Brian's) | Status |
|---|---------|---------------------|--------|
| F8 | Save settings button renders outside the modal | **DONE.** No scroll container anywhere (Brian: "scrolling is not acceptable, make the modal as wide as you need"). Dialog is 940px max and centers; the form is two columns with the left one wrapped in `.settings-column` so the homes list can't stretch it. Measured at the 8-home max: `formScrolls: false`, footer inside the dialog, dialog fits the viewport. No narrow-viewport collapse on purpose — stacking 8 homes under the paths overflows vertically at the 720px minimum window, where two columns still fit | done |
| F9 | Save-button model is wrong | **DONE.** Text fields commit on blur, everything else on change; Cancel restores the values the dialog opened with (and suppresses the blur-autosave its own pointerdown would cause); Done/X/Escape keep changes | done |
| F10 | Remote-home row (unreachable state) "looks really bad" | **DONE.** Row is now status dot + host + mono state word (CONNECTED / UNREACHABLE / CONNECTING) + Set up + remove, on a carded surface | done |

Harness states `homes-max` / `homes-max-dark` were added for the 8-home worst
case — the tallest the dialog can ever be, and the only way to keep proving it
fits without scrolling.

## Feature / design work

| # | Finding | Notes | Status |
|---|---------|-------|--------|
| F3 | Floating windows resizable from edges | **DONE.** 8 grab regions (7px edges / 16px corners) replacing native `resize: both`; N/W drags derive size from the fixed right/bottom anchors so the opposite edge is genuinely pinned; clamps at 420×260 and the move path's viewport gutters; disabled while maximized; the old ResizeObserver→onGeometryChange hop collapsed into the drag handler (one persistence path, not two). Also removed a dead short-viewport `min-height: 230px` rule the JS clamp made unreachable | done |
| F5 | Moving a session into Reviewers / PR Babysitters should ask "which PR?" | Designed as P3 (arrival hook + `setIntake`), ships as slice 2 | designed, queued |
| F7 | "Start worker" CTA looks hardcoded / out of tune | Designed as P1+P2 (actions carry data + presentation components in the board vocabulary), ships as slice 1 | designed, queued |

F5 and F7 turned out to be one finding: contexts need to author more of their
own UI, and the board vocabulary already is that mechanism — so no second
substrate gets built. Design + closed decisions: `docs/context-ui-proposal.md`.
Both slices are deliberately OUT of the current fix batch; slice 1 starts after
the local test pass completes.

## Investigations

### F2 — wheel scrolls input history instead of the transcript · **flipped, needs live check**

Diagnosed in code (Fable). xterm.js 6.0.0 converts wheel ticks into `ESC [ A`/`ESC [ B`
whenever the app hasn't requested mouse reporting **and** the buffer has no
scrollback — always true here, because zellij is an alternate-screen app. Zellij
only requests mouse reporting when `mouse_mode` is on, so `mouse_mode false` was
routing every wheel tick to the TUI as Up/Down, which pi and codex read as prompt
history. Neither TUI ever requests the mouse itself (verified: pi emits no
1000/1002/1006; codex ships `[?1007h` alternate-scroll and expects the host to
translate), so the buffer the user wants is **zellij's pane scrollback**.

Why it was false: `cf1d7f5d` set it in the same commit that deleted the custom
Cmd+C/Cmd+V clipboard shim — mouse off meant xterm's native drag-select and copy
worked with zero custom code. No rationale was recorded anywhere, which is what
made this expensive to re-derive; the code now carries a comment.

**Applied:** `mouse_mode false` → `true` (`src/zellij.ts`, both layout branches +
3 test literals). Trade accepted pending live check: plain drag no longer selects;
Shift+drag does, then Cmd+C. Revert is those same 5 literals.

**Live check (needs a NEW session — layouts apply at session creation):** over a pi
session and a codex session, wheel up/down (expect transcript scrolls, no history
cycling); plain drag (expect zellij highlight, nothing copied); Shift+drag then
Cmd+C then paste elsewhere (expect the text). Repeat once on a remote session.

Rejected: xterm-side custom wheel handler — there is no scroll target to drive
(xterm's own scrollback is empty; zellij's pane scrollback is only reachable via
mouse reports or per-tick daemon round-trips, which would also scroll the wrong
pane over ssh).

Later option: `@xterm/addon-clipboard` (OSC 52) would restore zellij-native
drag-copy; needs a dependency install, deliberately out of scope.

## Second pass (2026-07-25, after the first rebuild)

| # | Finding | Fix | Status |
|---|---------|-----|--------|
| F12 | Traffic lights clear the maximized window's title but aren't aligned with it | `trafficLightPosition` is a fixed window offset tuned for the 56px `.app-bar`; the maximized session bar was 44px, so the lights hung below its title. Bar (and its grid row) is now 56px — maximized, it stands in for the app bar, so it should match it | done |
| F13 | Contexts-directory and remote-home inputs should be aligned | Structural: Appearance moved to its own full-width row, so each column below starts label-then-input. The add-a-home field now leads its column (its visible label dropped — "Remote homes" labels it, and the input already carried an aria-label), and `.settings-homes` gap matches `.path-field`'s 7px. **Measured: both inputs at top 586, delta 0** | done |
| F14 | Autocomplete dropdown misaligned | The popover was left at `position: fixed` with no offsets and a comment claiming JS positioned it from the input's rect — no such code existed, so it rendered at its static position. Restored `position: absolute` anchored to the field; nothing scrolls now, so it can't be clipped. **Measured: same left edge and width as its input, sits below it** | done |
| F15 | `mouse_mode true` had no effect — wheel still doesn't scroll pi, plain drag still selects | **DONE, and the first diagnosis was in the wrong layer.** Mouse reporting is *client-scoped*: `zellij attach … options --mouse-mode false` in `src-tauri/src/attachment.rs` (local line ~103, remote mirror ~197) overrides user config AND the creation layout. Both flipped to `true`, parity kept. Proven empirically against zellij 0.44.3 on an isolated socket: a layout's `mouse_mode` never propagates to attach clients either way, while the attach flag reproduces the symptom exactly. The layout flip was reverted as inert, and `launchLayout`'s comment now points at the real control. (`show_startup_tips` in the layout *does* work — the layout config block isn't wholly inert, just this option.) | done |

Lesson worth keeping: "mouse_mode false" appeared in two layers and only the
un-flagged one was load-bearing. The installed daemon did contain the layout
change, so "did the build carry it?" was never the question — matching strings
in the wrong layer cost a rebuild + install cycle.

## Third pass (2026-07-26, live pi board test §3)

| # | Finding | Fix | Status |
|---|---------|-----|--------|
| F16 | First live agent board authoring failed silently — near-miss property names (`prompt`/`bind`), inputs nested under `ask`, blank "could not be rendered" boxes, no error to the agent | Compiler validates properties with alias suggestions; tool schema documents the vocabulary; errors return as tool output; renderer fallback names the missing property; `board-parity.test.ts` ratchets the profile's compiler copy (`d838f9c3`) | done, verified live |
| F17 | Interactive plan items (Brian: "check the checkbox myself and that should trigger the agent") | Agent-declared via `actionId` on a plan item; optimistic tick; dispatches on the existing interaction rails (`d838f9c3`) | done, verified live |
| F18 | Board ask answer showed "Sent." but never reached the agent — while a later plan tick DID arrive | **Silent input loss for any unwatched session.** Unaddressed `zellij action write-chars` targets the focused pane of an attached client; with the terminal window closed there is no client, Zellij drops the write and exits 0. Also affected the session card's reply feature. Fixed by resolving the program pane from `list-panes` (lowest terminal id) and addressing both writes to it (`0d806f77`). Verified empirically both ways on an isolated socket | done, verified live |

Remaining known-ugly (deliberate): interactions arrive as a raw
`[Tend artifact interaction] {…}` line typed into the transcript. Reliable now,
but a hack — the structured delivery rail belongs to the P1/P2 companion work
(`context-tools-and-companions.md`), not a second one-off.

## Also noted this session (not from Brian's pass)

- Upgrade hazard: shell health-probe joins any protocol-v1 daemon, so an old
  daemon survives app updates and silently lacks new routes. Future: stamp a
  build id in health, restart-on-mismatch. (Worked around during install by
  TERM-ing the old daemon manually.)
