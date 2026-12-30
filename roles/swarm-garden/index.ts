import { defineRole } from "tend";

import { SKILLS } from "./skills";

export default defineRole({
  id: "swarm-garden",
  tools: [
    "messages.mail",
    "messages.fyi",
    "messages.unfyi",
    "messages.ask",
    "messages.revise",
    "messages.show",
    "messages.withdraw",
    "tendy.standing",
  ],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "swarm.desk",
  helpers: [],
  carries: ["board", "swarm"],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-3",
  offeredFirst: false,
});
