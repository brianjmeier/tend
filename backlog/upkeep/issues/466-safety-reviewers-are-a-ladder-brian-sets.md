# UPK-466 — Safety's reviewers are a ladder of steps Brian sets on the Safety page, each showing whether it is up

ID: UPK-466
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-663 (report 331). On the Safety page Brian could only pick one of three fixed presets (pi with DeepSeek then Luna, Haiku on Claude Code, Sonnet on Claude Code). He could not put Haiku on Claude Code personal first, skip the work account, put Luna before DeepSeek, or drop a step without a code change. The page named only the first route and never the rest of the order, or which steps were down and why. During the 13 Nov outage (Claude Code work account at its spend limit, 30+ checks answered unavailable) he could not move the reviewers where he wanted, and turned Safety off. Cause: `SAFETY_REVIEWER_CHOICES` (`safety/settings.ts`) held three hard-coded ladders; `chooseReviewers` took only a preset id and saved `{choice}`; `present()` offered that id list as a menu; the reviewer's per-route `down` map was never drawn.

## What

- The ladder is data: an ordered list of steps `{program, account, model}` (`safety/ladder.ts`), at least one. `reviewers.json` saves `{steps}`; a file still holding `{choice:id}` reads as that preset's steps. Each step's label is derived ("Haiku on Claude Code (personal)"), never stored.
- One validator: every step goes through `standInRefusal` when saved and when read back. It now also refuses a pi account other than tend-prs or tend-backup and a Claude Code model other than haiku, sonnet or opus. A ladder with any refused step is refused whole with every sentence, and the running ladder and file stay as they were. A saved file that no longer passes keeps the pi ladder and says why through `seams.report`.
- `SAFETY_LADDER.offers` lists, per program, the accounts and models the validator accepts (pi: tend-prs, tend-backup; the priced models at or under the ceiling. Claude Code: work, personal; haiku, sonnet, opus).
- `setReviewers {steps}` replaces `chooseReviewers`: Brian's own press only; saves, then reroutes the reviewer with step 1 as the route and the rest as stand-ins. The three presets stay as `SAFETY_REVIEWER_PRESETS`, shortcuts that fill the rows.
- `reviewer.steps()` reads each step's live state: in use, standing by, or down with its why and when it is tried again.
- The Safety page has a Reviewers plate: one row per step with program, account and model choices, Up, Down and Remove, Add step, Save, and a press per preset that fills the rows. Each row says "In use now.", "Standing by.", "Down: <why>. Tried again <time>." or "Not saved yet." The `...` menu no longer offers the reviewers.

Tests: `settings.test.ts` (refusals with every sentence, empty ladder, offers exclude every refused step, derived labels), `reviewer.test.ts` (a lasting 429 shows that step down with why and retry time, the next in use, the rest standing by), `tend.station.test.ts` (setReviewers saves `{steps}` and reroutes, non-user refused, refused ladder leaves file and running ladder, legacy `{choice}` restores, invalid saved ladder keeps pi and reports), `tend.view.test.tsx` (rows with state, reorder then Save, remove and add, preset fills).

## Comments

- Landed in the commit that carries this ticket (`R-663 · UPK-466`).
