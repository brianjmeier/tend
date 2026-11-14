import { defineRole, outcomeOf, type Ask, type AskId, type CheckId, type Hand } from "tend"

export const LET_THROUGH = "Let it through"
export const KEEP_OUT = "Keep it out"

const ASK_FOR_A_DAY_MS = 86_400_000

const askerOf = (who: Hand): Ask["from"] | null => {
  if (who.kind === "tendy") return { kind: "tendy", tendy: who.tendy }
  if (who.kind === "session") return { kind: "session", session: who.session }
  return null
}

export default defineRole({
  id: "judge",
  runs: "code",
  tools: ["safety.verdict"],
  rules: [
    {
      id: "writes-ask-the-person",
      says: "Lets through every call that only reads; asks the person about a call that puts something on the shelf.",
      wakesOn: ["judge"],
      run: async (tend, event) => {
        if (event.kind !== "judge") return { kind: "settled" }
        const { call } = event
        const reads = call.gated.kind === "tool" && call.gated.call !== "shelf.put"
        if (reads) return outcomeOf(await tend.verdict(call.check, { kind: "allow", reason: "it does not put anything on the shelf", words: null }))
        const from = askerOf(tend.caller.who)
        if (from === null) return outcomeOf(await tend.verdict(call.check, { kind: "refuse", reason: "nobody to ask on the judge's behalf" }))
        const id = tend.world.ids.mint() as AskId
        const now = tend.world.clock.now()
        await tend.store.put(`ask:${id}`, call.check)
        return outcomeOf(
          await tend.ask({
            id,
            from,
            context: "A Tendy wants to put something on the shelf.",
            questions: [
              {
                question: "Let it put this on the shelf?",
                options: [
                  { label: LET_THROUGH, consequence: "The call runs.", lean: false, whole: null },
                  { label: KEEP_OUT, consequence: "The call is refused.", lean: false, whole: null },
                ],
              },
            ],
            wait: { kind: "blocks" },
            raisedAt: new Date(now).toISOString(),
            answerBy: new Date(now + ASK_FOR_A_DAY_MS).toISOString(),
            field: { kind: "choice" },
          }),
        )
      },
    },
    {
      id: "answer-settles-the-call",
      says: "Settles the asked-about call the way the person answered.",
      wakesOn: ["answered"],
      run: async (tend, event) => {
        if (event.kind !== "answered") return { kind: "settled" }
        const check = await tend.store.get(`ask:${event.answered.ask}`)
        if (typeof check !== "string") return { kind: "settled" }
        const settle =
          event.answered.values[0] === LET_THROUGH
            ? { kind: "allow" as const, reason: "the person let it through", words: null }
            : { kind: "refuse" as const, reason: "the person kept it out" }
        return outcomeOf(await tend.verdict(check as CheckId, settle))
      },
    },
  ],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
})
