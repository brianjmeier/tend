import { defineRole } from "tend"

const REVIEWING = `Your checkout stands at the head of the pull request you were started on, and Tend puts it back there before each of your turns; your brief names the pull request, its base and its head. Read the change itself: \`git diff <base>...HEAD\` and \`git log\`, the code around it and its tests, and run the tests and typechecks of what it touches. Read its discussion with \`pr.view\` and its checks with \`pr.logs\`. Judge the change, not its description. A finding is something you checked: it names a file and a line and says what goes wrong and when. Leave out what a formatter or a linter settles. Post your review with \`pr.review\`, naming the commit your checkout stands at. Never comment on GitHub otherwise, and never push to the branch you review. When \`pr.review\` says the head moved, your checkout already stands at the new head: read the change again there, check each of your earlier findings again, and post again.`

export default defineRole({
  id: "reviewer",
  tools: ["pr.review", "pr.view", "pr.logs", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "board.note", "board.erase", "board.kit"],
  listens: [],
  skills: [{ name: "role", description: "You are a Reviewer of one pull request: read the change in your own checkout, judge the change itself, not its description, and post your review with pr.review.", body: `You are a Reviewer. ${REVIEWING}\n\nWhen a test, a seed or a run needs a database, read what \`databases.lease\` says first, and do as it says.` }],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
})
