# UPK-460 — A review round pressed with writes: false makes no commits, pushes or GitHub writes

ID: UPK-460
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-635 (report 304). On 13 Nov the Fixers lead pressed `actions.fixers.review` on #4455 for a preview-only round, saying "No push, undraft, reviewer requests or @coderabbitai posts." At 17:51:25Z the self-review session sess-f3f62f74-5157 pushed 857e905e7, a simplify refactor, through the station's lease. That reset the "preview round passed at this head" merge rule, so #4455 stayed a draft. `selfReviewBrief` always included `SELF_REVIEW_PREPARATION`, which tells the reviewer to run simplify in write mode, then "commit it, and push the branch without force". The lead's words reached the brief only as free text on its last line. The review action had no typed way to say a round may not write, and nothing refused the push.

## What

- `actions.fixers.review` takes `writes` (boolean, default true). `writes: false` is kept in the PR's lane memory for that round (`Memory.writes`). A press sets it, and a settle resets it to true, the same lifetime as the instruction. The free-text instruction is unchanged. The flag is refused on someone else's PR, whose review posts on GitHub. It is also refused while a self-review is already running, because that round was briefed to write.
- With `writes: false`, `selfReviewBrief` opens with one line: "This round makes no commits and no pushes". It leaves out the commit, push and simplify-write steps. Simplify and leanness run report-only: the sub-Worker proposes and commits nothing, and `simplification` lists the proposals for the author. The preview steps and the report stay. With `writes` left out, the brief is unchanged.
- The round's session wears a `no-writes` ref naming the PR (`lib/no-writes.ts`). A new session gets it at spawn. A self-review session brought back for the round has it added, and a later round that may write sheds it.
- Enforcement, one sentence everywhere: "#<pr>'s review round makes no commits, no pushes and no GitHub writes: it was pressed with writes: false. Put the change in your report instead."
  - Safety refuses a push or branch write from that session, or from any sub-Worker it delegated, before it runs. So the lease book records no push and the merge rules are untouched.
  - Fixers refuses its GitHub write actions (comment, reply, reviewPr, edit, requestReview, saveBody, attach, merge and the rest), `set-draft` and `auto-merge` from that session.
  - A self-review approval in the round records the landing but does not undraft the PR or request reviewers.
  - `startPreview`, `previewAsk` and `finishPreview` stay open to that session.
- Default self-review is unchanged: it still commits and pushes its kept simplify edits and undrafts on approval. Does a default self-review push first get both local reviewers? No. The self-review lane is not commits-only, so its session pushes the kept simplify edits itself after testing them, with no second pass. Safety's test "a Worker and a self-review push under the same rules" pins that. Changing it is a separate question.
- Not covered: shell `gh pr ready` and `gh pr comment` are not branch writes, so Safety lets them through for every session today, this one included. Shell reviewer requests are already refused for every Fixers session.
- Tests:
  - `briefs.test.ts`: the no-writes brief and the unchanged default.
  - `presses.test.ts`: the press briefs the round, and a new or brought-back session wears the ref and sheds it for the next writing round. An approval neither undrafts nor requests reviewers. Previews still start and finish. The press is refused on someone else's PR. The default self-review still pushes and undrafts.
  - `talk-back.test.ts`: Fixers' write actions are refused for the round's session and its sub-Worker, not for the lead.
  - `safety/tend.station.test.ts`: the push through the station's lease is refused naming the round, with no push logged. Branch writes from its sub-Worker are refused, and a writing self-review still pushes.

## Comments

- Landed in the commit that carries `Upkeep: R-635 · UPK-460`.
