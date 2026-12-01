import { defineTool, doneAll } from "tend"

import { heldByCaller, leave, take } from "../holder"
import { LEAVE_SAYS } from "../left"
import { answered, PR, refOf } from "./answers"

export const TAKE_SAYS = "Hold a pull request you did not open, so its debts are yours to hear: you may hold any number, and it is refused while another Tendy holds it, naming that Tendy. When your worktree is of its repository, taking it puts your worktree on its branch, so you commit there and push that branch with push.push. Your worktree stands on one branch at a time: to work on another pull request you hold, take it again. One left alone is taken up again, though never by the Tendy that held it when it was left."

export const HELD_SAYS = "The pull requests you hold, any number of them: what each owes is told to you, and nobody else may take it while you live."

export const holdingTools = {
  take: defineTool({ says: TAKE_SAYS, input: PR, onlyReads: false, call: async (tend, input) => answered(await take(tend, refOf(input))) }),
  leave: defineTool({ says: LEAVE_SAYS, input: { ...PR, why: "string" }, onlyReads: false, call: async (tend, input) => answered(await leave(tend, refOf(input), input.why)) }),
  held: defineTool({ says: HELD_SAYS, input: {}, onlyReads: true, call: async (tend) => doneAll({ held: (await heldByCaller(tend)).map((one) => ({ owner: one.owner, repo: one.repo, number: one.number, link: one.link })) }) }),
}
