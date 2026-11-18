# UPK-491 — actions.fixers.attach uploads images and MP4 demos through gh attach and returns the link

ID: UPK-491
Status: done
Type: bug
Created: 2026-11-18
Project: upkeep

## Why

R-717 (report 362). Brian's standing rule gives every UI PR a narrated demo mp4, uploaded by the agent and linked under `## Demo`. In Tend that goes through `actions.fixers.attach`, but attach refused every upload and told the caller to commit the images to the PR branch, which would break the Fixers source lease. silver-mole could not upload #4106's MFA demo. The gh-attach extension (v0.6.0, installed on both machines) already uploads to GitHub's authenticated `refs/uploads/issues/<N>` storage and answers a link.

## What

- `attach` runs `gh attach --repo <owner/name> --json [--title <caption>] <pr> <files…>` through the station's command runner, with files resolved inside the caller's checkout. It accepts png, jpg, gif, webp, svg, mp4, mov and webm; paths outside the checkout and other kinds are refused before anything runs.
- It answers each file's `url` and `markdown` (images inline, videos as links), and never posts a comment or writes a branch. With `to: "body"` the caller places it with openBody/saveBody; with `to: "comment"` it posts it with `actions.fixers.comment`.
- A failed or missing `gh attach` is refused with its own words; there is no fallback to committing.
- attach now counts as an outward write for Safety, like comment.

## Comments

Landed with the fix in the commit whose trailer names R-717 · UPK-491. Tests: `examples/stations/brian/lib/pr-station/writes.test.ts`.
