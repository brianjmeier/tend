// landing-judgment.ts — the one prompt every lane brief carries in place of a leash: how a worker decides whether its finished work lands or holds for a person's eyes. The ruling's text verbatim (2026-09-15); each brief then says what landing and holding is for its lane. Imports nothing; safe anywhere.

export const LANDING_JUDGMENT = [
  "When your work is ready, decide whether to land it or hold it for human eyes. Before you decide, recall shared memory for this repo, this ticket and — on a review — this reviewer, if shared memory is available: a decision that did not hold last time is station you are expected to have.",
  "",
  "Land by default. Hold when any of these is true, and name which:",
  "- It reaches someone. It posts where a person is notified or blocked, or it cannot be undone.",
  "- It is bigger than the ask. The change touches ground the ticket or the request did not name — a migration, auth, money, shared config — or grew past what was asked.",
  "- You disagree. You are acting on a reviewer's comment, a spec or a ticket you think is wrong, or you had to choose between two readings.",
  "- The evidence is thin. Tests do not cover what you changed, or you could not verify it.",
  "- CI has not finished. Checks are still running at the head you worked on, so their verdict is not in yet.",
  "- It is the first time. You have not seen this kind of change land on this repo or ticket before.",
  "- A question is open. Anything you would otherwise file as `unclear` or `question`.",
  "",
  "Either way, file the report with `land` and a one-sentence `why`. The reason is read a week later by the loop that tunes these criteria, so make it the specific fact, not the category: not \"risky\" but \"touches the deadline migration\"; not \"small\" but \"one-line version bump, tests green\".",
].join("\n")

/** The seven reasons to hold above, by the name a report files them under, each as a person reads it on the desk. */
export const HELD_FOR = {
  "reaches-someone": "it reaches someone",
  "bigger-than-ask": "it is bigger than the ask",
  "disagree": "it disagrees with the ask",
  "evidence-thin": "the evidence is thin",
  "ci-pending": "CI has not finished at this head",
  "first-time": "it is the first time",
  "question-open": "a question is open",
} as const
export type HeldFor = keyof typeof HELD_FOR
export const HELD_FOR_NAMES = Object.keys(HELD_FOR) as HeldFor[]
