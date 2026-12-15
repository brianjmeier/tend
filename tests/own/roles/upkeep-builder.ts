import { defineRole } from "tend"

const ROLE_WORDS = "Your brief says which ticket you build and how: read it whole before you start."

const HOLDING = "When you cannot go on building your ticket, hold it with the tool your brief names, and a reason that says what the spec lacks or gets wrong."

export default defineRole({
  id: "upkeep-builder",
  tools: ["push.push"],
  listens: [],
  skills: [
    { name: "building-a-ticket", description: "How you build a ticket of Tend's backlog. Read it before you start.", body: ROLE_WORDS },
    { name: "building", description: "What you do when you cannot go on building your ticket. Read it before you start.", body: HOLDING },
  ],
  settings: [],
  secrets: [],
  board: "board.blank",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-3",
  offeredFirst: false,
})
