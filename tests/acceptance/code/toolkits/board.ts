import { BOARD_COMPONENTS, defineToolkit } from "tend"

export default defineToolkit({
  id: "board",
  name: "Board",
  settings: [],
  secrets: [],
  tools: {
    describe: { says: "Writes your garden's description, merged by statement name.", input: { statements: "string" }, onlyReads: false, call: async (tend, input) => tend.describe(input.statements) },
    description: { says: "Answers your garden's description as it is kept now.", input: {}, onlyReads: true, call: async (tend) => tend.description() },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: BOARD_COMPONENTS,
  ended: async () => {},
})
