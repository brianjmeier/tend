# "Before it runs" — the plan as a flow diagram (2026-09-17)

Generator: `docs/redesign/design/gen_plan.ts` → `P1-plan-desktop`, `P1-plan-dark`, `P2-states`, `P3-phone`, `P4-alternatives` (`.dc.html`). Frames: 1440×900 · 1440×900 · 1500×640 · 390×844 · 1240×440. Model: `.scratch/workflows-design-v4.md` §1–2 — Research · Build · Review; edges move · spawn · send.

## Visual decisions

**The same boxes, before they fill.** The plan draws the board's boxes (`linked_card` grammar: 1.5px outline, 8px radius, title 12.5/600, mono meta) inside the `workflow` frame Workers adds at `define`, on the sheet's dot grid. At lock nothing moves: outlines go muted → ink, connectors take colour, session dots appear.

**Ports, not rows.** Consumes enter on the left edge, produces leave on the right — a pill straddling the border, `kind glyph · name` in mono. Flow reads left→right; Build's second left port (`verdict`) shows a node fed by two routes.

**The via is the line.** move = solid connector with a hollow session-dot on it (the same session travels); spawn = a hollow circle at the source with an open branch (the parent stays, a new session goes on); send = a 4/4 dashed hairline with the kit's paper-plane (a message; nobody moves). Words on arrows are Brian's (board rule 1); here the style is the via and the label is the handoff: name above, `→ inject` below. The send loop runs under the boxes so nothing crosses.

**Injection is visible at the target.** `prompt` = a fenced line under the title (`## From Research: findings`), the heading the session will read. `workspace` = `file` + the path verbatim, once. `mail` = the paper-plane beside the port.

**The brief is a flyout.** Each box has one `file` glyph; pressing it opens the brief below the diagram with a caret to the box: standing brief, a rule, "on arrival · what the session sees" as the composed prompt with the fenced section and `<body>` as placeholder, and a foot line for what arrives later by mail.

**One state word.** The frame legend — `○ planned · grooming workflow · 3 nodes · 3 edges`, in the kit's eyebrow style — is the only state in the drawing. Nodes carry `model · effort` and action chips (decision J). Running: a green dot and the occupant's name in a box; taken connectors green; the arrow Workers drew amber.

**Phone.** Boxes stack; ports become rows; connectors share one spine, the send loop rides the right margin.

## Glyphs

Arrow tips are the board's open head (`arrowHeadPoints`: 9 back, ±4 across, no fill); corners soft (radius 6); glyphs lucide at 1.75 stroke. Three short lines (lucide `text`) = text · `file` = file · `files` = files · hollow circle on a connector = the session that will travel; green dot in a box = one standing there · hollow circle at the source with an open branch = spawn · paper-plane (`send`) = a message · `file` + path under the title = workspace inlet · fenced mono line = prompt inlet · `○` in the frame legend = planned/ready, `●` = running/done. Colours: `line_strong` planned, `ink` ready, `green` taken, `amber` drawn by Workers.

## What the renderer needs

In `packages/kit` today: the box outline (`BoardCanvas` shapes) and `arrowHeadPoints`, `dot`, `chip`, the `file`/`send`/`external`/`x` icons, the frame rect and legend (Workers' `wf-<hash>-frame`, v4 §3), the `pop` surface, the fenced prompt block (`NodePanel`).

New, view-side in `WorkflowPlan` (`lib/workflow-panel.tsx`, replacing the row list): an SVG connector layer with soft orthogonal port-to-port routing (straight, straight-with-branch, under-loop); the port pill on a box edge; the `text`/`files` glyphs; a `via → stroke/dash/marker` table and a `mood → colour` table (planned · ready · running · done) keyed off the unit word and `edge.taken`; the brief flyout showing `arrival.run`'s composition as text. No core change: it reads `WorkflowRecord` (`produces/consumes/thinkingLevel`, `edges[].via/handoff`) as v4 §1 defines.

## Open

- The send edge back into Build assumes decision D ("refuse loops") means traversal cycles, not messages. If a `send` back-edge counts as a loop, the third edge becomes Review → owner and the mail inlet moves to the owner card.
- `generate.test.ts` compares the output list to `artboards.sha256.json`; the five new artboards fail it until the hashes are refreshed after review.
