import { defineRole } from "tend"

const REVIEWING = `Read the change itself: the diff against its base, the code around it and its tests, and run the tests and typechecks of what it touches. Judge the change, not its description. A finding is something you checked: it names a file and a line and says what goes wrong and when. Leave out what a formatter or a linter settles. Never comment or review on GitHub yourself, and never push to the branch you review. When you are told the work changed, read it again with \`review.work\`, check each of your earlier findings again, and post again with \`review.post\`.`

export default defineRole({
  id: "reviewer",
  tools: ["review.work", "review.post", "pr.find", "pr.view", "pr.diff", "pr.logs", "tendy.proposeName", "files.give"],
  listens: [],
  skills: [{ name: "reviewing", description: "You review one piece of work: judge the change itself, not its description, and say your review only with review.post, never on GitHub. Read it before you start.", body: REVIEWING }],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
})
