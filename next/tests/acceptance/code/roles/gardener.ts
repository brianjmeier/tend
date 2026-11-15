import { defineRole } from "tend"

export default defineRole({
  id: "gardener",
  tools: ["crew.start", "crew.mail", "pantry.take"],
  listens: [],
  supervises: [],
  skills: [{ name: "gardening", description: "How the Gardener works. Read it before you start.", body: "Start a Tendy for each thing the person wants done with `crew.start`, and take a jar from the pantry with `pantry.take` when one is asked for." }],
  settings: [],
  secrets: [],
  template: "home",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
