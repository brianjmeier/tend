import { defineRole } from "tend"

export default defineRole({
  id: "builder",
  tools: ["crew.start", "crew.mail", "crew.takeRole", "shelf.peek", "shelf.put"],
  listens: [],
  supervises: [],
  skills: [{ name: "building", description: "How a Builder works. Read it before you start.", body: "Build what the brief asks, then start a `reviewer` with `crew.start` and mail it with `crew.mail`." }],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: ["reviewer"],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
