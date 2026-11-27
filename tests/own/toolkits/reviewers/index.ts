import { defineToolkit, fill, refused, type Outcome } from "tend"

export { briefOf, changedLetter, CLOSED_ENDS, HEAD_MOVED, NOT_OPEN, NOTHING_HANDED, reviewBody, VERDICT_LINE } from "./words"

export const LOOK_MS = 5 * 60_000

const UNBUILT = refused("unreachable", "the Reviewers toolkit does nothing yet")

const SETTLED: Outcome = { kind: "settled" }

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const post = {
  says: "Posts your review of the work you were handed: the verdict, approve or ask for changes, and your words.",
  input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" },
  onlyReads: false,
  call: null,
} as const

export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  settings: [],
  secrets: [],
  tools: {},
  listens: [{ id: "look", every: LOOK_MS, when: async () => null, then: async () => SETTLED }],
  publishes: {},
  base: false,
  supervises: null,
  parts: { reviewer: { tools: {}, fills: { "review.work": fill(work, async () => UNBUILT), "review.post": fill(post, async () => UNBUILT) }, listens: [], skills: [], owes: "review.post" } },
  components: {},
  ended: async () => {},
})
