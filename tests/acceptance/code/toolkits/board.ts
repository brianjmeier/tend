import { BOARD_COMPONENTS, defineToolkit } from "tend";

export default defineToolkit({
  id: "board",
  name: "Board",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    describe: {
      says: "Writes your garden's description, merged by statement name.",
      input: { statements: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.describe(input.statements),
    },
    description: {
      says: "Answers your garden's description as it is kept now.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => tend.description(),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: BOARD_COMPONENTS,
  results: [],
  ended: async () => {},
});
