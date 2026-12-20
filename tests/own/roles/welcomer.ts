import { defineRole } from "tend";

export default defineRole({
  id: "welcomer",
  tools: ["greeting.greet"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "greeting.desk",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-5",
  offeredFirst: false,
});
