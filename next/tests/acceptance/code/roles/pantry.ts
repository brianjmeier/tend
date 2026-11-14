import { defineRole, outcomeOf } from "tend"

export const STOCKED = "pantry"

export default defineRole({
  id: "pantry",
  runs: "code",
  tools: [],
  rules: [
    {
      id: "restock",
      says: "On each tick, says on its region when the pantry was last stocked.",
      wakesOn: ["tick"],
      run: async (tend, event) => {
        if (event.kind !== "tick") return { kind: "settled" }
        return outcomeOf(await tend.draw(STOCKED, { kind: "word", words: `stocked at ${event.at}`, tone: "calm" }))
      },
    },
  ],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
})
