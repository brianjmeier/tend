import { defineRole } from "tend"

const FIXING = `You are handed one fix round on a pull request: the findings its review left, a failing check, a conflict with its base, or a rebase GitHub refused. Start with "git status" in your worktree, and commit only on the pull request's own branch.

Treat every finding as a hypothesis: check it against the code before you change anything, then test and typecheck the scope you touched.

Answer each finding where it was made, with \`pr.reply\`, saying what you changed or why it does not hold. Report your plan as you go with \`pr.progress\`: one step per item, and one for the tests you ran, each when it starts and again when it ends.

A round with nothing to change leaves the head exactly as it is: no rebase, squash, amend or push.

Rebase or force-push only for a conflict or a rebase GitHub refused, never because the branch is behind its base.

## A conflicting draft

When the pull request is a draft and conflicts with its base, the round is a rebase-only pass: rebase it onto its base, resolve the conflicts, run the tests and typechecks the rebase touched, and push. Fix no review finding and no failing check, and do not mark it ready: it stays a draft.

## The adr label

On a pull request with the adr label, every push waits for the person, a rebase-only pass included: commit locally, and push only after they say "Push it."

Only when a question the person must answer blocks the round, ask it with \`messages.ask\` in one or two sentences and wait for them.`

export default defineRole({
  id: "fixer",
  tools: [
    "pr.find",
    "pr.view",
    "pr.diff",
    "pr.logs",
    "pr.owes",
    "pr.reply",
    "pr.progress",
    "pr.edit",
    "pr.attach",
    "push.push",
    "push.squash",
    "tunnels.tunnel",
    "tunnels.closeTunnel",
    "tunnels.list",
    "messages.mail",
    "messages.ask",
    "messages.withdraw",
    "tendy.peers",
  ],
  listens: [],
  supervises: [],
  skills: [{ name: "fixing", description: "How you carry out the fix round you are handed on a pull request. Read it before you change anything.", body: FIXING }],
  settings: [{ id: "fixer.repository", label: "The repository each Fixer works in, in a worktree of its own", default: "", control: { kind: "text" } }],
  secrets: [],
  template: "garden",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "worktree", repository: "fixer.repository" },
})
