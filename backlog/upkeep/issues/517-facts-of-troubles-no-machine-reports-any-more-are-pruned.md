# UPK-517 — Facts of troubles that no machine reports any more are pruned

ID: UPK-517
Status: ready-for-agent
Type: task
Created: 2026-12-03
Project: upkeep
Blocked by: UPK-509

## Why

Upkeep keeps one fact per trouble and never removes one. A machine keeps its newest 200 troubles, so a trouble that falls out leaves its fact behind for good. It harms nothing a person sees, since everything starts from the troubles read; the store only grows.

## What

A fact whose trouble no machine has reported for a stated time is removed by an act of the keeper's machine (never by a read).

## How it is proved

A fact seeded for a trouble no machine holds is gone after the act runs; the no-read-writes contract still passes.

## Comments

- 3 Dec, 05:54 (FD-R518): filed, not built.
- 3 Dec, 18:10 (FD-R544): the same act should remove the facts UPK-511 keeps for telling reporters (`heard:<path>@<commit>`), which nothing removes: one that was told, and one that waits on a commit main no longer holds.
