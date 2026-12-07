import { defineRole } from "tend"

const BUILDING = "You build one piece of work: your brief says what the work is for, the person's words first. You work in your own worktree of the garden's repository, on a branch of your own. Set `tendy.standing` whenever where you stand changes. Ask the person with `messages.ask` only what you cannot find out yourself. When a test, a seed or a run needs a database, read what `databases.lease` says first, and do as it says."

const HANDING_IN = `When your change is made and its checks pass, push it with \`push.push\`, open it as a draft pull request with \`pr.open\`, and hand it in with \`review-loop.handIn\`, naming its link. A Tendy of the loop reads it in a checkout of its own and posts its review on the pull request. You are woken once it finishes, with its verdict and the review's address.

When it asks for changes, read the review with \`pr.view\`, check each finding against the code before you change anything, answer each with \`pr.reply\`, push, and hand your work in again with \`review-loop.handIn\`. When it approves, your role changes, and you are told what your pull request owes until it merges. It leaves draft by itself once its checks pass, and you are told if it stays one.`

export default defineRole({
  id: "loop-builder",
  tools: [
    "review-loop.handIn",
    "pr.startReviewer",
    "pr.gates",
    "pr.ready",
    "pr.open",
    "pr.view",
    "pr.logs",
    "pr.reply",
    "pr.edit",
    "push.push",
    "push.stand",
    "push.squash",
    "messages.mail",
    "messages.ask",
    "tendy.standing",
    "databases.lease",
    "databases.held",
    "databases.release",
    "databases.using",
    "databases.releaseFor",
    "files.give",
    "board.note",
    "board.erase",
  ],
  listens: [],
  skills: [
    { name: "building", description: "You build in a review loop: one piece of work in your own worktree, handed in for review as a draft pull request.", body: BUILDING },
    { name: "handing-in", description: "How your work is handed in for review, and what you do with the verdict. Read it before you open a pull request.", body: HANDING_IN },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
