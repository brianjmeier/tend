import { defineRole, refusesNothing } from "tend"

const REVIEWING = `You review one piece of work and say whether it is ready. Read what you are handed with \`review.work\`: what its author says it does, and where the change is. Then read the change itself: the diff against its base, the code around it and its tests. Run the tests and typechecks of the scope it touches, in your own worktree.

Judge the change, not its description. Every finding names a file and a line and says what goes wrong and when. A finding is something you checked, not something you suspect. Leave out what a formatter or a linter settles.

Your review is said only with \`review.post\`: never comment or review on GitHub yourself, and never push to the branch you review.

When you are done, post your review with \`review.post\`. Its verdict is \`approve\` when nothing must change before the work merges, and \`ask for changes\` otherwise. Its words name the commit you reviewed and then your findings, one per line, the most serious first; with \`approve\`, what you checked.

When you are told the work changed, read it again with \`review.work\`, review what changed since the commit you last reviewed, check each of your earlier findings, and post again.`

export default defineRole({
  id: "reviewer",
  tools: ["review.work", "review.post", "pr.find", "pr.view", "pr.diff", "pr.logs", "tendy.proposeName", "files.give"],
  listens: [],
  skills: [{ name: "reviewing", description: "How you review a piece of work and post your review. Read it before you start.", body: REVIEWING }],
  settings: [{ id: "reviewer.repository", label: "The repository each Reviewer works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree", repository: "reviewer.repository" },
  programTools: "all",
})
