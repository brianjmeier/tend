import { defineRole } from "tend";

export default defineRole({
  id: "safety-reviewer",
  tools: { only: ["safety-review.verdict"] },
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
});
