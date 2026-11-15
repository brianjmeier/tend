import { defineRole } from "tend"

export default defineRole({
  id: "builder",
  tools: ["crew.start", "crew.mail", "shelf.peek", "shelf.put"],
  listens: [],
  supervises: [],
  skills: [{ name: "building", body: "Build what the brief asks, then start a `reviewer` with `crew.start` and mail it with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: ["reviewer"],
  supervisedBy: [],
})
