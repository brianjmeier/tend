import { defineTool, doneAll } from "tend"

import { heldByCaller, leave, leaveFor, offHere, take, worktreeOn } from "../holder"
import { LEAVE_SAYS } from "../left"
import { answered, PR, refOf } from "./answers"

export const TAKE_SAYS = "Hold a pull request, so its debts are yours to hear: you may hold any number, and it is refused while another Tendy holds it, naming that Tendy. When your worktree is of its repository, taking it puts your worktree on its branch, so you commit there and push that branch with push.push; when it is not, the answer says so in stays, and your worktree stays where it was. Your worktree stands on one branch at a time: to work on another pull request you hold, take it again. One left alone is taken up again, though never by the Tendy that held it when it was left."

export const LEAVE_FOR_SAYS = "Leaves a pull request alone on this machine for the Tendy named in by, as pr.leave does; pr.leave runs it on the machines its Tendies one level down run on."

export const OFF_HERE_SAYS = "Puts a Tendy's worktree on this machine back on its own branch when it stands on the branch named; leaving says whether that branch landed. pr.leave runs it on the machine the holder runs on."

export const HELD_SAYS = "The pull requests you hold, any number of them, and in worktreeOn the one your worktree stands on: what each owes is told to you, and nobody else may take it while you live."

export const holdingTools = {
  take: defineTool({ says: TAKE_SAYS, input: PR, onlyReads: false, call: async (tend, input) => answered(await take(tend, refOf(input))) }),
  leave: defineTool({ says: LEAVE_SAYS, input: { ...PR, why: "string" }, onlyReads: false, call: async (tend, input) => answered(await leave(tend, refOf(input), input.why)) }),
  held: defineTool({ says: HELD_SAYS, input: {}, onlyReads: true, call: async (tend) => doneAll({ held: (await heldByCaller(tend)).map((one) => ({ owner: one.owner, repo: one.repo, number: one.number, link: one.link })), worktreeOn: await worktreeOn(tend) }) }),
  leaveFor: defineTool({ says: LEAVE_FOR_SAYS, input: { ...PR, why: "string", by: "string" }, onlyReads: false, call: async (tend, input) => answered(await leaveFor(tend, refOf(input), input.why, input.by)) }),
  offHere: defineTool({ says: OFF_HERE_SAYS, input: { tendy: "string", branch: "string", leaving: "string" }, onlyReads: false, call: async (tend, input) => offHere(tend, input.tendy, input.branch, input.leaving) }),
}
