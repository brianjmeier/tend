# Tend Stage 2 redesign — handoff pointer

The handoff **is the design canvas**: https://claude.ai/code/artifact/dd60949d-42b9-407d-9c32-e2e383a14fa4

Read page **0 · Handoff** first (decisions, principles, interaction specs per surface, states, build plan, open decisions, known gaps, flows to prove, harness recipes), then pages 1–5 for the drawings (shell, design system, phone & tablet, board links A, the gap round: phone pages · terminal · keyboard · frame words · the review of built-but-undrawn screens). Everything on it gets built.

What is **not** built lives on a second canvas, for context only: https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73 (the app today with findings, Stage 1, the files/editor/browser exploration, board-link options B and C).

`design/` holds the generators that produced both canvases (`lib.py` = tokens, `gen_*.py` = artboards, `handoff_notes.py` = page 0, `gen.py` writes `canvas.json` for the handoff and `canvas-explore.json` for the audit canvas). Regenerate every artboard with `for g in gen_s1 gen_s2 gen_inbox gen_board gen_explore gen_mobile gen_links gen_s2kit gen_options gen_brass gen_gaps gen; do python3 $g.py; done`; each `*.dc.html` renders standalone (`python3 -m http.server 8765`, then screenshot at the frame size in `canvas.json`) — that is the pixel reference. Re-seed with the `/design` skill's helper (handoff: `--artboard Main.dc.html S2*.dc.html M[0-9]*.dc.html T[0-9]*.dc.html L1*.dc.html L2*.dc.html Options*.dc.html G[0-9]*.dc.html R*.dc.html --image img-gaps/*.jpg --canvas canvas.json`, title "Tend Stage 2 Handoff"; audit: `A*.dc.html S1*.dc.html X*.dc.html L*.dc.html --image img/*.jpg --canvas canvas-explore.json`, title "Tend Audit and Explorations"). The screenshot images (`img/*.jpg`, and the gap round's `design/img-gaps/*.jpg` — re-shoot per h15) are not checked in.

Build ledger: `ledger.md` beside this file (create on the first mismatch).
