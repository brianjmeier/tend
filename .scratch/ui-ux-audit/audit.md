# Tend UI/UX audit — 2026-08-21

Evidence base: 50 harness screenshots (`screenshots/`, all 25 fixture states at
1440×900, key states at 2560×1440, template-visual), 11 interaction smoke tests
(`smoke-log.md`), and a live pass against a scratch daemon (build 0.1.30,
example contexts, real PR data) via `live.html` on a `TEND_LIVE_SOCKET` proxy.
The installed daily driver and `~/.config/tend` were never touched.

Findings are ranked. P0 = functional bug, P1 = breaks a design-system law or
actively misleads, P2 = friction, P3 = polish.

## P0 — functional

### 1. `live-client.ts` sends the wrong key for every session verb
`ui/src/live-client.ts:206-234` posts `{ sessionId: id, … }` for kill, revive,
move, archive, restore, rename, send, messages — the daemon procedures expect
`{ id, … }` (as `ui/src/tauri-client.ts:1030-1057` correctly sends). Verified
live: `sessions.kill` with `sessionId` → 400 `does not know the key
"sessionId"`; with `id` → success. **Every session mutation from the browser
live harness fails.** One-character-per-verb fix; also worth a contract test
that pins the wire keys for both clients against one schema.

### 2. Context reorder drag silently snaps back (harness)
Smoke test: drag ghost lifts fine, drop produces no reorder and no refusal
message. Either the fake client should refuse speakably (like card drops do:
"no daemon behind this board" appears for card moves) or the reorder should be
optimistic in the harness. Silent no-op is the worst of both.

## P1 — design-law breaks

### 3. Frame detail dumps raw JSON into the region
Live: Planner/Workers show `linear exited with status 1. {"errors":[{"message":
"Authentication required,…` as mono body text, clipped mid-word at column width
("AUTHENTICATION_ERRI"). The wire vocabulary (`src/wire-vocabulary.ts`) already
classifies kinds; the detail string needs a human rendering pass — strip JSON
envelopes, surface `userPresentableMessage` when present. A monitoring surface
whose error states are illegible fails its core job. ( fixtures: `frames`,
`frames-dark`; live: `live-board-1440x900.png`.)

### 4. Horizontal overflow has no affordance
`frames`, `dense`, `machines`, `template-visual` at 1440×900 clip the rightmost
region mid-content ("Uploading the Tend daemon to de…") with no scrollbar,
fade, or edge hint. Design-system law says overflow scrolls sideways — but
nothing tells the user there IS a sideways. Add an edge fade / scroll shadow
and/or a weak scrollbar.

### 5. ~70% vertical dead space on the board
Every board state top-aligns a single region row (≈75–330px tall at 900px
viewport; ~15% used at 2560×1440). The columns-caps-at-viewport law is fine,
but the board never grows content downward — regions size to content and stop.
This is the single biggest "something is missing" visual signal: the app looks
like a strip, not a workspace. (Also the strongest product argument for the
mux/grid workstream: the grid gives the vertical space a job.)

### 6. `connecting` / `error` / `build-skew` messages render unanchored
Small mono text at ~(100,143) on a blank window; `empty` centers properly, so
these look broken rather than loading. Center them like `empty`, with the
wordmark.

## P2 — friction

### 7. Header truncation under pressure
`machines` + live: titles crush to "PR Babysitter…", counts to "1 SESS…",
machine chips to "LOC…" while neighbor regions hold blank space. The width law
earns width for live sessions but starves headers first — consider a minimum
header-content width before body content gets any.

### 8. `archived` / `pending` indistinguishable from `populated`
No badge/count on the Archive button; pending chips don't appear on regions
("Reload all" greys out but nothing else changes). State that exists but is
invisible might as well not exist — add a count badge on Archive and persistent
pending chips on region headers.

### 9. Attachment failure copy assumes the native shell
Browser live harness: "Tend could not attach this session. Close the window
and try again." Correct in Tauri, odd in a browser tab (and attachment can
never succeed over the HTTP socket — the harness could say so up front).

### 10. ⌘+/⌘− zoom is a no-op outside Tauri
By design (`use-board-zoom.ts` installs no port outside the shell). Worth a
harness shim so visual QA covers zoom states.

## P3 — polish

- Smoke otherwise clean: focus fold + Esc, card drag with drop highlighting,
  width grip + double-click reset, search, archive drawer, settings dialog,
  appearance toggle, fold toggles — all pass, zero console errors everywhere.
- Dark/light theming is consistent across all fixture twins; contrast holds.

## Ranked proposal list (candidates for image-gen tweak exploration, A6)

1. **P1-5 vertical space** — explore "regions stretch to viewport height with
   interior scroll" and "board as 2-row masonry" via image edits on
   `dense-1440x900.png` before touching CSS. (Superseded in part by mux grid.)
2. **P1-3 frame rendering** — edit `frames-dark-1440x900.png`: humanized error
   line + truncated detail behind an expander.
3. **P1-4 overflow affordance** — edit `dense-1440x900.png`: right-edge fade +
   subtle scrollbar.
4. **P2-8 archive/pending visibility** — edit `populated-1440x900.png`: badge
   counts + pending chips.
5. **P1-6 centered full-window states** — trivial CSS; no mock needed.
6. **P0-1/P0-2** — code fixes, no mock needed.

## A6 — image-gen tweak loop results (Codex CLI + GPT Image)

Three controlled edits produced (`edits/`), all judged against the originals:

- `dense-taller-columns.png` — full-height columns + right-edge scroll fade.
  Faithful: same canvas, text pixel-preserved, masked edit. **Adopt as
  direction** (modulo the mux grid possibly superseding it).
- `frames-humanized-errors.png` — raw JSON errors → one-line human summary +
  `▸ details` affordance, same mono/red voice. **Strong adopt** — the mock
  proves a humanization pass on `frame.detail` is the whole change.
- `populated-badges-chips.png` — cobalt count badge on Archive + amber
  `pending` chips in region headers. **Adopt.**

Prompt recipe that worked: hard-constraint preamble ("same canvas, layout,
palette, fonts, all text pixel-identical") + a narrow numbered change list.
Codex then does mask-based edits and self-verifies with a pixel diff. A
freeform prompt (edit-test.png) drifted badly — garbled text, resized canvas.
Never prompt loosely.
