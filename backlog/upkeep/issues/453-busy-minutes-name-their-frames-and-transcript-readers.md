# UPK-453 — A busy minute names its hottest frames, and transcript page reads are counted per read by who asked

ID: UPK-453
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-626 (report 326). On the devbox (alpha.252 and alpha.253) every minute logged the main thread busy 51-92%, with named calls only 6-17% of it and no frames to name the rest. The sampler ran only for the first minute after start and the minute after a block over a second, so a minute busy without one long freeze was never sampled. The busy line's "a transcript page ×15k" counted slices of page reads (one per row), not reads, and said nothing about who read.

## What

This is the attribution step; the real fix gets specced once the new lines name the cost.

- A minute that closes over half busy keeps the sampler on for the next minute (`closedMinute(true)` in `cpu-sample.ts`), on the existing 10 ms interval; the first minute that closes under half stops it, unless the start-up or after-block window still holds it. Every busy line ends with that minute's hottest frames, or `; no frame was sampled`.
- The transcript pager reports one `read()` per page read; the session host counts it with `pageRead(session, by)` where `by` is `app`, `MCP`, `station` or `relay` (the paired phone). The busy line says `transcript page reads ×N (sess-x ×M by relay, …)` for the three most read.
- Page slices are held with `slice()`, which adds held time and loads but no call count, so they appear only as `held in slices: a transcript page 400 ms (…)`.
- Block lines and start-up sampling are unchanged.

## Comments

- Landed in the commit carrying `R-626 · UPK-453`. Size: install.
