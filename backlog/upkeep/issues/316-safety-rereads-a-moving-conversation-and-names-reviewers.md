# UPK-316 — Safety reads Brian's words again when the conversation moves under it, so "yes, request him and Alan" counts

ID: UPK-316
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-435 (report 178). tawny-stork (THE-6124) asked Brian whether to request reviewers on #4060. He answered in its conversation: "yes, request him and Alan". Its `requestReview` for REDDITARUN and alanpog was refused anyway, and Pull Requests raised its own question again. Safety had logged "Brian's standing words for sess-3ef67d90-4d53 could not be read: The conversation timeline changed; refresh this view". A paged read goes stale whenever the running session gets a new item partway through. Safety treated that as "Brian said nothing", and the refusal never said so. The claim also gave Safety only logins. It had no names and no question, so "him" could not be resolved. Separately, ask:ce88b779 ("Yes, REDDITARUN and alanpog", answering the worker's own `sessions_ask`) was refused. That was correct: since R-419 an answer to a session's own ask is a Tend letter, never Brian's typed words, so it can never count. The refusal did not say this plainly.

## What

- `lib/fresh-read.ts` is new. When a read fails with `stale-cursor` or `stale-content`, it starts again from the first page, up to three times.
- `safety/reviewer.ts` `standingOf` retries `options.standing` this way. If the read still fails, the reviewer is told that Safety couldn't read the conversation (it changed while reading) and that a call resting on Brian's words should be refused with that reason.
- `safety/brian-said.ts` reads the whole conversation through the same retry when it hears Brian's words; the standing read itself reads once, because the reviewer retries it. If the conversation still cannot be read, `confirm` answers `unreadable`, and Safety's verdict for a reviewer request carries `WORDS_UNREADABLE`.
- `prs/writes.ts`: with no ladder answer or rule, a `WORDS_UNREADABLE` check is refused with "Safety couldn't read your conversation with Brian just now (it changed while reading); call requestReview again." Pull Requests does not ask Brian in that case. `askBrianForReviewers` now says that his words in the conversation don't name those logins, and that only his answer to Pull Requests' question or his own typed words count, never his answer to a question the agent asked him itself. The `requestReview` description says the same.
- `reviewerClaim` gives each login with the person's known name, plus the last question the agent asked Brian (from its text or its own asks, via `safety/brief.ts` `lastQuestionOf`). It still requires his words to name, or unambiguously refer to, every login. Pull Requests keeps the names it reads from GitHub when it asks Brian, in `<state>/reviewers/people.json` (`lib/lease-paths.ts` `reviewerPeoplePath`). Safety reads that file.

## Comments

- Landed in the commit carrying `R-435 · UPK-316`. Size: reload (station code only). Tests: `safety/reviewer.test.ts` (stale once, then briefed; stale three times, told it is unreadable), `safety/brian-said.test.ts` (claim names and question; "him and Alan" gives both; "him" alone gives REDDITARUN only; stale once still counts; stale throughout gives `WORDS_UNREADABLE`), `prs/writes.test.ts` (unreadable refusal; ladder answer still counts; the refusal for words that don't name them).
