# UPK-410 — Every item a Lead puts before Brian on its board stands on its own

ID: UPK-410
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-554: a Lead kept this item on its board for Brian: "Earlier: service-role rules move to #4337, OK? Which ticket tracks the access list (THE-6171 is a duplicate)? Customer admins see which Theo staff added each person, OK?" It does not say what the PR is, why the rules move, what THE-6171 duplicates, or what the visibility question means, so Brian could not decide anything from it. The Lead brief (`examples/stations/brian/lib/lead.ts`, `leadSkillOf`) told the Lead what to read and press, but nothing about how what it puts in front of Brian must read, so it fell back to chat shorthand.

## What

`LEAD_BOARD_ITEMS` in `lib/lead.ts`, placed in the shared brief's "Show the wider picture on your own board" section and so given to every Lead built on `createLead` (Workers, Backlog, PRs): each item is self-contained (what the PR or ticket is in words, the question, the options with what each does, a recommendation), a link to the Worker board page that holds the whole story with one line on what is decided there, or a short-lived deep-dive page taken down once decided. Never a line assuming earlier conversation, bare ticket or PR numbers, or "OK?" without saying what agreeing does. The bad item is quoted as the thing not to write, with a rewritten version beside it. `packages/tend/src/agent-guidance.ts` has no skill covering Lead boards, so only station code changes. Size: reload.

Tests: `stations/workers/lead.test.ts` and `stations/backlog/station-lead.test.ts` check the rendered brief carries the three-way rule and the not-this example.

## Comments

- Landed in the commit that adds this ticket (R-554).
