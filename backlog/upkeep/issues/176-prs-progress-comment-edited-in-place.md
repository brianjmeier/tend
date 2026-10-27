# UPK-176 — PRs station: one progress comment per review or fix run, edited in place, naming what we check and the experiments we run

ID: UPK-176
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-257 (report 146). The review lane posted a claim comment when it started and the review when it ended. The fix lane posted nothing while it worked. Nobody watching a PR could see how far along Tend was. On #3995 another agent posted one comment per step. Brian wants the same visibility from one comment edited in place, in Tend's voice, closely tied to the review-pr skill's steps. These choices were settled with Brian (ask:232a75f6 and addenda 1–6):

- Self-review stays private.
- The steps come from the worker.
- The claim marker stays first.
- Edits happen at most every 30s.
- The final state is left behind.
- One leaf set is used everywhere the station writes on GitHub.

## What

- **`actions.prs.progress`** `{pr, step, detail?, outcome?, done?, after?, experiment?: {kind, line, symbol?, counts?: {caught, missed, runs}}, finding?}`. It is station-local, like `report`, and granted to PRs workers through `TASK_ACTIONS`. It is refused for a self-review, for a session that holds no review or fix on the PR, and for a call marked `finding: true`.
- **`run-comment.ts` owns the comment.** It holds the leaf set (`LEAVES`, the `༄🍃🍂` sign-off and the refused symbols) and the review backbone (`REVIEW_STEPS`, eight steps with Mutation testing). It renders the steps: 🌿 for done, 🌱 for underway, no symbol for a step still to come, and 🍃 or the agent's chosen leaf for experiments, with counts shown plainly. An agent-added step goes where the agent asks, otherwise before "Write the review". Every line is capped at 200 characters. Edits are debounced to one per 30s per comment, and a pending edit goes out on the next pass. The run flushes at once when it ends. A comment deleted on GitHub is posted afresh and kept. State lives in `prs.json.run-comments.json`.
- **Review lane:** the claim comment is the progress comment. Its `<!-- tend:claim head=… -->` line stays first, and only the body below it is edited. A fresh claim is posted whenever ours does not stand at this head, because the claim protocol reads a claim's age from its comment. When our claim stands at this head and its comment is kept, the comment is edited. The final header is either "the review is posted and approves/asks for changes" or "the review is waiting for @brian to read it". A give-up or failed start ends it with 🍂.
- **Fix lane:** one `<!-- tend:progress lane=fix head=… -->` comment per PR. Each run edits it and rewrites the head. A run ends as pushed, prepared (held for Push) or stopped. The station's own fix comment is left out of the PR's progress fingerprint, so posting it never counts as the fixer moving.
- **Posted reviews:** a header follows the close marker (🌿 approves, or 🍂 asks for changes with the finding count). Then come "What we checked" (the worked steps and experiments), the summary, the findings, and the sign-off before the review-effect marker. The steps are attached to the report when it settles and kept with a held draft. The verify path renders the same body, so a lost response is matched and never posted twice.
- **Fixer thread replies** need an `outcome` (`fixed` with its commit, `no-change`, `asked`), and the station writes the opening. Other callers keep free text.
- **The held, won't-re-review, close, give-up and off-hours dismissal comments** use ☘️ or 🍂.
- **Briefs:** the review briefs point at the skill's "Report progress". The fix brief asks for one step per plan item plus the tests run, and names the reply outcomes.
- **Skill:** `report-progress.md` holds the "Report progress" section that `tend-mode.md` carries. A test pins `REVIEW_STEPS` to it, and checks it against `tend-mode.md` wherever the setup carries the skill beside the station.

## Comments

- Landed in the commit "feat(prs): one progress comment per review or fix run, edited in place, in Tend's voice". Size: reload.
- Known limit: `run-comments.json` keeps one entry per PR and lane and never prunes merged PRs. The entries are small. Prune them on merge if the file ever matters.
- Follow-up from the commit security review: every worker-written line is escaped (`<` → `&lt;`), so no step, experiment or ending line can carry a `tend:` marker into the progress comment. Landed in the commit "fix(prs): a worker's progress line can never carry a marker".
