# UPK-454 — A stuck babysit hand-off never rewrites a PR description, and gives up instead of looping

ID: UPK-454
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-627 (report 298). Since 8 Nov, #4386's description was overwritten 13 times with the literal `$(cat /tmp/pr-A-body.md)`, each time after a good save. A Worker had passed a shell substitution as the babysit hand-off's body through a tool call, where no shell expands it (req_4a1900dd). The request never settled: on every pass `store.adopt` re-armed the handback, then `io.sessions.rename` threw. The devbox journal shows 390 lines of `[fixers] babysit #4386: sessions.rename.refs carries at most 8 entries`. The session already wore 8 refs, and `commits-only` would have made a ninth. The error is logged only when it changes, so after a log rotation nothing more showed up. Each re-armed handback read the description at that moment as its `base`, so the first pass after any good save wrote the literal over it.

## What

- A handback id whose writes finished (set, or refused as stale) is kept as spent in `prs.json.handbacks.json` (`spent`, the last 500). `adopt` never re-arms a spent id, across passes and reboots.
- `adopt` in `lib/babysit.ts` counts failures per request. After `ADOPT_TRIES` (5) it refuses the request with the reason, so the Worker hears it and nothing loops. The count lives for the station's load.
- A description that is only an unexpanded shell command (trimmed text is `$(…)` or a single backtick command) is refused at babysit intake, by `actions.fixers.edit` and by `saveBody`. The refusal says "pass the file's contents, not a shell command; tool arguments are not run through a shell." Text that merely contains `$(` still saves.
- Fixers refuses a pending babysit request already holding such a body on its next pass, so req_4a1900dd ends on its own.
- Left open: a session wearing 8 refs still cannot take `commits-only`, so its babysit is now refused rather than looping. Which ref gives way is a product call.

## Comments

- Landed in the commit carrying `R-627 · UPK-454`. Size: reload.
