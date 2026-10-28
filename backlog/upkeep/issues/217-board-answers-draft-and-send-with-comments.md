# UPK-217 — Answers to a board's questions are drafted beside its comments and go out with one Send

ID: UPK-217
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-322 (report 190). On a board, each Answer press sent that one question's answer straight away as its own message to the asker. It went `sessions.answerAsk` → `session-asks.ts` `answer` → `mail.send`, one message per ask. Answers being typed lived only in renderer state, so a reload lost them. Brian wants to answer every question on a board, from any number of `sessions.ask` calls, write his comments, and then press one Send. Comments already worked that way: a person-only daemon draft and one Send (`board-comments.ts`).

## What

- **One draft type.** `BoardComment` gains `answer: {ask, values}`. An answer is a board draft of kind answer, kept in `BoardRecord.comments` beside comment drafts. It is person-only and hidden from every agent read like any draft, so it survives a reload. `board.comments.draft {session, board, answer}` creates it, pinned on the questions widget. Drafting the same ask again rewrites it, and `board.comments.delete` removes it.
- **Sign-in questions are never drafted.** `askDraftable` (protocol) refuses secret and Tend-raised asks with "A sign-in question is sent at once…". The board widget still sends them at once through `sessions.answerAsk`, as before (`answerSecret` → `ASK_SIGNED_IN_WORDS`), so no code is ever written to state.
- **One Send, grouped by recipient.** `board.comments.send` takes `to` only when comments are among the drafts. Answers go to the board's session, which is the asker. Each recipient gets one steer message: its answers first, in `askAnswerBody` wording, then its comments in `commentBatchMessage` wording. One state write appends the mail, marks comments sent, drops sent answer drafts and records each ask answered and delivered. When a recipient can't be reached, its drafts stay drafts and come back in `kept: [{to, comments, detail}]` while the others go; if nobody can be reached the send is refused whole, as before. `session-asks.ts` `prepare` unfolds and folds the asks before the write.
- **Ask semantics kept.** Any settle drops the ask's draft: answering elsewhere, a peer's answer, or withdrawal by the asker (`withoutAnswerDraftFor` in `settle`). The widget then shows the ask as withdrawn.
- **Renderer.** Answering in the board widget drafts into the board's comment outbox (`outbox.answer`), and a refusal shows in the board's toast. The bar and panel say "3 answers · 2 comments to send" (`draft-counts.ts`) and keep the per-draft hold-back. The bar shows whenever drafts wait, not only in comment mode. "Send drafts (n)" needs a recipient only when comments go. A partial send leaves the kept drafts as a failed send to retry.
- **Questions page.** `sessions.openAsks` now names, per session, the board holding its questions and the asks drafted there. Answering an ask on this machine's board drafts it there, and the row says "Drafted, send from <board>" with that board's Send. Remote and sign-in asks still send at once.

## Comments

- Commit: see the commit that carries this ticket.
- Spec settled by the keeper after a hold: a board only ever shows its own session's questions (UPK-97), so every answer drafted on a board goes to that board's session.
- Not built: drafting on another machine's board from the Questions page. Board comment calls are not routed by session, so those rows keep sending at once.
- No station code changed. The stations never call the changed procedures, so nothing needs feature detection.
- Tests: `board-answers.test.ts` covers spec cases (a)–(e) and the listing. Also updated: `board-comments.test.ts`, `index.test.ts`, `remote-routing.test.ts`, `draft-counts.test.ts`, `BoardComments.test.tsx`, `BoardCanvas.comments.test.tsx`, `BoardCanvas.asks.test.tsx` (draft from the widget, combined count and Send, and answers alone need no recipient), `BoardCanvas.askSignIn.test.tsx`, `asks-answer.test.ts`, `shared-verbs.test.ts`, `QuestionsPage.test.tsx` (an on-board ask drafts, shows drafted, and sends with its board), `AskNotices.test.tsx` and `use-open-asks.test.ts`.
