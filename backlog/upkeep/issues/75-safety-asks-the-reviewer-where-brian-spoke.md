# UPK-75 — Safety honours Brian's word given in another session by asking that session's own reviewer

ID: UPK-75
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Reports R-101, R-133 and R-134. Each Safety reviewer saw only its own session's conversation. So a sub-agent's checks could not see what Brian asked its parent. The PRs lead (sage-yak) also refused every press that rested on what Brian decided in his organizer chat (sandy-bear, sess-d6f9f3d6-248a): "do both", "enable auto merge on them", and the 36 planner answers. That held 22 approved items until Brian said it all again in sage-yak's chat. On 2026-10-25 Brian chose the design: ask the reviewer of the session where he spoke.

## What

- `stations/safety/brian-said.ts` owns the questions. A reviewer calls `actions.safety.askBrianSaid({ check, session, claim })` once per check it owns. It may name only a session its check names (in the call, the check text or the caller's recent conversation, by id or callsign) or the session that delegated the caller.
- Safety keeps each gated session's transcript reader from its checks for the life of the process (`files.ts` `processTranscripts`). From it Safety reads that session's person-authored turns: user rows with no `said` stamp that are not mail, up to 20 pages back. It hands only those to that session's own reviewer as a question (`brief.ts` `questionPrompt`), spawning or reviving the reviewer as needed. That reviewer answers with `actions.safety.brianSaid({ question, said, quote })`.
- Code decides: `said` counts only when the quote is found in Brian's own messages there. A verdict that allows after the question gets ` Brian in <callsign> (<id>): "<quote>"` added to its reason. A verdict that allows without such an answer is turned into a refusal that names the session asked and ends "Ask Brian in this session.". This covers a no, a quote that is not Brian's, a session Safety has not read yet, and no answer within 2 minutes (`BRIAN_SAID_WAIT_MS`).
- Sub-agents: the daemon now lists a gated session's `parentId` (`apps/daemon/src/permissions/gated-sessions.ts`, `GatedSession.parentId?`). A child's check prompt says `Delegated by: <callsign> (<id>)`, and its reviewer may ask there with no citation. On a daemon without the field, Safety simply has no implied parent, and cited sessions still work.
- Only reviewers hold the two actions (session capabilities, `reviewerOwn`). The README and the reviewer preamble say this in a few lines.

## Comments

- Size: install. The daemon change carries `parentId` for the sub-agent case. The cited-session case (sandy-bear → sage-yak) works on station reload alone.
- Tests: `brian-said.test.ts` covers five cases: (1) a cited organizer's words allow the press, with the quote and session in the reason; (2) words only in agent text, mail or a station prompt are refused even when a fooled reviewer says yes; (3) the bounds: non-reviewer, someone else's check, an unnamed session, one question per check, the wrong answerer; (4) a timeout refuses with "Ask Brian in this session."; (5) a sub-agent asks its parent without a citation. They fail before the fix. `gated-sessions.test.ts` covers the delegated child's `parentId`.
- Acceptance on the devbox: sandy-bear asks sage-yak to retry its held presses, and they go through on Brian's existing words in sandy-bear. sandy-bear must have made one gated call after the reload so that Safety holds its reader.
- Hardening after review: a question is reserved for its check before any wait, so two concurrent asks cannot both run. A quote counts only as a whole message of Brian's or a span of at least two words, and it comes back with up to 200 characters around it, so a "do not" beside it is read too. Station code declares the gated-session shape it reads, so it type-checks against a daemon that does not export `GatedSession`. A `parentId` is trusted as delegation because only station code sets a session's parent.
- Landed in b2d626d and the hardening commit after it.
