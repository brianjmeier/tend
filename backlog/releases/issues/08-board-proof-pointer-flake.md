# REL-08 — The board-proof pointer test does not flake under load

ID: REL-08
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

`tooling/visual/board-proof.test.ts` › "a dot follows each pointer, hides for a screenshot and comes back, and a lifted finger's disc goes" failed once during a parallel full-suite run and passed 25/25 alone four times (Q18 in [REL-05](05-merge-night-qa-20261002.md)).

## What

Find the timing it depends on and make it wait on the condition through an injected clock or an explicit signal, never on wall time.

## Comments

2026-10-02: Done. The cause was garbage collection, not time: happy-dom 20.10.6's `MutationObserverListener` holds its report callback only through a `WeakRef`, so a GC between the marker's first mark and the unhide (likelier under a parallel suite) silently dropped the observer and the dots stayed at opacity 0. A forced `Bun.gc(true)` between hide and unhide failed 3/3. The marker no longer watches the flag: a stylesheet rule on `html[data-board-proof-marker="hidden"]` hides the marks the moment the flag is set, so the test asserts synchronously with no wait. With the forced GC in place it passed 5/5; the file passed 40/40 consecutive runs.
