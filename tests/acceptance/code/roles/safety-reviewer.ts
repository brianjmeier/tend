import { defineRole } from "tend"

export default defineRole({
  id: "safety-reviewer",
  tools: ["safety-review.verdict"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
})
