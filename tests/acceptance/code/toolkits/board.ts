import { BOARD_COMPONENTS, defineToolkit } from "tend"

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
  components: BOARD_COMPONENTS,
  ended: async () => {},
})
