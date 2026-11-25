import { defineToolkit, done, isRecord, refused, type Tend, type TendyId } from "tend"

import { approvalCard } from "./card"

export const ONLY_THE_PERSON = "only the person approves, with their own press: put the press up on your board with `approval.ask`, saying what is to be approved, and the person presses it"

export const ASKED = "The person sees what you asked them to approve, with a press that approves it. When they press it you are told; until then nothing is approved."

const quoted = (words: string): string => words.split("\n").map((line) => `> ${line}`).join("\n")

export const approvedLetter = (what: string): string => `The person approved this, with their own press:\n\n${quoted(what)}`

export const approvedOn = async (tend: Tend, tendy: TendyId, what: string): Promise<boolean> => {
  const told = await tend.told(tendy)
  if (told.kind === "refused") return false
  return told.told.pressed.some(({ pressed, ended }) => ended.kind === "ran" && pressed.tool === "approval.approve" && isRecord(pressed.input) && pressed.input["what"] === what)
}

export default defineToolkit({
  id: "approval",
  name: "Approval",
  settings: [],
  secrets: [],
  tools: {
    approve: {
      says: "Approves what it is given, for the person alone: an agent puts it up as a press with approval.ask.",
      input: { what: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        if (tend.caller.kind !== "person") return refused("denied", ONLY_THE_PERSON)
        const told = await tend.mail(tend.caller.garden, approvedLetter(input.what))
        return told.kind === "refused" ? told : done("approved", input.what)
      },
    },
    ask: {
      says: "Puts up what is to be approved in a region of your board, with a press only the person can press. You are told when they approve it.",
      input: { region: "string", what: { type: "string", description: "What the person approves, in markdown: the whole of it, as it will be carried out." } },
      onlyReads: false,
      call: async (tend, input) => {
        const drawn = await tend.draw(input.region, approvalCard(input.what))
        return drawn.kind === "done" ? done("asked", ASKED) : drawn
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})
