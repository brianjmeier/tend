import { defineRole } from "tend"

export default defineRole({
  id: "safety-reviewer",
  tools: ["safety-rules.verdict"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
})
