# UPK-399 — Brian answers a question with a board comment on it, and a station's question closes by itself when its case moves on

ID: UPK-399
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-545 (report 290). Questions to Brian were drawn on the tend-asks page as forms (radio buttons, a text box, an Answer button), and the only way to answer was the form's submit (`askSubmissionOf` in `packages/renderer/src/boards/asks-answer.ts`). Brian prefers answering with board comments, as he did for six backlog items on 11 Nov, but a comment on tend-asks went to the board's session as an ordinary comment batch (`apps/daemon/src/sessions/board-comments.ts`), never to the ask. Upkeep's questions for R-532, R-533 and R-534 also stayed open after those cases landed: the station cleared `case.boardAsk` when a spec was written, a case closed or joined, but never withdrew the ask.

## What

- `apps/daemon/src/sessions/asks-widget.ts` draws each open question as a readable block (`id` = the ask id): its context, each question, and the options as a list with the recommended one marked. The block's context and each question carry element ids from `askBlockElementOf` / `askQuestionElementOf` (`packages/protocol/src/session-ask.ts`). Sign-in and other secret asks keep their form, and carry no such id.
- `apps/daemon/src/sessions/ask-comments.ts`: `board.comments.send` hands every comment whose picked element sits in an open question's block (`askCommentAimOf`) to the ask instead of mailing it. Once each question of the ask has a sent comment, the ask is answered through `SessionAsks.answer` with the comments' words, so it is delivered the way an answer always is, recheck list included. A comment that names an option's label (any case) counts as that option. Each comment gets Tend's reply "Sent as the answer to <asker>" and is resolved. A comment on one question of several is kept with the reply "Kept as the answer to question N; it goes to <asker> once every question has one". A comment elsewhere on the page, and every comment on a secret ask, stays an ordinary comment.
- `askOpeningOf` finds its "Open the full text" button inside a block as well as a form.
- Upkeep (`examples/stations/brian/stations/upkeep/station.ts`): each pass's "hearing Brian" step withdraws, through `sessions.withdrawAsk`, every open question the station raised on the keeper about a case that is no longer asking (spec written, landed, closed, joined), with the reason from `settledAskWords`. On a Tend without `withdrawAsk` nothing is withdrawn.

Tests: `apps/daemon/src/sessions/asks-widget-board.test.ts` (a comment inside a question answers it and is resolved with the reply; an option's label is delivered as that option; a comment outside every question stays ordinary; a multi-question ask goes once every question has a comment; a sign-in ask keeps its form and a comment is never taken as its code), `apps/daemon/src/sessions/asks-widget.test.ts` (an open question renders with no form, its options listed and the recommended one marked), `packages/renderer/src/boards/asks-answer.test.ts`, and `examples/stations/brian/stations/upkeep/tend.station.test.ts` (withdrawn when the spec is written and the fix lands, on notTend, on merge; left open on a Tend without `withdrawAsk`).

## Comments

- Landed in the commit whose trailer is `R-545 · UPK-399`.
