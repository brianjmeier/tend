# UPK-291 — Answer answers in one press; it no longer drafts a board comment that needs Send

ID: UPK-291
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-409 (report 241). On a session with a board, pressing Answer on a question drafted the answer as a board comment ("Drafted, send from <board>"), and Brian then had to press Send to answer. Brian asked for fewer answering mechanisms, not for answers to become comments with an extra step: "the answer button is buggy. It 'creates the comment' and then I have to click send to actually answer."

`use-open-asks.ts` sent a row with a board to `boardComments.draft({answer})` and delivered it only through `boardComments.send`; `QuestionsPage.tsx` showed "Drafted, send from …", Send and "Change answer"; the board canvas drafted every non-secret answer through the comment outbox.

## What

- Answer delivers at once on every surface through `sessions.answerAsk`: the Questions page with source `verb`, the board's questions page with source `widget`. Answering never touches the board's comments, so Brian's unsent comment drafts stay unsent.
- The answer-draft path is gone: `board.comments.draft` takes no `answer`, a board comment carries no `answer`, `board.comments.send` sends comments only and needs `to`, the open-questions listing no longer names a board or its drafted asks, and `askDraftable`, `prepare`, `withoutAnswerDraft` and the outbox's answer work are removed. The comment bar and panel count comments only.
- A state-document version step removes answers drafted under the old flow from session boards, live and archived, leaving comment drafts; such a question reads as open again and answers in one press. A closed board file with an old answer draft reads back without it.
- An older remote daemon's listing that still names `board` decodes; the field is ignored.

## Comments

- Landed in the commit whose trailer names R-409 · UPK-291.
