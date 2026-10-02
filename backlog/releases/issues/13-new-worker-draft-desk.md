# REL-13 — The New worker draft reads as a designed start, not a form with captions

ID: REL-13
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02, on the New worker draft in alpha.62: the block

> A fresh clone of main gives this Worker its own checkout, separate from your existing working trees.
> Discard draft

"looks awful". The draft shows a Workspace/Repository card, then a full sentence explaining what the workspace choice means, then a bare `× Discard draft` line floating under it (evidence: the alpha.62 harness screenshot of `worker:7e0b715b… · New worker`, Workers on dev-brian).

The caption is the self-explaining-surfaces smell: if the choice needs a sentence to be understood, the choice is badly named.

## What

- The workspace choice says what it is in its own label (no explanatory caption under it).
- Discarding the draft is a proper control in the draft's own place, not a loose text line.
- The draft looks like the start of a Worker: the composer and the choices it needs, nothing else.

## Ref

- `examples/stations/brian/stations/workers/intake.tsx` (the caption and Discard draft)
- PR #445 (New worker drafts) and `docs/design-system.md`: no text-only buttons, named text voices.

## Comments

- 2026-10-02: Done in 59018adaa (feat(workers): New worker opens its draft and composer at the press). The draft is its bar — Fresh clone of main · repository, or No checkout, and Discard draft as a glyph control in the same row — and the composer; the caption is gone.
