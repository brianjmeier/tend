# UPK-463 — A Safety reviewer that hits its usage limit moves its check to the next route instead of failing it

ID: UPK-463
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-640 (report 307). At 19:43 UTC on 13 Nov Safety gave sess-adea3fd1-4003's check to Haiku on Claude Code (work) twice. Both reviewers ended without a verdict, so the check was answered unavailable. Claude Code had answered each turn with "You've hit your individual spend limit · … your weekly limit resets Nov 15, 11am (UTC)". It says this as turn text with no status code. `failureOf` only reads a failed status or a non-zero exit, and `providerRefusalOf` needs a status code. So Safety took the turn for a quiet reviewer, asked it again, replaced it on the same route, and gave up. The personal account, DeepSeek and Luna were never tried. Tend already recognises these words in `packages/tend/src/limit-words.ts`, but stations could not reach them, and the host shows no glance signal for a conversation pinned to a route.

## What

- The SDK exports `limitKindOf` from `limit-words.ts`. Safety reads it with `Reflect.get(tendSdk, "limitKindOf")`. On an installed Tend without it, `limitKindOf` is null and a limit-ended turn reads as a quiet reviewer, as before.
- `safety/limit-ended.ts` reads the last turn's text and notes with Tend's recognizer. It parses a UTC reset time ("resets Nov 15, 11am (UTC)", "resets 11:20am (UTC)") and names the cause: "individual spend limit, back Nov 15 11:00 UTC", or "…, tried again at HH:MM UTC" after the one-hour default (`LIMIT_DEFAULT_WAIT_MS`).
- A reviewer the host holds for its limit (`waitingForAgent` on its glance) counts as limit-ended too. `movedFor` does not: that conversation still runs.
- A limit-ended reviewer that owes checks hands them at once to the next route that is up. It uses the same `fallBack` path as an over-budget or upstream refusal, with no follow-up prompt and no same-route retry. Only that route is down, until its reset.
- When every route is down, the check is still answered unavailable, and the answer names each route and its cause. Safety never fails open. With no stand-ins, the reviewer is retired with the cause.
- The page's running note now names the route that is out: "Safety's reviewers run on X; Haiku on Claude Code (work): individual spend limit, back Nov 15 11:00 UTC. …".
- Size: install. The SDK export needs Brian's next install. Until then the station falls back to today's behaviour.
- Tests, in `safety/reviewer.test.ts`:
  - The spend-limit text moves the check to Haiku on Claude Code (personal). The work route stays down until 2026-11-15T11:00Z on the fake clock.
  - Limit text with no reset keeps the route down for an hour, then the route is tried again.
  - A reviewer held for its limit moves on.
  - A real silence is still asked again and then replaced on the same route.
  - When every route is limit-ended, the check is answered unavailable and the answer names each route.
  - A Tend without the recognizer behaves as today.

## Comments

- Landed in the commit that carries `Upkeep: R-640 · UPK-463`.
