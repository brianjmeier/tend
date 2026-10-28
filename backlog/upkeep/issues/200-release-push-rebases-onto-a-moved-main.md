# UPK-200 — install:local lands its release commit even when a builder landed during the install

ID: UPK-200
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-301 (report 170). Every install ended with "Pushing chore(release): <version> to origin/main failed, so push it by hand": Upkeep builders land on tend main during the ~9-minute gate and build, so the single `git push --quiet origin main` in `tooling/release/local-channel.ts` was refused as non-fast-forward. For 0.0.1-alpha.175, R-298 (8167b3d) landed mid-install and left local main ahead 1, behind 1. Nothing fetched, rebased or retried.

## What

`pushMain` (local-channel.ts) pushes main after the tag push, through the same `host.capture`. A push refused as `[rejected] … (non-fast-forward | fetch first)` fetches origin, rebases the release commit onto origin/main and pushes again, up to 5 pushes. A rebase conflict runs `git rebase --abort`, leaves local main exactly as it was, and the line names the conflicting files. Any other push error, or a fifth refusal, keeps today's "push it by hand" line. Never force-pushes or resets. The tag stays on the commit that was built and tested; the rebased commit on main has a new hash.

Tests (local-channel.test.ts): against a real bare origin and a second clone that lands commits before pushes — one landing ends with the release on top of the builder's commit and the tag on the built commit; three landings still land within five pushes; five landings give up with the push's error; a conflicting landing aborts, leaves main at the built commit with a clean tree, and names the files; no recorded git call forces or resets. Through `publishInstall` with the fake host: a refused-then-rebased push says "pushed", a conflict line names the file.

## Comments

- Landed in the commit that carries this ticket (trailer `R-301 · UPK-200`).
