# BD-42 — visual proof, 2026-09-23

The Pencil probe page (`?probe=pen`) in emulation, with BD-02's pen and
touch drivers:

    bun tooling/visual/board-proof.mjs --scenario pen-probe

That is the branch's own `pen-probe` scenario on the desktop dev server,
run against branch head `306e0093` with Playwright's Chromium 1194 under
`/opt/pw-browsers`. It played on both profiles and passed 45 checks, with
0 failing. `run.log` holds the run's console output, with ANSI colour and
the worktree path (shown as `<repo>`) stripped. Each profile's
`facts.json` holds the probe's lines as the page printed them.

These numbers come from the emulation, not from Safari. Chromium's CDP
drivers dispatch each pen or finger event as the script sends it, so a
rate here is the driver's rate, not the screen's. Brian's device runs
are BD-52.

## Screenshots

| file | what it shows |
| --- | --- |
| `desk--01-without-probe.png` | 1440×1000, mouse. `visual.html?state=whiteboard` with no parameter: nothing covers the sheet. |
| `desk--02-probe.png` | The same board with `&probe=pen` after the script, light theme. The band is filled in: pointers `mouse`, mouse moves `25.4 Hz · coalesced 25.4 Hz · 80 moves`, frames `59.9 Hz`, getCoalescedEvents and getPredictedEvents `present`, dblclick `yes · 1 dblclick`. The six-step script sits under the facts. |
| `desk--03-probe-dark.png` | The same, dark theme. The band's background reads `rgb(52, 52, 57)` here and `rgb(255, 255, 255)` in light. |
| `desk--04-after-the-script.png` | The page as the run ended. |
| `ipad-land--01-without-probe.png` | 1366×1024, touch and a CDP pen, no parameter: nothing covers the sheet. |
| `ipad-land--02-probe.png` | With `&probe=pen`, light theme, filled in from the pen, finger and palm streams: pointers `pen, touch`, pen moves `52.9 Hz · coalesced 52.9 Hz · 79 moves`, getPredictedEvents `present · 64 moves carried some`, pressure `0.20 … 0.90`, tilt `x 30° · y 10°`, hover `yes · 59.9 Hz · 40 moves`, fingertip `2 × 2 px`, palm `80 × 80 px · 7 contacts`, dblclick `yes · 1 dblclick · 7 touch taps`. The double-tapped `intake` box stays in view with its editor open. |
| `ipad-land--03-short-viewport.png` | 1194×760, which is roughly the 11-inch iPad Pro with Safari's landscape chrome. The band still fits whole, above the tool strip and clear of the tapped box. |
| `ipad-land--04-probe-dark.png` | The iPad view in the dark theme. `viewport shrank 264 px` comes from the short-viewport resize just before this shot. |
| `ipad-land--05-after-the-script.png` | After the chrome pinch (step 6). The visual viewport is zoomed to 5.00, and the `viewport shrank` line reads the same before and after the pinch. |

## Videos

| file | what it shows |
| --- | --- |
| `ipad-land.webm` | 14 s, 1080×810. The board opens and `?probe=pen` loads. Then the band fills in step by step: the pen stroke (with pressure and tilt), the resting palm (the orange contact), a fingertip tap, the hovering pen, the double-tap edit, the short-viewport resize, the dark theme and the chrome pinch. |
| `desk.webm` | The same script on the desk profile, with the mouse in place of the pen and the finger. |

## Without `?probe=pen` the board is unchanged

`unchanged/` holds the fixture board opened the same way (Planner, then
Notifications rollout) with no probe parameter, on two dev servers: the
base branch `claude/board-dm-drag-renders-moved` at `c6eb443b`, and this
branch at `306e0093`. The shots were taken at the desk size (mouse) and
the iPad landscape size (touch). The base and head PNGs are identical
byte for byte at both sizes (`unchanged/sha256.txt`), and the head page
has no `[data-probe]` element.

- `unchanged/desk--base.png` and `unchanged/desk--head.png`
- `unchanged/ipad-land--base.png` and `unchanged/ipad-land--head.png`
- `unchanged/shot.mjs` is the script that took them.

The unit tests make the same promise. The "Pencil probe (BD-42)" cases in
`packages/renderer/src/boards/BoardCanvas.test.tsx` check that the probe
is off by default, sends nothing, and leaves the board unchanged. Each
profile's first `pen-probe` check makes it too.

## Seen, not asserted

On the desk, the `intake` box's selection bar (`1 selected`, the colours,
Link…, Duplicate, Delete) sits partly under the band: the band covers the
bar's top edge. The scenario's check covers only the box itself, not the
bar that floats above it. The iPad profile does not show this, because
the double-tap there opens the editor and the bar does not appear.
