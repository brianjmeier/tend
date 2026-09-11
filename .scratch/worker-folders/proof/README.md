# Worker folders — seen working

The screenshots beside this file are the real app, not drawings: Vite over
`apps/desktop/vite.config.ts`, the Stage 2 fixture world
(`visual.html?state=desk-workers&layout=s2contexts`), and **Brian's own
Workers view built the way the daemon builds it**
(`bun run tooling/visual/fixture-views.ts examples/contexts` →
`fixture-views/brian-workers.js`). Chromium drives the pointer.

- `page-folders.png` — the page grouped By folder: the folders as plates
  (an empty one included), Unfiled last, and the same folders in the
  sidebar with the rows filed under them.
- `page-carrying.png` — mid-carry: the pill under the hand, the ink label
  saying what the release does, the 2px line where it lands, the folder
  wearing the accent edge, and the live line counting the place.
- `page-refusal.png` — the daemon's own words on the page when the action
  refuses (here the harness, which answers no `fileWorker`).

Reproduce:

```sh
bun run tooling/visual/fixture-views.ts examples/contexts
TEND_LIVE_SOCKET=/tmp/tend-folders-unused.sock bun run dev --host 127.0.0.1 --port 5192 --strictPort
node .scratch/worker-folders/proof/shot-folders.mjs
node .scratch/worker-folders/proof/shot-carry.mjs
```

Re-shot on the rebase onto `main` after the attention pass (#153), so the
carry stands inside that pass's own row grammar — two lines, the lead verb,
the folded children — with nothing of the folders' own moved.

The two scripts launch the container's own Chromium
(`/opt/pw-browsers/chromium-1194`), because the checked-in Playwright pins a
build this machine does not carry.
