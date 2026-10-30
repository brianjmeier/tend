# UPK-288 — Any agent can close a stale or already-answered question, and questions of archived sessions close themselves

ID: UPK-288
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-410 (report 242). Open questions piled up in Questions after they stopped mattering: Brian answered in chat or a comment, did the thing, or the asking session moved on, rested or was archived. `sessions.withdrawAsk` refused anyone but the asker (`session-asks.ts`, "Only the one who asked withdraws this question."), so a keeper or lead could not clear a worker's stale ask, and nothing closed the asks of an archived session; the Questions page left Brian with "its asker is gone; answer to close it, or dismiss".

## What

- `sessions.withdrawAsk` takes an optional `answeredElsewhere`. An agent calling it on another session's open ask closes it as `{kind: "closed", closedBy: {sessionId, callsign}, why, elsewhere}`, kept in its history. With `answeredElsewhere` the asker receives it as the answer ("Answered elsewhere; <callsign> passed it on."); without, it hears "Closed by <callsign>: <why>". Both go through the same steered delivery as a widget answer.
- The asker's own withdraw is unchanged; with `answeredElsewhere` it keeps that as the answer and mails nothing.
- A station's question still closes only through its station or the person, and a sign-in question when the sign-in finishes or the person dismisses it. Non-agent callers are refused; the person keeps Dismiss.
- Archiving a session closes its open asks with why "its session was archived"; opening the state document closes those already in the archive.
- The catalogue description and the asker guidance say when to close a question and to pass `answeredElsewhere`. The Questions page drops "its asker is gone; answer to close it, or dismiss".
- The PRs station's lead asker reads an archive-closed question as unanswered (a plain kind compare, so it runs on a Tend without the new kind).

Tests: `apps/daemon/src/sessions/session-asks.test.ts` (another agent closes with a why, with `answeredElsewhere`, the asker's own close, refusals, archive, load), `apps/daemon/src/transport/procedures.test.ts`, `packages/renderer/src/shell/QuestionsPage.test.tsx`, `examples/stations/brian/stations/prs/lead-asker.test.ts`.

## Comments

Landed in the commit that carries this ticket (trailer `Upkeep: R-410 · UPK-288`).

Upkeep: R-410 · UPK-288
