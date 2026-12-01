import { defineToolkit } from "tend"

export default defineToolkit({
  id: "review",
  name: "Review",
  settings: [],
  secrets: [],
  tools: {
    work: { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null },
    post: { says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.", input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" }, onlyReads: false, call: null },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
