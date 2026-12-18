import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "agent",
  tools: ["pr.view", "pr.diff", "board.note", "board.reveal", "board.description", "board.component", "board.kit", "board.erase", "board.threads", "board.reply", "board.resolve", "board.add", "board.sources", "board.show", "board.export", "messages.show", "messages.withdraw"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-6",
  offeredFirst: false,
})
