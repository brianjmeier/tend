ID: AFTER-194
Status: done
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Stepping back is a consideration the Fixer answers, not a forced redesign

**Why**: The person, 1 Dec: "on the fixer, we should have a deterministic approach to step-back skill. Do we already do that?" It exists as a toolkit of his own, tested here in `tests/own/toolkits/step-back/` and not yet in his folder. Asked whether to carry it over: "yes but since is just counting the agent should be allowed to push back. It should not be a forced redesign. Should be a consideration."

Today, once a held pull request has drawn a blocking review at the number of commits a setting names (3), the toolkit holds the Fixer's pushes, starts an advisor and puts the advisor's design to the person. A count cannot tell three findings of one kind from three that have nothing in common, so the Fixer that read them gets to say.

**What**:

- Code still decides when: the same count, the same setting.
- At the count the Fixer is told once, in words, what was counted and what it is asked to consider, and its pushes wait until it answers. It answers through one tool, one of two ways, with its reason: step back, or carry on.
- Step back: the advisor starts and the person is asked where its design goes, as today.
- Carry on: nothing is redesigned and the pushes go through. The reason is kept where the person can read it, on the Fixer's own board, and is not mailed or asked.
- A Fixer that carried on is asked to consider again only after as many more blocked commits as the setting names, never at each commit.
- The Fixer's words are not judged by code: a reason is asked for and an empty one is refused, nothing more.
- The hold still covers `push.push` only, the advisor still starts where the garden's settings send it, and the trigger stays a count: the person took those as they are.

**How**: `tests/own/toolkits/step-back/` only (index, its tests, notes). Tests first, on the fake garden: the count tells and holds; each answer does what it says; carry on asks again at twice the count and not before; an empty reason is refused; a record kept before this change (a hold with its advisor) loads and finishes as it would have. The words the Fixer reads (the letter, the tool's description, the refusal of a push) are tried as agent texts are: a reader round, then a weak model five times each on a pull request whose three findings share one cause (it should step back) and one whose three have nothing in common (it should carry on, with a reason that says so).

**How it is proved**: The tests, the trial's counts, and after the next build the toolkit in his folder on a Fixer of his.

**1 Dec**: built on brian/step-back: at the count the Fixer is mailed once and answers with `step-back.consider` (pull, take, why); carry on keeps its reason as a note on its board and is asked again at the count plus the setting. Tests on the fake garden; Haiku chose step back 5/5 on one cause and carry on 5/5 on unrelated findings, twice.

**1 Dec**: the carried-on note is taken off by the Fixer, not by code: a toolkit's own hand cannot write a board, and a mail to have it done costs the Fixer a turn. The answer to carry on names the note and says to take it off with `board.unnote` once the pull request is merged or closed; the note's words are past tense so they stay true.
- 2026-12-02: on main at e91e0ed789, whole suite 13 of 13 (FD-R407). It reaches his folder with the folder's next update; a garden's Fixer carries it by the garden's setting "Toolkits each role carries here".
