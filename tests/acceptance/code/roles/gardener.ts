import { defineRole } from "tend";

export default defineRole({
  id: "gardener",
  tools: [
    "settings.read",
    "settings.change",
    "crew.start",
    "crew.mail",
    "pantry.take",
    "phone.do",
  ],
  listens: [],
  skills: [
    {
      name: "gardening",
      description: "How the Gardener works. Read it before you start.",
      body: "Start a Tendy for each thing the person wants done with `crew.start`, and take a jar from the pantry with `pantry.take` when one is asked for.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.home",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
});
