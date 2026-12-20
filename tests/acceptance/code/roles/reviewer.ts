import { defineRole } from "tend";

export default defineRole({
  id: "reviewer",
  tools: ["crew.mail", "shelf.peek"],
  listens: [],
  skills: [
    {
      name: "reviewing",
      description: "How a Reviewer works. Read it before you start.",
      body: "Review what the Tendy that started you built, and mail it what you found with `crew.mail`.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-3",
  offeredFirst: false,
});
