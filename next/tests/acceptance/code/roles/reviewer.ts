import { defineRole } from "tend"

export default defineRole({
  id: "reviewer",
  tools: ["crew.mail", "shelf.peek"],
  listens: [],
  supervises: [],
  skills: [{ name: "reviewing", description: "How a Reviewer works. Read it before you start.", body: "Review what the Tendy that started you built, and mail it what you found with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
