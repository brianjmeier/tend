import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "scribe",
  tools: ["follow-ups.next", "follow-ups.write"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "none",
  palette: "role-3",
  offeredFirst: false,
})
