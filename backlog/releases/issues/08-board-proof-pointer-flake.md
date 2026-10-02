# REL-08 — The board-proof pointer test does not flake under load

ID: REL-08
Status: ready-for-agent
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

`tooling/visual/board-proof.test.ts` › "a dot follows each pointer, hides for a screenshot and comes back, and a lifted finger's disc goes" failed once during a parallel full-suite run and passed 25/25 alone four times (Q18 in [REL-05](05-merge-night-qa-20261002.md)).

## What

Find the timing it depends on and make it wait on the condition through an injected clock or an explicit signal, never on wall time.

## Comments
