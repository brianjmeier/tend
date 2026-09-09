# Tend Stage 2 redesign — handoff pointer

The handoff **is the design canvas**: https://claude.ai/code/artifact/dd60949d-42b9-407d-9c32-e2e383a14fa4

Read page **0 · Handoff** first (decisions, principles, interaction specs per surface, states, build plan, open decisions, known gaps, flows to prove, harness recipes), then pages 1–5 for the drawings (shell, design system, phone & tablet, board links A, the gap round: phone pages · terminal · keyboard · frame words · the review of built-but-undrawn screens). Everything on it gets built.

What is **not** built lives on a second canvas, for context only: https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73 (the app today with findings, Stage 1, the files/editor/browser exploration, board-link options B and C).

`design/` holds the generators that produced both canvases (`tokens.ts` = tokens, `lib.ts` = drawing helpers, `gen_*.ts` = artboards, `handoff_notes.ts` = page 0, `gen.ts` writes `canvas.json` for the handoff and `canvas-explore.json` for the audit canvas). From the repository root, regenerate every artboard with `bun run docs/redesign/design/generate.ts` (or add `--out /private/tmp/tend-artboards` for isolated output). Each `*.dc.html` renders standalone: serve with `bun run node_modules/vite/bin/vite.js docs/redesign/design --port 8765`, then screenshot at the frame size in `canvas.json` — that is the pixel reference. Re-seed with the `/design` skill's helper (handoff: `--artboard Main.dc.html S2*.dc.html M[0-9]*.dc.html T[0-9]*.dc.html L1*.dc.html L2*.dc.html Options*.dc.html G[0-9]*.dc.html R*.dc.html --image img-gaps/*.jpg --canvas canvas.json`, title "Tend Stage 2 Handoff"; audit: `A*.dc.html S1*.dc.html X*.dc.html L*.dc.html --image img/*.jpg --canvas canvas-explore.json`, title "Tend Audit and Explorations"). The screenshot images (`img/*.jpg`, and the gap round's `design/img-gaps/*.jpg` — re-shoot per h15) are not checked in.

Build ledger: `ledger.md` beside this file (create on the first mismatch).

`bun test docs/redesign/design/` checks every generated artboard against the reviewed
reference hashes in `artboards.sha256.json`. Refresh those hashes only after an
intentional visual change has been reviewed. The generators are also included in
the root TypeScript check.
