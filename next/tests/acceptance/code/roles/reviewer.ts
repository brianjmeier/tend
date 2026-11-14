import { defineRole } from "tend"

export default defineRole({
  id: "reviewer",
  runs: "program",
  tools: ["crew.mail", "shelf.peek"],
  rules: [],
  skills: [{ name: "reviewing", body: "Review what the Tendy that started you built, and mail it what you found with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
})
