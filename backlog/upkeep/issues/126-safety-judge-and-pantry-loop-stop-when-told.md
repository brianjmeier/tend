# UPK-126 — Safety's judge and Pantry's loop stop when told

ID: UPK-126
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-189 (report 87). On the devbox, `permissions.judge` calls ignored their stop 9 times between 22 and 26 Oct, and Pantry's loop pass did 4 times on 26 Oct. The daemon let each go after 1 s with `ForeignWorkUnjoinedError` and left the work running unobserved. A judge left running could still answer after its caller moved on; a Pantry pass left running could race the next one over `pool.json`. Neither `stations/safety` (`station.ts` check → `reviewer.ts` review) nor `stations/pantry` (`station.ts` loop → `pool.ts` pass) passed the stop signal into what they waited on. R-184 (UPK-111) fixed the same in Upkeep.

## What

- Safety: a check races its call's `ctx.signal` through `passSteps` (R-184's `lib/pass-step.ts`). A stopped judge settles as `{ allow: false, reason: "Safety was stopped before it judged this call." }` at once; the reviewer's held check is dropped and its timer cleared, so a late verdict finds nothing waiting. A check asked after its stop starts no reviewer. Safety runs no commands.
- Pantry: the loop pass and every action bind their `ctx.signal` with `activationScopeOf` and race through `passSteps`, as Upkeep does. Every docker and Supabase CLI command carries that signal, so a stop kills it. The pool pass checks the signal between steps, and `pool.json` refuses a write once the call that asked for it is stopped, so a stopped pass leaves the file as the last finished step wrote it and draws nothing.

Tests: `stations/safety/tend.station.test.ts` — a judge whose reviewer never answers, or is still starting, returns as stopped within 100 ms; one asked after its stop starts no reviewer. `stations/pantry/station.test.ts` — a pass stopped while a docker command waits ends within 100 ms, kills the command, leaves `pool.json` unchanged and draws nothing; a pass begun after its stop runs no command and writes nothing.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
