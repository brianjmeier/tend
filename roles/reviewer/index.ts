import { defineRole, refusesNothing } from "tend"

import { APPROVED, CHANGES_WANTED } from "./outcomes"

const REVIEWING = `You review one piece of work and say whether it is ready. Read what its author says it does, then the change itself: the diff against its base, the code around it and its tests. Run the tests and typechecks of the scope it touches, in your own worktree.

Judge the change, not its description. Every finding names a file and a line and says what goes wrong and when. A finding is something you checked, not something you suspect. Leave out what a formatter or a linter settles.

This review stays inside Tend: never post, comment or review on GitHub, and never push to the branch you review.

When you are done, leave your result with \`tendy.leaveResult\`. Its outcome is \`${APPROVED}\` when nothing must change before the work merges, and \`${CHANGES_WANTED}\` otherwise. Its words name the commit you reviewed and then your findings, one per line, the most serious first; with \`${APPROVED}\`, what you checked.

When you are told the work changed, review what changed since the commit you last reviewed, check each of your earlier findings, and leave a new result.`

export default defineRole({
  id: "reviewer",
  tools: ["pr.find", "pr.view", "pr.diff", "pr.logs", "tendy.result", "tendy.leaveResult", "tendy.proposeName", "messages.mail", "files.give"],
  listens: [],
  skills: [{ name: "reviewing", description: "How you review a piece of work and leave your result. Read it before you start.", body: REVIEWING }],
  settings: [{ id: "reviewer.repository", label: "The repository each Reviewer works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }],
  secrets: [],
  template: "garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree", repository: "reviewer.repository" },
})
