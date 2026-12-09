ID: PLUG-39
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-31
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# Upkeep's Reviewer takes hand-ins by review.assign

**Why**: In Upkeep (`tests/own/toolkits/upkeep`), `upkeep-reviewer` posts with `upkeep.review {commit, verdict, body}` (`index.ts:127-131`, `review.ts:206-224`), kept once per hand-in, and `approvedChange` reads it (`review.ts:80-86`). PLUG-31 gives every flow one way to assign a review and one typed review back. Upkeep still starts its own Reviewer and reads its own verdict words.

**What**: The look assigns each hand-in with `review.assign`. The Reviewer stays across the Builder's rounds. `approvedChange` and the Builder's mail do not change. `upkeep.review` goes.

**How**: The look assigns each hand-in with `review.assign`:
- `role: "upkeep-reviewer"`;
- the key is the ticket's Builder;
- the head is the commit handed in, the base is the base it was read from, and `from` is the clone;
- `round` is 1;
- `against` carries what the Reviewer's brief carries today (`fill.ts:191`): the round, the ticket, what a review must look at from `docs/agents/landing.md`, and the ticket's text as the Builder was briefed with it, every line marked;
- `then` is a new Upkeep tool. It writes the same verdict record, with the hand-in's patch. Approve becomes approved and changes becomes changes asked. The words are the summary, then each finding on its own line, within `VERDICT_CHARS` (`bounds.ts:57`).

Its `review:` records keep what `assign` answered, so stages read as today.

The Reviewer stays across the Builder's rounds. The look no longer ends it when the Builder hands in again. The bound of two Reviewers on one hand-in (`REVIEWERS_PER_HAND_IN`, `bounds.ts:53`, counted at `fill.ts:227`) counts the starts the assignment kept.

`upkeep-reviewer` (`tests/own/roles/upkeep-reviewer.ts`, `tools: []` today) picks `review.post`, as `review.assign` refuses a role that does not, and its words say to post with it. `tests/own/README.md` (306-310) is updated to match. Brian's copy of this toolkit and role changes the same way.

**How it is proved**: Plain `bun test`s, each under 2 s, with IO from the world fakes. The bench in `tests/own/toolkits/upkeep/reviewing.ts` posts with `review.post` (its helper at 57). `approvedChange` answers approved, and round 2's hand-in is reviewed by round 1's Reviewer.

## Comments

- 2026-12-09: split from PLUG-31 so each slice lands on its own.
- 2026-12-09: built; the look assigns each hand-in with `review.assign` and `then: "upkeep.reviewed"`, `upkeep.review` and Upkeep's own Reviewer start and claim are gone, and the Reviewer stays until its Builder no longer builds. What differs: `round` is the hand-in's round, not 1, so `upkeep.reviewed` finds the hand-in by it and a later hand-in of an earlier round's commit is never answered as already reviewed; the round still goes to the same Reviewer, as a new head or round does. The bound of two Reviewers counts the `review:` records of the hand-in, each keeping the Reviewer `review.assign` answered, as `review.reviewed` does not say how many it started. Brian's copy of the toolkit and role is outside this worktree and was not changed. The daemon lane tests in `apps/daemon/src/compose-upkeep-b.lane.test.ts` were updated to match but not run, as the landing lane runs them.
- 2026-12-09: left before it is done, and it blocks the landing lane: Brian's copy of the Upkeep toolkit and the `upkeep-reviewer` role, outside this tree, change the same way, landed together with this commit (the role picks `review.post`, its words say to post with it, and the toolkit has `upkeep.reviewed` in place of `upkeep.review`). Until then `review.assign` refuses his role, Upkeep keeps that as Tend's refusal and pauses starts for the hour, and his hand-ins go unreviewed. Do not land this commit or write this ticket done while his copy is unchanged. Review fixes: the daemon lane's code folder carries the review toolkit; a review refused while another keeper is starting it never replaces the start it raced. `upkeep.reviewed` takes only the review of the Reviewer assigned that round, of the commit handed in, as `pr.reviewed` does; it does not tell a call through `review.post` from a direct one, as `review.reviewed` stays the read of kept reviews and no then tool learns how it was called.
