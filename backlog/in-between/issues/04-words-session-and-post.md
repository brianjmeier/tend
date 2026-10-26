ID: IB-04
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# A words session writes the announcement; the station checks it and posts it

**Why**: TP-10 asks for the herald as a PRs flow with "a session only to write the words". IB-02 decides what is ready; the message still needs Brian's voice (plain words for what a PR does, "here's another one", drop what a reviewer already answered in the thread), and lanes act per PR while an announcement is one message for many.

**What**: Once per tick, the PRs that owe `announce:<head>` form one batch. The station starts a short session on a cheap model with the batch's facts (project heading, link, files, requested reviewers minus the never-mention list, merges since the last post and who approved them), the words rules file Brian edits, and the replies under the last post. It files one report: the message, or nothing. The station checks it (every mention allowed, every PR in the batch, not a quiet day), posts it through IB-01, writes the receipts and archives the session.

**How**: A new report kind beside pushed, ready, reviewed, question, nothing, failed (`prs/report-action.ts:28`). The batch is a step in the PRs tick, not a lane, since lanes act per PR. The rules file is the herald's notes made into a file: message shape, greeting by SF time, never-mention list, re-review wording. Guards are code; a refused message is a plate on the row, not a retry loop.

**Ref**: TP-10; dev-brian `herald-notes.md` ("SUPERSEDED 22 Oct ~21:20", "Before EVERY post"), `brief-herald.md` (22 Oct ~20:30 change); `examples/stations/brian/stations/prs/report-action.ts`

**Now**: The herald session (sleek-kite) can be archived.

**Toward Tendy**: The first scarf that is code plus words. The words session is a sprout wearing the herald scarf.

## Comments
