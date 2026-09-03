# Tend Stage 2 redesign — handoff pointer

The handoff **is the design canvas**: https://claude.ai/code/artifact/e1caaf39-8158-4ae3-a651-0896836fc5f5

Read page **0 · Handoff** first (decisions, principles, interaction specs per surface, states, build plan, open decisions, known gaps, flows to prove, harness recipes), then pages 1–4 for the drawings (shell, design system, phone & tablet, board links A). Everything on it gets built.

What is **not** built lives on a second canvas, for context only: https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73 (the app today with findings, Stage 1, the files/editor/browser exploration, board-link options B and C).

`design/` holds the generators that produced both canvases (`lib.py` = tokens, `gen_*.py` = artboards, `handoff_notes.py` = page 0, `gen.py` writes `canvas.json` for the handoff and `canvas-explore.json` for the audit canvas). Regenerate every artboard with `for g in gen_s1 gen_s2 gen_inbox gen_board gen_explore gen_mobile gen_links gen_s2kit gen_options gen_brass gen; do python3 $g.py; done`; each `*.dc.html` renders standalone (`python3 -m http.server 8765`, then screenshot at the frame size in `canvas.json`) — that is the pixel reference. Re-seed with the `/design` skill's helper (handoff: `--artboard Main.dc.html S2*.dc.html M[0-9]*.dc.html T[0-9]*.dc.html L1*.dc.html L2*.dc.html Options*.dc.html --canvas canvas.json`, title "Tend Stage 2 Handoff"; audit: `A*.dc.html S1*.dc.html X*.dc.html L*.dc.html --image img/*.jpg --canvas canvas-explore.json`, title "Tend Audit and Explorations"). The screenshot images (`img/*.jpg`) are not checked in.

Build ledger: `ledger.md` beside this file (create on the first mismatch).
