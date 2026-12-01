import { defineRole } from "tend"

export default defineRole({
  id: "reader",
  tools: ["pr.unread", "pr.judge", "board.note", "board.unnote"],
  listens: [],
  skills: [],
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
