import { defineRole } from "tend";

export default defineRole({
  id: "pull-fixer",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "pulls.fixes",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});
