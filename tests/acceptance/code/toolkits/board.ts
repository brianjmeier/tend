import { defineToolkit, own } from "tend"

export default defineToolkit({
  id: "board",
  name: "Board",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {
    home: [
      { id: "gardens", title: "Gardens", area: { column: 1, row: 1, columns: 3, rows: 1 }, component: "gardens", source: own("garden.tendies") },
      { id: "asks", title: "Needs you", area: { column: 4, row: 1, columns: 9, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    ],
    garden: [
      { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 2 }, component: "canvas", source: own("garden.canvas") },
      { id: "asks", title: "Needs you", area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
    ],
  },
  ended: async () => {},
})
