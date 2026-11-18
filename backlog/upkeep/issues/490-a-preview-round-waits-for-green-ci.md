# UPK-490 — A preview round waits for green CI at its head before it comments /preview

ID: UPK-490
Status: done
Type: bug
Created: 2026-11-18
Project: upkeep

## Why

R-715 (report 352). Brian: preview rounds start before CI is green, and that deadlocks. `previews.start` (`examples/stations/brian/lib/pr-station/preview-rounds.ts`) commented /preview at once, and the self-review brief (`SELF_REVIEW_PREVIEW`, `briefs.ts`) has the reviewer start a round during self-review, usually before CI finishes. The preview workflow does not deploy while CI fails, so the round retried once and ended "never armed", while the preview merge rule kept the PR a draft.

## What

- `startPreview` records the round as `waiting for CI` at the head and comments nothing; the Fixers page shows "Preview round: waiting for CI at <head>".
- Each Fixers pass reads the PR's head and required CI (`isCiDoneAndGreen`). A waiting round follows a new head, and once CI is green at the head it comments /preview and becomes `requested`, starting the never-armed timer then.
- While CI is not green a requested round goes back to waiting instead of timing out, so no "never armed" mail; the CI fix lane is untouched.
- A round already stuck `never armed` on a red head goes back to waiting for CI.
- The self-review brief and the startPreview description say the round arms itself once CI is green.

Tests: `preview-rounds.test.ts` "a preview round waits for green CI at its head before it comments /preview" (a)–(d), (f); the existing never-armed test (c) still covers the retry and mail after a /preview with no deploy reply.

## Comments

- Landed in the commit that adds this ticket (trailer `R-715 · UPK-490`).
