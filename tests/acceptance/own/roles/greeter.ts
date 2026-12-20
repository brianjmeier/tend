import { defineRole } from "tend";

export default defineRole({
  id: "greeter",
  tools: ["greeting.greet"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});
