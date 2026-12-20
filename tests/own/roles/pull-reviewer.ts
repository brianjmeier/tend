import { defineRole } from "tend";

export default defineRole({
  id: "pull-reviewer",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "pulls.reviews",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
});
