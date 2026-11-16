# UPK-483 — A Lead runs every slow command and helper agent in the background, so Brian's next message never waits behind it

ID: UPK-483
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-702 (report 347). Brian's screenshot showed the Lead Worker (sandy-bear) running a foreground grep over tend-history.md while his new message queued behind it. He asked that a lead "default to doing everything on background … so the main session is never waiting". Every Lead's skill is assembled by `leadSkillOf` in `examples/stations/brian/lib/lead.ts`; it said how to wait on Workers and timers but never how to run the Lead's own tool calls, so the agent ran them in the foreground.

## What

- The shared Lead skill gains "Never wait in the foreground", next to "Wait without polling": slow shell commands run in the background (Claude Code `run_in_background`, pi its background job), every subagent starts in the background, longer work goes to a Worker through the delegate press, and the Lead ends its turn or goes on and acts on the completion notification. Only an instant read runs in the foreground.
- What a Lead may do is unchanged; only how it runs it. Garden will make this the Lead role's enforced default.

Tests: `examples/stations/brian/stations/leads.test.ts` ("it never waits in the foreground"), for the Workers, Fixers and Backlog leads.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
