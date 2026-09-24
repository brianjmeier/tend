# PR #307 visual proof: programs shown by their mark, 2026-09-23

Brian's ruling (2026-09-23): a program or provider is identified by its icon,
the way T3 Code does it, never by its name. The provider control is
`[mark] [model] [effort]` and nothing more; the name is the tooltip, the
accessible name and the menu row.

Taken on the renderer's visual harness (`visual.html?state=configurable-chat`,
the real `SessionSurface` over a fixture chat port, headless Chromium at
device scale 2) with `capture.mjs` in this folder
(`node capture.mjs <vite base url> <out dir>`, `TEND_CHROMIUM` naming the
browser). One conversation per program: every shipped program (`pi`,
`claude-code`, `codex`, `opencode`, `fake-agent`), one custom program that
supplied its own mark (`acme-agent`, a triangle) and one custom program that
supplied none (`house-agent`, which wears the neutral glyph with its
initial, **H**).

Retaken after the second review round (same day, the commit "fix(renderer):
a model prints without its region and endpoint, the phone's line holds a
long name, the control rides an authored footer's redrawn line").
`capture-output.txt` is that run's printed lines.

84 files, named `<frame>-<appearance>-<program>-<state>.png`:

- `<frame>`: `desktop` (1180×760) or `phone` (390×760).
- `<appearance>`: `light` or `dark`.
- `<state>`:
  - `closed`: the state right after a switch, before any menu opens. The
    switch note at the top of the transcript runs from the program before
    to this one (`[previous mark] model effort → [this mark]`), and the
    composer's trigger wears the note's destination with the model and
    effort beside it. So the note and the trigger agree. A worker card
    wears the next program's mark before its model and effort chips.
  - `trigger-zoom`: the composer's line alone, up close: the mark, the
    chevron, the model, the effort.
  - `menu`: the Provider menu open. Every row wears its mark beside its
    name, the current row is checked, and a blocked row keeps its reason.

The fixture cycles pi → claude-code → codex → opencode → fake-agent →
acme-agent → house-agent → pi, so the unmarked glyph appears everywhere a
program is shown:

- on the composer trigger and the switch note's destination in
  `*-house-agent-closed.png` and `*-house-agent-trigger-zoom.png`;
- as the switch note's origin in `*-pi-closed.png`;
- on the worker card in `*-acme-agent-closed.png`;
- as a menu row (`House agent`, and the missing `Custom agent` as **C**) in
  every `*-menu.png`.

In every capture the program's name appears nowhere as visible text. The
trigger's `aria-label` is `Provider: <name>` and its `title` is the name;
the capture script printed both for each frame, with the trigger line's text
(`Kimi K3 xhigh` for pi; `H local-7b medium` for house-agent, where the
initial is the glyph's own text) and the switch note's sentence
(`Switched from House agent to Pi. …` for pi).

## After the review round

- **The switch note's model is shortened.** The note's `from.model` is the
  daemon's setting label (`moonshot/Kimi K3`); the fixture now puts that raw
  label on the note and the renderer prints it through `shortModel`, the
  same as the composer: `[π] Kimi K3 xhigh → [✳]` in every `*-closed.png`
  (the log's `note:` column carries the sentence; the `trigger line:` column
  the composer's).
- **The line's three boxes share one height on the phone.** The log's
  `boxes:` column measures the trigger, the model press and the effort press
  in each frame: `y=731 h=24` for all three on the phone (`y=702 h=24` on the
  desktop). Before, the trigger was 36px inside the 34px print line.
- **The control stands in every state.** `phone-<appearance>-pi-authored-footer.png`
  (2 files): the fixture's "custom parts", whose authored Footer redraws the
  print line on the phone (see the second round below for where the control
  stands in it). The drawer (no print line), a hidden Footer and deferred
  controls put it on a line of its own above the composer
  (`[data-provider-line]`); the renderer tests cover those.
- **The board's presence pill wears the mark.** `board-light-presence.png`,
  `board-dark-presence.png` (`visual.html?state=shell-presence&layout=s2board`,
  1180×760, `bun run shot … --wait=2500`): the agent's hand on the diamond
  reads `● π rewording the question` — the mark in place of the program's
  name, the name in the mark's accessible name and the pill's tooltip.


## After the second review round

- **A model prints without its region and endpoint.** pi's face now carries
  Brian's own label, the way pi spells a litellm route: `Kimi K3 US Modal
  (litellm)`. `shortModel` drops the route path, the `(provider)` suffix,
  and the region word and everything after it (`US Modal`): the composer,
  the phone's print line, the switch note and the worker cards all print
  `Kimi K3`. `desktop-*-pi-closed.png`, `phone-*-pi-trigger-zoom.png` and
  the log's `trigger line: "Kimi K3\nxhigh…"` for every `*-pi` frame; the
  switch note in `*-claude-code-closed.png` runs `[π] Kimi K3 xhigh → [✳]`.
  The fixture's authored footer prints the raw `modelValue` in its own
  words above the line (`Kimi K3 US Modal (litellm) · xhigh · …`), so
  `phone-*-pi-authored-footer.png` shows the label as pi keeps it and as
  the line prints it, together.
- **The phone's line holds a long model name.** OpenCode's face is
  `qwen/Qwen3-Coder-480B-A35B-Instruct-FP8`. On the phone the model press
  keeps its box up to a third of the line and the name ends in an ellipsis
  inside it (`Qwen3-Coder…`); the mark, the effort and the ⋯ keep their
  places and the facts wrap onto the row's second mono line as they always
  have. `phone-*-opencode-trigger-zoom.png`, and the log's `fit:` column
  for every frame: `row 366w scroll 366 FITS` on the phone (`798w … FITS`
  on the desktop, where the whole name fits), with each box's x-extent left
  to right and no `OVERLAP`. Before, the press was drawn over the mark and
  the ⋯ stood at x=409 in a 390px viewport.
- **The control rides an authored footer's redrawn line.** The control is
  always among the footer's facts; a Footer that redraws the default line
  from them draws the whole `[mark] [model] [effort]` line, and the
  standalone line above the composer appears only where the composer drew
  no control (measured after each commit, never guessed from the Footer's
  identity). `phone-*-pi-authored-footer.png`: `π ▾ Kimi K3 xhigh` on one
  line under the composer; the log prints `provider controls: 1 | on its
  own line: 0 | in the authored footer's print line: 1`. Before, the mark
  stood alone above the composer and the model and effort under it.
