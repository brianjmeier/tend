# Closing proof — claude/close-gaps-workers, 2026-09-23

| File | Item | What it shows |
|---|---|---|
| `wc05-prs-ready-page-1440.png` (+ `-dark`) | WC-05 | The Pull requests page (`visual.html?state=prs-ready&layout=m3prs`). #5212, a PR of Brian's whose self-review landed and marked it ready, stands on **Landed** as `Ready · Approved · clean and small`, beside the Pushed and Reviewed rows. |
| `wc05-prs-ready-desk-1440.png` | WC-05 | The same PR's desk (`layout=g4desk5212`). The header says Ready, and the kept self-review card carries the verdict and body once; no worker card repeats it. |
| `wc05-terminal.txt` | WC-05 | The view-model tests, plus the row `rowsOf` computes for that world. The harness row is written from it. |
| `wc07-terminal.txt` | WC-07 | The settlement's 16 KB cap test: an entry that fits rides whole, and one too long is dropped while the receipt still settles. |
| `wc08-terminal.txt` | WC-08 | `contextSource` answers `latestChange` beside the digest. |

WC-07 and WC-08 change no UI, so their proof is the terminal capture. The harness state
`prs-ready` is new on this branch. It is the `prs-lanes` draw plus that one row, and the fixture
views were built from `examples/contexts/brian/contexts`.
