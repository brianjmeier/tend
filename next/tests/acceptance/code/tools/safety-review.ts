import { defineTool, done, getTendy, refused, sleep, text, valueOf, type Answer, type Json, type Settle, type Tend, type TendyId } from "tend"

const WAIT_MS = 40_000
const POLL_MS = 250
const CHECK = "check."

const BRIEF = 'You review the calls the rules leave open. Each reaches you as mail from Tend. Answer each once with `safety-review.verdict` { check, verdict, reason }: verdict is "allow" or "refuse".'

type Held = { readonly check: string; readonly verdict: Settle | null }

type Fields = { readonly [field: string]: Json }

const fieldsOf = (value: Json | null | undefined): Fields | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null)

const settleOf = (value: Json | undefined): Settle | null => {
  const fields = fieldsOf(value)
  const reason = fields?.reason
  if (fields === null || typeof reason !== "string") return null
  if (fields.kind === "refuse") return { kind: "refuse", reason }
  return fields.kind === "allow" ? { kind: "allow", reason, words: null } : null
}

const heldOf = (value: Json | null): Held | null => {
  const fields = fieldsOf(value)
  if (fields === null || typeof fields.check !== "string") return null
  return { check: fields.check, verdict: settleOf(fields.verdict) }
}

const heldJson = (held: Held): Json => ({ check: held.check, verdict: held.verdict as Json })

const settled = (settle: Settle): Answer => done("settle", settle as Json)

const refusing = (reason: string): Answer => settled({ kind: "refuse", reason })

const checkWords = (check: string, call: string, input: string): string => [`A call for you to judge. The check's id: ${check}`, `The call: ${call}`, `Its input: ${input}`].join("\n")

const waited = async (tend: Tend, check: string, reviewer: TendyId, until: number): Promise<Answer> => {
  const clock = tend.world.clock
  while (clock.now() < until) {
    const held = heldOf(await tend.store.get(`${CHECK}${reviewer}`))
    if (held !== null && held.check === check && held.verdict !== null) return settled(held.verdict)
    if (getTendy(tend.roster(), reviewer) === null) return refusing("Its reviewer left before it answered, so the call is refused.")
    await sleep(clock, POLL_MS, tend.signal)
  }
  return refusing(`Its reviewer did not answer within ${WAIT_MS / 1000} s, so the call is refused.`)
}

const review = async (tend: Tend, input: { readonly check: string; readonly call: string; readonly input: string; readonly helper: string }): Promise<Answer> => {
  if (tend.caller.kind !== "supervisor") return refused("denied", "safety-review.review is a supervisor's own")
  const until = tend.world.clock.now() + WAIT_MS
  const started = valueOf(await tend.startOnce("reviewer", input.helper, BRIEF, "inside"), "started", text)
  if (started.kind !== "value") return refusing(`No reviewer could be started, so the call is refused: ${started.kind === "refused" ? started.refusal.why : started.condition.waitsFor}`)
  const reviewer = started.value as TendyId
  const key = `${CHECK}${reviewer}`
  await tend.store.put(key, heldJson({ check: input.check, verdict: null }))
  try {
    const mailed = await tend.mail(reviewer, checkWords(input.check, input.call, input.input))
    if (mailed.kind === "refused") return refusing(`The check did not reach its reviewer, so the call is refused: ${mailed.refusal.why}`)
    return await waited(tend, input.check, reviewer, until)
  } finally {
    await tend.store.update(key, (now) => (heldOf(now)?.check === input.check ? null : now))
  }
}

const verdict = async (tend: Tend, input: { readonly check: string; readonly verdict: "allow" | "refuse"; readonly reason: string }): Promise<Answer> => {
  const who = tend.caller.who
  const key = `${CHECK}${who.kind === "tendy" ? who.tendy : ""}`
  if (input.reason.trim() === "") return refused("invalid", "a verdict says why, in reason")
  const settle: Settle = input.verdict === "allow" ? { kind: "allow", reason: input.reason, words: null } : { kind: "refuse", reason: input.reason }
  const outcome = { kept: false }
  await tend.store.update(key, (now) => {
    const held = heldOf(now)
    if (who.kind !== "tendy" || held === null || held.check !== input.check || held.verdict !== null) return now
    outcome.kept = true
    return heldJson({ check: held.check, verdict: settle })
  })
  return outcome.kept ? done("kept", input.check) : refused({ kind: "unknown", closest: [] }, `no check ${input.check} waits for your verdict`)
}

export default defineTool({
  id: "safety-review",
  settings: [],
  secrets: [],
  actions: {
    review: {
      says: "A supervisor's own: hands a call its rules leave open to its reviewer, as mail from Tend, and waits for the verdict.",
      input: { check: "string", call: "string", input: "string", helper: "string" },
      onlyReads: false,
      call: (tend, input) => review(tend, input),
    },
    verdict: {
      says: 'Your answer to one check, once: verdict "allow" or "refuse", and a short reason.',
      input: { check: "string", verdict: { type: "string", enum: ["allow", "refuse"] }, reason: "string" },
      onlyReads: false,
      call: (tend, input) => verdict(tend, input),
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
