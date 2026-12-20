import { defineRole } from "tend";

export default defineRole({
  id: "builder",
  tools: [
    "crew.start",
    "crew.mail",
    "crew.takeRole",
    "files.give",
    "shelf.peek",
    "shelf.put",
  ],
  listens: [],
  skills: [
    {
      name: "building",
      description: "How a Builder works. Read it before you start.",
      body: "Build what the brief asks, then start a `reviewer` with `crew.start` and mail it with `crew.mail`.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["reviewer"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: true,
});
