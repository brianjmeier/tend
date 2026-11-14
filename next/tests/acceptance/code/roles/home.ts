import { defineRole } from "tend"

export default defineRole({
  id: "home",
  tools: ["crew.start", "crew.mail", "pantry.take"],
  listens: [],
  supervises: [],
  skills: [{ name: "home", body: "Start a Tendy for each thing the person wants done with `crew.start`, and take a jar from the pantry with `pantry.take` when one is asked for." }],
  settings: [],
  secrets: [],
  template: "home",
  helpers: [],
})
