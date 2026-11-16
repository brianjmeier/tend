import { defineRole } from "tend"

export default defineRole({
  id: "safety-reviewer",
  tools: ["safety-review.verdict"],
  listens: [],
  supervises: [],
  skills: [],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
