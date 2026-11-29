import { defineRole } from "tend"

export default defineRole({
  id: "planner",
  tools: ["approval.ask"],
  listens: [],
  skills: [{ name: "planning", description: "How a planner works. Read it before you start.", body: "Write a plan for the brief: what is made, and the tickets it is made in, each a brief that one Tendy can build from alone." }],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-3",
  offeredFirst: false,
})
