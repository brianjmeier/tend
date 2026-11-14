import { defineRole } from "tend"

export default defineRole({
  id: "builder",
  runs: "program",
  tools: ["crew.start", "crew.mail", "shelf.peek", "shelf.put"],
  rules: [],
  skills: [{ name: "building", body: "Build what the brief asks, then start a `reviewer` with `crew.start` and mail it with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: ["reviewer"],
})
