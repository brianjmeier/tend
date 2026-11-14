import { defineRole, outcomeOf } from "tend"

import { tally } from "./fixture-tool"

export default defineRole({
  id: "counter",
  runs: "program",
  tools: ["tally.add", "tally.read", "tally.last", "tally.hold"],
  rules: [
    {
      id: "count-starts",
      says: "Counts each time its wearer starts.",
      wakesOn: ["started"],
      run: async (tend) => {
        const counted = await tally.add(tend, "starts")
        return counted.kind === "value" ? { kind: "settled" } : outcomeOf(counted)
      },
    },
    {
      id: "wait-for-tally",
      says: "Waits for the person to open the tally when mail arrives.",
      wakesOn: ["mail"],
      run: async (tend) => {
        const held = await tally.hold(tend)
        return held.kind === "value" ? { kind: "settled" } : outcomeOf(held)
      },
    },
  ],
  skills: [{ name: "counting", body: "Count with `tally.add` and read a count with `tally.read`." }],
  settings: [{ id: "counter.greeting", label: "What it says when it starts", default: "hello", control: { kind: "text" } }],
  secrets: [{ id: "counter.token", label: "The token it signs its counts with" }],
  template: "agent",
  helpers: ["counter"],
})
