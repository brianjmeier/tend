# UPK-335 — Decisions: Brian saves a dated fact once, and any Worker can read it and Safety can check against it until it expires

ID: UPK-335
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-460 (report 185). A decision Brian gave a lead reached Workers as relayed words, which `brian-said.ts` correctly could not confirm as his, so Safety refused the Worker and he had to repeat himself in its chat or wait for morning (tawny-stork on #4060, crisp-ocelot on #4280, tidy-lion on #4180, warm-toucan's relay). Nothing held a decision he made once, outside one conversation.

## What

Station code only; Safety owns the concept (`stations/safety/decisions.ts`).

- A record (id, text, expiresAt, scope, proposedBy, savedAt, revokedAt) in the machine's `tend/safety/decisions.json`, written atomically. The page says each machine holds its own.
- `actions.safety.proposeDecision`: Safety's gate admits only a session wearing the Workers or PRs lead ref on that station, with a reason the action requires, so an allow-once or a gate that was not asked cannot stand in for it. A proposal grants nothing and mails Brian where to read it.
- Save, Discard and Revoke on the Safety page: `access: "user"`, not delegable, and refused in code for any agent caller.
- `actions.safety.decisions` lists those in force. Every Worker, the Lead Worker and the PRs lead hold it (the Backlog lead keeps to its own reads); the guidance says to check before asking Brian to repeat himself and never to widen one.
- Each reviewer check lists the decisions in force for the caller's station, marked as saved by his press. An allow passes `decision`; Safety then opens its reason with the id, and turns it into a refusal when that id was not offered on that check or is no longer in force, so mail claiming a decision, or a revoke while a check is held, counts for nothing.
- Text in a call or conversation has its block frames quoted before the reviewer reads it, so it cannot restate a real decision wider. Safety refuses a call naming the store file; a script through an allow-listed interpreter is not caught, and already runs anything as Brian's user.
- A station-run call (`via`) is offered none, because the gate keeps that allow standing past any expiry.

Tests: `stations/safety/decisions.test.ts`, `tend.view.test.tsx`, `brief.test.ts`, `stations/leads.test.ts`, `lib/worker-capabilities.test.ts`, `stations/workers/worker-program.test.ts`, `ui-actions-agent-callable.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
