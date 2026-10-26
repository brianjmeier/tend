# UPK-97 — Questions for Brian always go on the board, carry enough to backtrack, and sit in one place he can answer them all

ID: UPK-97
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-160 (report 68). The Upkeep keeper asked Brian about R-129 and R-159 in chat, so its questions never reached the board. Brian: "I don't see questions on the board." Its brief (`stations/upkeep/brief.ts:96`) and `actions.upkeep.ask` both said "then ask him in this conversation". `upkeep.ask` only marked the report; nothing reached `sessions.ask`.

Brian wants every decision an agent needs from him left as a question on the board. The agent goes on with a stated assumption. He answers all the questions in one place, and the agent backtracks from what the question recorded, even after it has lost its own context. Today:
- a question held 600 characters of context, with no record of which work relies on its assumption;
- each question stood only on its own session's board;
- the skill taught the flow in one paragraph.

Later scope from the keeper: a Workers ask on THE-6172 was refused because one option's consequence was 346 characters, so the agent had to cut its reasoning. The widget also showed everything on one line.

## What

- **Upkeep asks on the board.**
  - `actions.upkeep.ask` takes `{report, question, options}`. It raises a station ask on the keeper's board (waits false, with the report in the context) and keeps the ask id on the report (`boardAsk`).
  - Each pass, Upkeep reads the keeper's asks. Once the ask is answered, the report leaves "Needs your answer" for "Keeper reading". The daemon mails the keeper the `[tend answer]`.
  - On a Tend without `sessions.ask`, the action says to raise the question with `sessions.ask` (feature-detected).
- **Briefs.**
  - Rewrote the keeper's brief, the Upkeep README and the action descriptions.
  - PRs, Backlog, the Workers lead and workflow briefs now point at `sessions_ask`.
  - Safety's "Ask Brian in this session." is unchanged on purpose: Brian's typed words in the session are its evidence, and an ask's answer arrives as mail, which Safety doesn't count.
- **A question carries enough to backtrack.**
  - New optional `reliesOn`: up to 10 entries of 200 characters each.
  - The answer mail lists them under "Recheck:"; an ask without them keeps today's body.
  - Limits raised to question 1500, label 120, consequence 800, context 2000 and assumption 800. Every limit is advertised as `maxLength` in the `sessions.ask` schema.
  - An over-long field is refused by name, limit and length, plus "Nothing was asked; shorten this field." The tool-schema check gives the same wording.
- **Multi-line widget.**
  - Line breaks are kept (`white-space:pre-wrap`, still escaped). Each consequence sits on its own line under its label.
  - Own words go in a growing `<textarea rows="3">`.
  - The page bridge now reads textareas. Its pinned hash is updated in `page-policy.ts` and `tauri.conf.json`.
  - Only a question too heavy in escaping characters for the board's cap is drawn shortened ("…").
- **One place for all questions.**
  - `sessions.openAsks` lists every open ask on every connected machine, fanned out through `acrossMachines` the way `reports.list` is.
  - A Questions tab (`p:questions`) shows each row with its session, station, age, waiting or assumption, context, `reliesOn` and questions.
  - Each question is answered inline with `sessions.answerAsk`, which reaches remote sessions too.
  - Brian reaches it from a sidebar button with the open count, the phone header, or ⌘K "Answer open questions".
- **The Tend skill** has an "Asking the person" section with one worked example, in every program variant.

## Comments

- Commit: see the commit that carries this ticket.
- **Not built:** "no length limit; long text attached like a long message", Brian's later correction. The long-message seam only folds queued conversation prompts. Mail refuses bodies over 16 KiB, a stored ask has no attachment field, and the widget has no control to open an attachment. It needs its own spec; the keeper was told.
- **Tests:**
  - Upkeep `tend.station.test.ts`: the board ask, the answer moving the report, and a Tend lacking `sessions.ask`.
  - `session-asks.test.ts`: `reliesOn` and Recheck, the new limits and their refusals, the THE-6172-sized consequence, and a two-line answer.
  - `session-ask.test.ts` (decode), `asks-widget.test.ts`, `asks-answer.test.ts`, `BoardCanvas.asks.test.tsx` (textarea answer through the real bridge), `index.test.ts` (schema limits).
  - `agent-guidance.test.ts` and `briefs-ask-on-board.test.ts`.
  - `remote-routing.test.ts` (two-machine fan-out), `procedures.test.ts`, `QuestionsPage.test.tsx`.
