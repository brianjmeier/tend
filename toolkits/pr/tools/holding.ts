import { defineTool, doneAll } from "tend"

import { heldByCaller, take } from "../holder"
import { answered, PR, refOf } from "./answers"

export const TAKE_SAYS = "Hold a pull request you did not open, so its debts are yours to hear: refused while another Tendy holds it, naming that Tendy."

export const HELD_SAYS = "The pull requests you hold: what each owes is told to you, and nobody else may take it while you live."

export const holdingTools = {
  take: defineTool({ says: TAKE_SAYS, input: PR, onlyReads: false, call: async (tend, input) => answered(await take(tend, refOf(input))) }),
  held: defineTool({ says: HELD_SAYS, input: {}, onlyReads: true, call: async (tend) => doneAll({ held: (await heldByCaller(tend)).map((one) => ({ owner: one.owner, repo: one.repo, number: one.number, link: one.link })) }) }),
}
