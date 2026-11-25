import { defineToolkit } from "tend"

export default defineToolkit({
  id: "review",
  name: "Review",
  settings: [],
  secrets: [],
  tools: {
    work: { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null },
    post: { says: "Posts your review of the work you were handed: the verdict, approve or ask for changes, and your words.", input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" }, onlyReads: false, call: null },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})
