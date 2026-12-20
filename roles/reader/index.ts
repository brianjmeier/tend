import { defineRole } from "tend";

import { SKILLS } from "./skills";

export default defineRole({
  id: "reader",
  tools: ["reading.waiting", "reading.answer"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "folder" },
  programTools: "none",
  palette: "role-3",
  offeredFirst: false,
});
