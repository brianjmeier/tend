# UPK-313 — The Workers overview lists only questions still open, and a question answered in chat gets closed by its asker

ID: UPK-313
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-431 (report 176). The Workers lead listed two dead board questions in every 15-minute report: Brian had answered both in the Worker's chat, and one Worker had since rested. The overview read the asks live: the daemon builds each action's `ctx.sessions` from the current state, so a closed ask leaves the overview on the next call (cause (a) ruled out by test). The real cause was (b): nothing told the asking agent that the person's chat message might answer its open question, so the question stayed open until someone closed it by hand.

## What

- When the person's words reach a session holding open questions it raised itself, Tend adds one line to them, naming each by id and first question: "If this answers it, close it with sessions.withdrawAsk({ ask, why, answeredElsewhere })". Questions raised by a station or a sign-in are left out, since the agent cannot close those. Station or Tend words get no line. Tend never decides on its own that a message answered a question (`withOpenAsksLine` in `apps/daemon/src/sessions/session-asks.ts`, applied in `conversationPrompt`).
- Each `boardQuestions` entry in `actions.workers.overview` carries `askerState` (running, resting or archived) and `lastPersonMessageAt`: the session's `lastPromptAt` when it is later than the ask, otherwise null. A tend that sends no `lastPromptAt` gives null.

Tests: `session-prompt.test.ts` (the open-asks line), `station-hosting.test.ts` (an action reads a withdrawn ask as closed on the next call), workers `tend.station.test.ts` (a closed question leaves the overview; asker state and last message).

## Comments
