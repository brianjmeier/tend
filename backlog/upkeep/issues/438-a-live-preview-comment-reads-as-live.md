# UPK-438 — A "Preview live" comment reads as live, and a round moves only on its own head's deploy

ID: UPK-438
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-612 (report 290). On #4452 the preview went live at b63605f (comment 6827771227, deploy run 43245661621 succeeded), but Fixers mailed "preview failed (round at b63605f)", so the PR could not meet its preview rule. The failed sign in `examples/stations/brian/lib/pr-station/preview-events.ts` (`theo-preview-environment[\s\S]*Preview[^\n]*fail`) was tried before the live sign and matched every live comment's footer ("…stay canonical for auth — use them if the pretty ones ever fail to load."). A live comment carrying the "⚠️ STALE" banner also read as live, and no event was tied to the round's head, so a deploy of the previous head could close the new head's round.

## What

- `preview-events.ts` reads the bot's marker and heading, never body text: live is the "Preview live" heading under `<!-- theo-preview-environment -->` without the STALE banner; deploying is the `:status` marker; torn down is the `:teardown` marker; failed is only a heading containing "fail". `eventOf` also reads the commit from the "Commit" row or line as a short sha.
- `preview-rounds.ts` `advanced()` ignores an event whose commit is known and differs from the round's head, and re-reads the last event each pass, so an edited comment (or a round wrongly marked failed) settles to what the comment says now.
- `startPreview` at the same head after a failed deploy with no result is allowed (it already was; now tested).

Tests: `preview-events.test.ts` on the real #4452 comment bodies (`testing/preview-comments-4452.ts`, login redacted), `preview-rounds.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
