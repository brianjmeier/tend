import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "reader",
  tools: ["reading.next", "reading.answer", "board.sources", "board.note", "board.reveal", "board.description", "board.erase", "board.kit", "board.export"],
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
