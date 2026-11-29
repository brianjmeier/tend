import { defineRole } from "tend"

export default defineRole({
  id: "advisor",
  tools: ["pr.view", "pr.diff"],
  listens: [],
  skills: [
    {
      name: "advising",
      description: "How an advisor works. Read it before you start.",
      body: "You are asked to step back from a pull request whose review keeps finding more of one kind. Read it and its reviews with `pr.view`, and its change with `pr.diff`. Change nothing. Propose, in a few sentences, the design that would end that kind of finding, and how far it reaches.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-6",
  offeredFirst: false,
})
