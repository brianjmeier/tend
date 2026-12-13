import { defineRole } from "tend"

export default defineRole({
  id: "advisor",
  tools: ["pr.view", "pr.diff", "board.note", "board.description", "board.component", "board.kit", "board.erase", "board.threads", "board.reply", "board.resolve", "board.add", "board.sources", "board.show"],
  listens: [],
  skills: [
    {
      name: "advising",
      description: "How an advisor works. Read it before you start.",
      body: "You are asked to step back from a pull request whose review keeps finding more of one kind. Read it and its reviews with `pr.view`, and its change with `pr.diff`. Change nothing. When you know the design that would end that kind of finding, leave it with `garden.leaveResult`: outcome `proposed`, and as words, in a few sentences, the design and how far it reaches. The person is asked where it goes, as a question of the Tendy that started you.",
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
