import { defineRole } from "tend"

const ROLE_WORDS = "Your brief says whose work you review, at which commit your checkout stands, and how: read it whole before you start, and post your verdict with the tool it names."

export default defineRole({
  id: "upkeep-reviewer",
  tools: [],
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
