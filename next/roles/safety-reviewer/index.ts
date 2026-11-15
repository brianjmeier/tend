import { defineRole } from "tend"

export default defineRole({
  id: "safety-reviewer",
  tools: ["safety-rules.verdict"],
  listens: [],
  supervises: [],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
