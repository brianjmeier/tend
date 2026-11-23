import { defineRole } from "tend"

export default defineRole({
  id: "greeter",
  tools: ["greeting.greet"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
})
