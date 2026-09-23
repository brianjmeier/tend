# BD-01 — The visual harness mounts the app once

Taken with `bun tooling/visual/board-proof.mjs --scenario smoke --profile desk`
(BD-02's script) on this branch, and once more against main's harness. The
ticket is `backlog/board/issues/01-…` on the backlog branch; linking this
folder from it and ticking its criteria is a follow-up there, since the
issues do not live on this branch.

- `desk.webm` — the desk run: intake dragged 80 px right (a blue dot follows
  the mouse), ArrowRight once, one ⌘Z. The box ends at the dragged x + 1
  (127.5 → 128.5 board units) and the undo takes back only the nudge
  (128.5 → 127.5); the drag stands.
- `desk--01-board-open.png` … `desk--04-undone.png` — the steps.
- `desk.facts.json` — the run's facts: `visual.tsx mounts: 1`, no
  "already been passed to createRoot" warning, and the geometry at each step.
  `video` and `shots` are the files beside it.
- `smoke-desk-on-main.log` — the same scenario played against main's harness
  (`--base`, a `vite` of `/home/user/wt-ci-main` at origin/main `c81663e3`):
  the mount counter reads 0, the createRoot warning is in the console,
  ArrowRight after the drag leaves intake at the dragged x (127.5), and so
  the undo check fails as well — it only holds when a nudge stood first.
  Exit code 1.
