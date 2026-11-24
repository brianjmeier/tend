import { defineToolkit } from "tend"

export const VERDICTS = ["approve", "ask for changes"] as const

export type Verdict = (typeof VERDICTS)[number]

export const work = {
  says: "The work you were handed to review: what its author says it does, and where the change is.",
  input: {},
  onlyReads: true,
  call: null,
} as const

export const post = {
  says: "Posts your review of the work you were handed: the verdict, approve or ask for changes, and your words.",
  input: { verdict: { type: "string", enum: VERDICTS }, words: "string" },
  onlyReads: false,
  call: null,
} as const

export default defineToolkit({
  id: "review",
  name: "Review",
  settings: [],
  secrets: [],
  tools: { work, post },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})
