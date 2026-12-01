import { defineToolkit, doneAll, refused } from "tend"

import { faultWords, isSignInFault } from "./client"
import { readPulls } from "./pulls"

export default defineToolkit({
  id: "github",
  name: "GitHub",
  settings: [],
  secrets: [],
  tools: {
    pulls: {
      says: "Every open pull request of a GitHub repository with its facts (head, base, mergeable, merge queue, auto-merge, CI, reviews); one that could not be read comes back as a failed item saying why.",
      input: { owner: "string", repo: "string" },
      onlyReads: true,
      call: async (tend, input) => {
        const pass = await readPulls(tend, input)
        if (pass.kind === "fault") return refused(isSignInFault(pass.fault) ? "invalid" : "unreachable", faultWords(pass.fault))
        return doneAll({ items: pass.value.items, spent: pass.value.spent })
      },
    },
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
