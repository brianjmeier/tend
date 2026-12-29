import { defineRole } from "tend";

import { SKILLS } from "./skills";

export default defineRole({
  id: "agent",
  tools: [
    "pr.view",
    "pr.diff",
    "messages.mail",
    "messages.fyi",
    "messages.unfyi",
    "messages.show",
    "messages.withdraw",
    "tendy.standing",
  ],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-6",
  offeredFirst: false,
});
