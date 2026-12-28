import { defineRole } from "tend";

export default defineRole({
  id: "safety-reviewer",
  tools: { only: ["safety-rules.verdict"] },
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-5",
  offeredFirst: false,
});
