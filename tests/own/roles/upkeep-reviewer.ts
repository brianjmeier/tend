import { defineRole } from "tend"

const ROLE_WORDS = "Your brief says whose work you review, at which commit your checkout stands, and what it is for: read it whole before you start, and leave your review with review.post. When the Builder hands in again, the new work comes to you with your earlier findings: check each of them again at the new head."

export default defineRole({
  id: "upkeep-reviewer",
  tools: ["review.post"],
  listens: [],
  skills: [{ name: "reviewing-a-hand-in", description: "How you review a piece of work handed in on Tend's backlog. Read it before you start.", body: ROLE_WORDS }],
  settings: [],
  secrets: [],
  board: "board.blank",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
})
