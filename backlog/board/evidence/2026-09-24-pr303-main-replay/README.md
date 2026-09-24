# #303 on main: HTML comments, compact visual addendum

Captured from code head `b913406ef` on the local linear replay of #303 over
`3ca9c46348a5372ea28297d4085ab7889339de7f`. This folder is an evidence-only
commit above that code. The full 40-file run is preserved under the isolated
checkout's ignored `.cache/board-prereq-303-proof/`.

| Surface | Light | Dark |
|---|---|---|
| Desk | `desktop-light-reply.png`: the person's reply is threaded beside its pin | `desktop-dark-reply.png`: the same thread in dark tokens |
| iPad-sized Chromium | `ipad-light-pencil-pick.png`: pen picks an element inside the HTML shape | `ipad-dark-board.png`: the HTML board and pins in dark tokens |
| Phone-sized Chromium | `phone-light-composer.png`: a finger's comment opens a bottom sheet | `phone-dark-composer.png`: the same composer in dark tokens |

`capture.log` records a 520 px scroll within the HTML page, a 60×40 drag of its
shape, a two-finger iPad scroll of 192 px with no box movement, and the narrow
list remaining inside the sheet. `replies.log` records the light and dark
reply text. The existing `../2026-09-23-pr289/capture.mjs` and
`reply-capture.mjs` produced the light and desk-dark frames; `capture-dark.mjs`
produced the iPad-dark and phone-dark frames. All use the real visual harness
and installed Chromium; no daemon or model was involved.

This #303 head predates BD-01, so the visual harness still emits its known
double-`createRoot` warning. These frames show the rendered comment surfaces,
while #305's subsequent exact-head smoke proof establishes a single mount and
one key action. Chromium touch and CDP pen do not prove iPad Safari or a real
Apple Pencil.
