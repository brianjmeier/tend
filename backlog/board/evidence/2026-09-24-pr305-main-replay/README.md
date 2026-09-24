# #305 on current main: one mount and one board proof script

Captured from code head `40fc6351b`, the local linear copy of #305 over
#303's evidence head `2019c8bc` and main
`3ca9c46348a5372ea28297d4085ab7889339de7f`. This folder is an
evidence-only commit above that code. The full screenshots and facts remain in
the isolated checkout's ignored `.cache/board-proof/smoke/`.

`smoke.log` is the unedited output of
`bun tooling/visual/board-proof.mjs --scenario smoke`, run with an already
installed Chromium. All three profiles passed:

| Profile | Frame and video | Observed fact |
|---|---|---|
| Desk, 1440×1000 mouse | `desk--03-nudged.png`, `desk.webm` | One harness mount, no duplicate-root warning; drag → ArrowRight moved the box exactly one board unit; one undo removed only the nudge. |
| iPad landscape, 1366×1024 touch and pen | `ipad-land--03-finger-dragged.png`, `ipad-land.webm` | The drag arrived as touch alone and moved the box; the pen stroke arrived as pen alone with pressure 0.2–0.9 and tilt 30/10. |
| iPad portrait, 1024×1366 touch and pen | `ipad-port--04-pen-stroke.png`, `ipad-port.webm` | The same touch and pen checks passed; one pressure-width path was added. |

Each `.facts.json` is the script's machine-readable result. The videos show
the pointer marker and each interaction; the selected frames make the changed
geometry visible. These are Chromium viewport and CDP input proofs, not a real
iPad Safari or Apple Pencil run. The script did not install a browser or touch
the user's Tend configuration.
