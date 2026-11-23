import { defineToolkit, done } from "tend"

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
  ended: async () => {},
})
