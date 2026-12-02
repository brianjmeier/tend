ID: AFTER-214
Status: in-review
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The person's list of reviewers is asked by code, and no Tendy asks who reviews

**Why**

The owner, 2 Dec, on an ask that waited for him to type the reviewers of
one pull request: "this is a safety bug...requesting reviewers is
harmless but I'm asked a million times to explicitly say what reviewers
I want for each pr. We should solve through prompting that requesting
alan and tarun is always the default. Maybe even solve it through code
actually so agents dont even think about reviewers".

Today `pr.requestReview` goes through only on the person's press or on
words of theirs that Safety's reviewer found for that call
(`toolkits/pr/writes.ts`, `sourceOf` in `toolkits/pr/holder.ts`, the
rule `reviewers-by-hand` in `toolkits/safety-rules/judging.ts`). With
Safety off no call ever carries such words, so every request becomes an
ask, one per pull request.

**What**

- The person keeps one list: the reviewers asked on their pull requests.
  It is theirs to write (a setting beside the other pull request
  settings), never a name in Tend's code.
- Code asks them. For an open pull request a Tendy holds that is not a
  draft, a listed reviewer who is neither requested now nor has a review
  at the head is requested by the toolkit, without a Tendy's turn. The
  pull request's own author is never requested.
- A Tendy's `pr.requestReview` that names only people on the list goes
  through, and says its source is the person's list. A name outside the
  list still needs the person's press or words, as today.
- Safety's rule follows: the tool naming only listed reviewers is
  allowed by rule; a `gh` line that requests reviewers stays refused and
  points at the tool.
- A Fixer's role words no longer tell it to ask the person who reviews.

**How**

Map first where the pull request settings are kept and drawn, then two
slices: the list and the tool's guard (this alone ends the asks), then
the keeper asking by itself. The second slice touches the same files as
the merge train's first slice (AFTER-193), so it lands behind it.

**How it is proved**

Through the fake GitHub: with the list set, a held ready pull request
gets the listed reviewers requested once; a second look requests nobody;
after a new head a reviewer whose review is stale is requested again;
a draft is left alone; the author is skipped; with no list nothing is
requested and a Tendy's request still asks. A Tendy's request naming one
person outside the list is refused in words that name who is outside it.

- 2 Dec, 09:08: found and filed. Until it is installed, the answer to
  each ask is typed by hand.
- 2 Dec, 09:54 (FD-R419): the first slice is on main. The list is "Who is asked to review" under Settings, Home and gardens, Pull requests; only the person's press writes it. A Tendy's request naming only listed people goes through on a pull request it holds, a team only of the pull request's own organisation, the author never; anything else goes to judgment as before. An independent read found three should-fixes (reach to any pull request, a team of another organisation, a refusal that sent the Tendy back to asking), all taken. Owed: the second slice, code asking by itself, with its own independent read; and the person filling the list once after the install.
- 2 Dec, 10:55 (FD-R425): the second slice is on main (7ee6c8f746), from a clean branch at the commit the independent reader passed. Code asks the listed people by itself on the watch's read, every 15 minutes, on held, ready pull requests the account itself wrote. Left as known: a refusal whose cause is not the names keeps every name off until the list changes; a refusal that never ends is told on every look; a failure to ask reads as the watch's failure; a failed write of the record can ask a team once more. Not proved on a real GitHub. The tool's own path still reads Safety's record of a call; that goes with AFTER-218.
- 2 Dec, 11:20 (FD-R428): overturned by the owner: "that is a bad solution the ask is the agent can just decide, no need for a list or check or anything" and "remove the list". The setting, its row in Settings and Safety's rule that read it are removed in AFTER-218's lane. What is left of the clock's asking is decided there.
- 2 Dec, 12:31 (FD-R433): the list is removed by his word ("remove the list"). The setting, its Settings row, its readers and Safety's rule are gone; a value saved under it is passed over. What stays of this ticket is asking again by code, from GitHub's facts alone.
