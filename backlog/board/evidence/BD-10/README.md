# BD-10 — evidence, 2026-09-24

Hit reach and handles measured in screen pixels. `bun tooling/visual/board-proof.mjs
--scenario hit-areas` on the three profiles (desk 1440×1000 with a mouse; iPad
landscape 1366×1024 and portrait 1024×1366 with a finger and a CDP pen), with
Playwright's Chromium under `/opt/pw-browsers`.

- This folder is the **after** run: this branch's own dev server. `run.log` is
  its whole console output. Every check passes on all three profiles.
- `before/` is the **before** run: the same scenario file played against a dev
  server of the base branch (`claude/board-pencil-probe` at `d36c80e0`) through
  `--base`. Its `facts.json` files hold the facts and the failed checks.

The iPad profiles answer `(pointer: coarse)` true, as an iPad does, so their
first paint already draws touch handles.

## What the runs show

| Step | Before (base) | After (this branch) |
| --- | --- | --- |
| Desk, zoomed out to 44 %, click 9 px off `a2` | nothing | nothing |
| Desk, 44 %, click 5 px off `a2` | nothing (reach was 6 board units, 2.6 px) | `a2` picked |
| Desk, `intake`'s SE handle | 7.7 px square, no zone | 7.7 px square (7 px and its stroke) in a 24 px zone |
| Desk, mouse 6 px outside the SE square, +40,+20 | selection dropped, no resize | `intake` 160×56 → 250.9×101.5 (+40/0.44, +20/0.44) |
| iPad, finger tap 10 px off `a2` | nothing | `a2` picked |
| iPad, `intake`'s SE handle after a finger tap | 8.3 px square, no zone | 13.3 px square (12 px and its stroke) in a 44 px zone |
| iPad, finger lands 10 px outside the SE square, +60,+30 | selection dropped, no resize | `intake` 160×56 → 230.6×91.3 (+60/0.85, +30/0.85) |
| iPad, pen 10 px outside `rank`'s NE square, +40,−20 | selection dropped, no resize | `rank` 160×56 → 207.1×79.5 |

A handle grabbed through its zone keeps the press's offset from the handle,
so the corner follows the pointer's travel and does not jump to the pointer.
Under a finger or a pen, the selection island stands 22 px above the
selection (16 px under a mouse, as before), so it never covers the top
handles' zones.

## Files

- `desk--01-zoomed-out-5px-off-a2.png`, `desk--02-zoomed-out-a2-picked.png`:
  the board at 44 %, then `a2` selected by the click 5 px below its line.
- `desk--03-zoomed-out-intake-handles.png`, `desk--04-zoomed-out-intake-resized.png`:
  `intake`'s mouse handles at 44 %, and the resize from 6 px outside the square.
- `ipad-*--01-finger-10px-off-a2-picked.png`: `a2` picked by the finger tap.
- `ipad-*--02-finger-intake-handles.png`: the 12 px touch handles.
- `ipad-*--03-finger-resizing-mid.png`, `ipad-*--04-finger-intake-resized.png`:
  the finger's resize from 10 px outside the SE square, mid-drag and done.
- `ipad-*--05-pen-rank-resized.png`: the pen's resize of `rank` from 10 px
  outside its NE square.
- `<profile>.webm`: each run's video, with the pointer marker (blue mouse,
  orange finger, purple pen).
- `before/`: the same files from the base branch.
