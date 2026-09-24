# BD-08 linear copy: exact-source arrow ends

The desktop capture was run at `841962ba706582fe5f79039ab8d421f0c8b837d2`,
the new BD-08 code head with the visible-endpoint/waypoint overlap repair.
The replay onto the evidence-updated BD-06 parent changed commit identities,
but its source tree is identical. This addendum changes only evidence. Older
BD-08 folders were replayed from the old PR stack and name older source heads.

```sh
bun tooling/visual/board-proof.mjs --scenario arrow-ends --profile desk
```

`run.log` and `desk.facts.json` record **PASS**, with mouse, finger and pen
pointer events. The three screenshots show the finished re-point for each
pointer type; `desk.webm` records the full sequence. The exact endpoint and
waypoint overlap is covered by `BoardCanvas.test.tsx` in this source head;
the browser scenario exercises visible endpoint re-pointing but does not
place a waypoint directly under the endpoint.
