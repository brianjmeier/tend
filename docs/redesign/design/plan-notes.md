# "Before it runs" — the plan as a flow diagram (2026-09-17)

Generator: `docs/redesign/design/gen_plan.ts` → `P1-plan-desktop`, `P1-plan-dark`, `P2-states`, `P3-phone`, `P4-alternatives` (`.dc.html`). Frames: 1440×900 · 1440×900 · 1500×640 · 390×844 · 1240×440. Model: `.scratch/workflows-design-v4.md` §1–2 — Research · Build · Review; edges move · spawn · send.

## Visual decisions

**The same boxes, before they fill.** The plan draws the board's boxes (`linked_card` grammar: 1.5px outline, 8px radius, title 12.5/600, mono meta) inside the `workflow` frame Workers adds at `define`, on the sheet's dot grid. At lock nothing moves: outlines go muted → ink, connectors take colour, session dots appear. P2: four frames, one geometry.

**Ports, not rows.** Consumes enter on the left edge, produces leave on the right — a pill straddling the border, `kind glyph · name` in mono. Flow reads left→right; Build's second left port (`verdict`) shows a node fed by two routes.

**The via is the line.** move = solid arrow with a hollow session-dot on it (the same session travels); spawn = a fork at the source (a filled point, a short branch to a hollow dot: the parent stays, a new session goes on); send = dashed with an envelope (a message; nobody moves). Words on arrows are Brian's (board rule 1); here the style carries the via and the label carries only the handoff: `glyph name` above, `→ inject` below. The send loop runs under the boxes so nothing crosses.

**Injection is visible at the target.** `prompt` = a fenced line under the title (`## From Research: findings`), the heading the session will read. `workspace` = a file tab with the path verbatim; the path appears once, here. `mail` = an envelope beside the port.

**The brief is a flyout.** Each box has one `file` glyph; pressing it opens the brief below the diagram with a caret to the box: standing brief, a rule, "on arrival · what the session sees" as the composed prompt with the fenced section and `<body>` as placeholder, and a foot line for what later arrives by mail.

**One state word.** The frame legend — `○ planned · grooming workflow · 3 nodes · 3 edges` — is the only state in the drawing. Nodes carry `model · effort` and action chips instead (decision J). Running: a green dot with the occupant's name in a box, taken connectors green, the arrow Workers drew amber.

**Phone.** Boxes stack; ports become rows under the title and bottom-right; connectors share one spine, the send loop rides the right margin.

## Glyphs

three lines = text · one page = file · two pages = files · hollow circle on a line = a session that will travel, filled green = one standing there · filled point + branch = fork (spawn) · envelope = mail (on a connector: delivery; at a port: inlet) · file tab = workspace inlet · fenced mono line = prompt inlet · `○` eyebrow = planned/ready, `●` = running/done.

## What the renderer needs

In `packages/kit` today: the box outline/tint (`BoardCanvas` shapes), `dot`, `chip`, mono meta, the `file`/`external`/`x` icons, the frame rect and legend (Workers' `wf-<hash>-frame`, v4 §3), the `pop` flyout surface (as the peek popover), the fenced prompt block (`NodePanel`).

New, view-side in `WorkflowPlan` (`lib/workflow-panel.tsx`, replacing the row list): an SVG connector layer over the node bounds with orthogonal port-to-port routing (three shapes: straight, straight-with-fork, under-loop); the port pill anchored to a box edge; the three kind glyphs, envelope and fork mark; a `via → stroke/dash/marker` table and a `mood → colour` table (planned · ready · running · done) keyed off the unit word and `edge.taken`; the brief flyout showing `arrival.run`'s composition as text. No core change: it reads `WorkflowRecord` (`produces/consumes/thinkingLevel`, `edges[].via/handoff`) as v4 §1 defines.

## Open

- The send edge back into Build assumes decision D ("refuse loops") means traversal cycles, not messages. If a `send` back-edge counts as a loop, the third edge becomes Review → owner and the mail inlet moves to the owner card.
- `generate.test.ts` compares the output list to `artboards.sha256.json`; the five new artboards fail it until the hashes are refreshed after review.
