# UPK-465 — A Safety decision replaces the ones it names, and checks carry the Linear project of the call's ticket

ID: UPK-465
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-665 (report 333). Brian, 13 Nov: decisions are "too particular and we have too many of them … If I've said I want to work on Project X it should be ok for any agent to open a PR about project X." 42 decisions were in force on the Mac (about 35,000 characters, all sent to the reviewer on every check). About 14 were one-branch slips, and three replaced decisions still stood beside their replacements, because `decisions.ts` `save()` marked only the proposal saved. The reviewer could not tell which Linear project a ticket is in, so a project-wide decision could not be checked, and nothing told leads how to propose broadly.

## What

- `proposeDecision` takes `replaces: string[]`. Each id must be a decision in force or a waiting proposal, or the proposal is refused naming the id. Brian's Save, in the same write, revokes each replaced decision in force and drops each replaced proposal; the saved decision keeps `replaces`. Stores written without the field still read.
- The Safety page's proposal row lists what Save ends, by id and first line.
- `stations/safety/linear-line.ts` finds the ticket a call names (branch, PR title or input, among the prefixes Backlog's index knows) and resolves its project from Backlog's published ticket index (`backlog/items.json`, read through the files seam). Every reviewed check carries exactly one line of Safety's own, outside the conversation frame and under a header that says only it counts: `Linear: this call names THE-7564, which is in project "RLS fail-closed"`, `… which is not in Backlog's index`, `this call names no ticket`, or that the index is missing or unreadable. `FORGED_FRAME` defuses a forged `Linear:` line and a forged header. The line says the call *names* the ticket, because the key comes from the agent's own text (a follow-up hardening after the commit security review).
- The reviewer brief adds the project rule ("A decision may name Linear projects Brian is building …") and "When two decisions in force overlap, the narrower limit wins."
- The `proposeDecision` input descriptions, the leads' decisions line and the README say to name Linear projects and kinds of work, never branches, commits or sessions; to keep product calls out; and to name in `replaces` every decision a proposal widens or restates. The `safety-decisions` skill (ai-sharing) teaches the shapes.

Tests: `stations/safety/decisions.test.ts` ("a proposal that replaces others"), `stations/safety/tend.station.test.ts` ("decisions that replace others, and the Linear project of a call's ticket"), `stations/safety/brief.test.ts`, `stations/safety/tend.view.test.tsx`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
