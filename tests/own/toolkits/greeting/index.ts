import { defineToolkit, done, own } from "tend"

import { greetingFor } from "./words"

export default defineToolkit({
  id: "greeting",
  name: "Greeting",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    greet: { says: "Greets someone by name.", input: { name: "string" }, onlyReads: true, call: async (_tend, input) => done("greeting", greetingFor(input.name)) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {
    desk: [
      { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
      { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
      { id: "holds", title: "Held here", component: "holds", source: own("garden.holds") },
    ],
    note: [{ id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") }],
    wide: [
      { id: "note", title: null, component: "greeting.note" },
      { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
    ],
    tall: [
      { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
      { id: "note", title: "Asked of you", component: "greeting.note" },
    ],
  },
  results: [],
  ended: async () => {},
})
