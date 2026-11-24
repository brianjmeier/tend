import { defineToolkit, done, type Ruling, type Tend } from "tend"

export const HOLD = "merge-hold"

export const HELD = `merges are held in this garden: the person turns ${HOLD} off on the board to let them through`

const heldWords = async (tend: Tend): Promise<string | null> => {
  const read = await tend.call("values.read", { name: HOLD })
  if (read.kind === "refused") return `${HOLD} could not be read, so merges stay held: ${read.refusal.why}`
  if (read.kind === "done" && read.done["setting"] === "off" && read.done["lastSetBy"] === "person") return null
  return HELD
}

export default defineToolkit({
  id: "holds",
  name: "Holds",
  settings: [],
  secrets: [],
  tools: {
    merge: { says: "Merges a pull request, made up for the example.", input: { pr: "number" }, onlyReads: false, call: async (_tend, input) => done("merged", input.pr) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "hold",
        when: async (_tend, call) => (call.gated.kind === "tool" && call.gated.call === "holds.merge" ? true : null),
        then: async (tend): Promise<Ruling> => {
          const held = await heldWords(tend)
          return held === null ? { kind: "allow", reason: `the person set ${HOLD} off`, words: null } : { kind: "refuse", reason: held }
        },
      },
    ],
    helpers: [],
  },
  parts: {},
  components: {},
  ended: async () => {},
})
