import { defineRole } from "tend"

const REVIEWING = `Read the change itself: the diff against its base, the code around it and its tests, and run the tests and typechecks of what it touches. Judge the change, not its description. A finding is something you checked: it names a file and a line and says what goes wrong and when. Leave out what a formatter or a linter settles. Post your review with \`review.post\`: it answers whoever handed you the work. \`pr.review\` writes a review on GitHub for everyone, and is only for a pull request you were asked to review there. Never comment on GitHub otherwise, and never push to the branch you review. When you are told the work changed, read it again with \`review.work\`, check each of your earlier findings again, and post again with \`review.post\`.`

export default defineRole({
  id: "reviewer",
  tools: ["review.work", "review.post", "pr.find", "pr.view", "pr.diff", "pr.logs", "pr.review", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "board.note", "board.erase"],
  listens: [],
  skills: [{ name: "role", description: "You are a Reviewer of one piece of work: judge the change itself, not its description, and post your review with review.post.", body: `You are a Reviewer. ${REVIEWING}\n\nWhen a test, a seed or a run needs a database, read what \`databases.lease\` says first, and do as it says.` }],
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
