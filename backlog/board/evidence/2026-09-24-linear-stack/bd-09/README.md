# BD-09 linear copy: exact-source snap alignment

The capture was run at `e14546bfbb911f971616c69d8db8a007ba0f00dd`,
the BD-09 code head atop the repaired BD-08 `841962ba`. Replaying these two
commits onto the evidence-updated BD-08 parent changed only commit identities;
this addendum changes evidence alone. The older `backlog/board/evidence/BD-09/`
folder was replayed from the previous parent stack and is not exact-head proof
for these new branches.

```sh
bun tooling/visual/board-proof.mjs --scenario snap-align
```

`run.log` and the three facts files record **PASS** on desktop, iPad landscape,
and iPad portrait. Each mid-drag screenshot shows the active guide; the videos
show the move off line, the six-screen-pixel snap and the guide leaving after
release. The captured facts show exact live and committed top alignment on all
three profiles. Modifier transitions without pointer motion are covered by
the behavior tests in this source head; this browser scenario does not press
the modifier during a drag.
