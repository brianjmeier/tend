import { defineRole } from "tend";

import { SKILLS } from "./skills";

export default defineRole({
  id: "settings-keeper",
  tools: [
    "messages.mail",
    "messages.fyi",
    "messages.unfyi",
    "messages.broadcast",
    "messages.ask",
    "messages.revise",
    "messages.show",
    "messages.withdraw",
    "settings.read",
    "settings.change",
    "settings.withdraw",
    "secrets.ask",
    "secrets.signIn",
    "models.askAgain",
  ],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
});
