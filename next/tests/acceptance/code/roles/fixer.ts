import { defineRole } from "tend"

export default defineRole({
  id: "fixer",
  tools: ["crew.mail", "shelf.peek", "shelf.count"],
  listens: [],
  supervises: [],
  skills: [{ name: "fixing", body: "Fix what the review found, then mail the reviewer with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: ["reviewer"],
  supervisedBy: [],
})
