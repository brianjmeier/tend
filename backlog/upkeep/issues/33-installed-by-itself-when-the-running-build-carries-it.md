# UPK-33 — Upkeep marks a landed fix installed by itself once the running build carries its commit

ID: UPK-33
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

After Brian applied alpha.131, nine landed fixes (R-18 R-21 R-23 R-41 R-57 R-58
R-67 R-79 R-82) stayed at "landed · needs your install" until he pressed
Installed on each, although the running build carried every commit (R-83). The
only way into `installed` (`memory.ts`) was that person-only press; nothing
compared the running build with a case's `outcome.commit`. Code can decide it,
so it does, and the press is gone. Brian: "I don't see that Installed button
and it should just be automatic."

## What

- `release.ts` `carryingRelease`: reads `tend.updates.status()`, and acts only on
  "alpha.N is running". In the tend main checkout (`UPKEEP_TEND_CHECKOUT`,
  default `~/dev/tend`) it fetches origin main, finds the commit whose subject is
  `chore(release): …-alpha.N`, and asks `git merge-base --is-ancestor` for each
  case waiting on an install. The release commit is remembered per version, so
  later passes fetch nothing.
- `station.ts` `installCheck` runs in the minute pass when a case waits on an
  install; each carried case goes through `installedNow`, the one transition
  with the reporter notice ("…and Brian has installed it"). The pass draws once.
- A daemon that refuses, a line that names no running build, a missing release
  commit or a git failure logs one line and moves nothing.
- The Installed action and its press are removed. "In the next install" is no
  longer counted as needing Brian; the tier reads "In the next install", the row
  "landed · in the next install", and the landed answer "the next install: you
  can stop".

Tests: `tend.station.test.ts` ("the running build whose release commit carries
a fix moves it to done…", "nothing moves while the daemon will not say what
runs…", "an app fix waits for the next install on its own…"),
`tend.view.test.tsx` ("an app fix in the next install offers no press…").

## Comments

- Landed in the commit that adds this ticket (size: reload).
