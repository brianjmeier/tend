# Tandem: option A, the reader first. Name: Lookout

## 1. The tandem

**Who is overwhelmed today.** Not the head, which takes no turn (README:244). Every wanted PR starts a full Reviewer with a worktree and all program tools (roles/reviewer/index.ts:15-16), alive until merge (README:261). Every new head or "re-review" mails it for another full round (index.ts:465-469). The role only *asks* for checked findings (roles/reviewer:3). A false positive posts as "ask for changes" on a stranger's PR, and the author's answer buys another full round.

**The order.**
1. Code, unchanged: `look`, `intakeOf`, Auto Review, once-keys.
2. Code starts the existing role `reader` (no program tools, no worktree, roles/reader/index.ts:14) in the head's garden, handed a new part `screen`: `reviewers.change {page}` (code calls `pr.diff` as the owner) and `reviewers.flag {items:[{path,line,why}]}`, which it owes. The model judges unstructured input and picks no verb (rules.md:29-32).
3. Code refuses an item whose path is not changed or whose line is outside a hunk of its patch (pr.diff gives one patch per file, toolkits/pr/tools/reads.ts:46).
4. Code decides:
   - **Items** → the guardian pick runs, on the *flagged* paths; the Reviewer starts there or here with the list in its brief, checks each in the code and posts what it confirmed, through the gated `review.post`.
   - **No items**, `ci === "green"` (facts.ts:80), author not on Closer look → code posts the approval via `reviewSent` (index.ts:779), pinned to the head, saying what it rests on. Otherwise the Reviewer starts with "nothing was flagged: run what it touches, then post".
   - **The reader fails** (ends unflagged, start refused) → the Reviewer starts. It never falls back to an approval. `failedWhy` and the claim from pr/reading.ts:245-283 are reused.
5. **New head:** after "ask for changes", code mails the Reviewer to re-check. Otherwise the reader screens first.

**Turns per PR.**

| | Today | A | B |
|---|---|---|---|
| Clean, CI green | 1 Reviewer (worktree, tests) | 1 reader, 0 Reviewer | 1 Reviewer + 1 reader |
| One real bug | 1 Reviewer | 1 reader + 1 Reviewer | 1 Reviewer + 1 reader |
| One false positive | 1 Reviewer + author round + re-review round | 1 reader + 1 Reviewer, which drops it; nothing posted | 1 Reviewer + 1 reader. A well-formed false positive passes, then rounds as today |

**New:** the part `screen` (2 tools, a life listener like `readerLife`), `flags` on `Kept`, and three kinds of words. **Reused:** role `reader`, part handing, `reviewSent`, holds, Closer look, Auto Review, the guardian pick and `take`. No core concept.

**Deterministic:** intake, the hunk check, the gate, which verb runs, the pick, the fallback.

**Against B.** A reader with no program tools cannot tell true from false. It checks only the form (names a file and line, asks for work), which code checks better against the diff. Well-formed false positives pass. B adds a turn *after* the expensive one on every PR and saves no Reviewer. pr/reading.ts fits the author's side, where strangers' findings arrive; here we write them, so filter before the expensive step.

**Against A, answered.** "An approval nobody stands behind" (README:226). Code allows it only with CI green, the author unlisted and Auto Review on. If the owner wants every approval run, one branch changes: an empty list → the Reviewer. A keeps the false-positive and re-round savings.

## 2. The name

**First: Lookout.** It looks out for pull requests (its listener is already `look`), picks a guardian, or takes the PR itself. Lookout and guardian pair: one spots, one guards. It is unused in the tree. "Head" collides with a PR's head commit (words.ts:8,12,47).

**Fallback: Usher**: it shows each PR to its guardian, or seats it here. Either is a word in `words.ts`, not a role. **The toolkit keeps "Reviewers"**: it is the owner's word, it names what it hands out, and a rename churns `reviewers.*` ids for nothing.
