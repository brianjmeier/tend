import { defineToolkit, done, own } from "tend"

import { greetingFor } from "./words"

export default defineToolkit({
  id: "greeting",
  name: "Greeting",
  settings: [],
  secrets: [],
  tools: {
    greet: { says: "Greets someone by name.", input: { name: "string" }, onlyReads: true, call: async (_tend, input) => done("greeting", greetingFor(input.name)) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    desk: [
      { id: "asks", title: "Needs you", area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "conversation", title: null, area: { column: 5, row: 1, columns: 8, rows: 2 }, component: "conversation", source: own("garden.conversation") },
      { id: "holds", title: "Held here", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "holds", source: own("garden.holds") },
    ],
    note: [{ id: "asks", title: "Needs you", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "needs-you", source: own("garden.asks") }],
    wide: [
      { id: "note", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "greeting.note" },
      { id: "conversation", title: null, area: { column: 5, row: 1, columns: 8, rows: 1 }, component: "conversation", source: own("garden.conversation") },
    ],
    tall: [
      { id: "conversation", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      { id: "note", title: "Asked of you", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "greeting.note" },
    ],
  },
  ended: async () => {},
})
