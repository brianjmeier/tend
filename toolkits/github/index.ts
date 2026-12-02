import { defineToolkit, doneAll, refused, type Refusing } from "tend"

import { faultWords, isSignInFault, restingOf, type Fault } from "./client"
import { readPulls } from "./pulls"

const refusingOf = (fault: Fault): Refusing => {
  const until = restingOf(fault)
  if (until !== null) return { kind: "resting", until }
  return isSignInFault(fault) ? "invalid" : "unreachable"
}

export default defineToolkit({
  id: "github",
  name: "GitHub",
  settings: [],
  secrets: [],
  tools: {
    pulls: {
      says: "Every open pull request of a GitHub repository with its facts (head, base, mergeable, merge queue, auto-merge, CI, reviews): each item is read, with facts, or failed, with why. facts.ci is green, red or running, or null when GitHub shows no checks.",
      input: { owner: "string", repo: "string" },
      onlyReads: true,
      call: async (tend, input) => {
        const pass = await readPulls(tend, input)
        if (pass.kind === "fault") return refused(refusingOf(pass.fault), faultWords(pass.fault))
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
