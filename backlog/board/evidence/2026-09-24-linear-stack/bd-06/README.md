# BD-06 linear copy: exact-source drag cost

This addendum was captured from the local BD-06 code head
`bfc4e034422392e88bf95dfd07a637ca8a301483`, itself based on reviewed
BD-10 `1882d29748636978a74b5a42f6ec69f2de7e4a33`. The only later commit
on this copy adds this evidence. The earlier BD-06 evidence in this tree was
replayed from the old PR stack and does not attest to this new parent.

Command, using existing locked dependencies and local Chromium:

```sh
bun tooling/visual/board-proof.mjs --scenario drag-cost --profile desk --prod
```

`run.log` and `desk.facts.json` record **PASS**. During the 40 move events,
the 96-shape p95 was **8.6 ms** with zero long tasks; the 384-shape p95 was
**7.9 ms** with zero long tasks. The two screenshots and `desk.webm` show the
source-matched drag. The 384-shape **release** took **77.3 ms** and had one
75 ms long task. The scenario's move-frame budget passed; this release cost
is a separate observation and is not hidden by that result.
