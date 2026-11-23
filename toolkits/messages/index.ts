import { ambiguousTendy, closest, defineToolkit, findTendy, refused, seenBy, stampOf, type Answer, type Ask, type AskId, type Tend, type TendyId } from "tend"

const ANSWER_WITHIN_MS = 3_600_000

type OptionInput = { readonly label: string; readonly consequence: string; readonly lean: boolean; readonly whole?: { readonly label: string; readonly consequence: string } }

type WaitInput = { readonly kind: "blocks" | "assumption"; readonly assumption?: string }

const mail = async (tend: Tend, to: string, body: string): Promise<Answer> => {
  if (body.trim() === "") return refused("invalid", "a mail needs a body: say what the Tendy should hear")
  const roster = seenBy(tend.roster(), tend.caller.who)
  const found = findTendy(roster, to)
  if (found !== null) return tend.mail(found.id, body)
  const ambiguous = ambiguousTendy(roster, to)
  if (ambiguous !== null) return refused("invalid", ambiguous)
  if (to.startsWith("t-")) return tend.mail(to as TendyId, body)
  return refused({ kind: "unknown", closest: closest(to, roster.entries.map((entry) => entry.name)) }, `no Tendy is called ${to}`)
}

const waitOf = (wait: WaitInput): Ask["wait"] | null => {
  if (wait.kind === "blocks") return wait.assumption === undefined ? { kind: "blocks" } : null
  return wait.assumption === undefined || wait.assumption.trim() === "" ? null : { kind: "assumption", assumption: wait.assumption }
}

const optionOf = (option: OptionInput) => ({ label: option.label, consequence: option.consequence, lean: option.lean, whole: option.whole === undefined ? null : { ...option.whole } })

const ask = async (tend: Tend, context: string, questions: readonly { readonly question: string; readonly options: readonly OptionInput[] }[], wait: WaitInput): Promise<Answer> => {
  const who = tend.caller.who
  if (who.kind !== "tendy") return refused("denied", "an ask is raised by a Tendy")
  const waiting = waitOf(wait)
  if (waiting === null) return refused("invalid", "wait is blocks with no assumption, or assumption with the assumption you work on meanwhile")
  const raisedAt = tend.world.clock.now()
  return tend.ask({
    id: `ask-${tend.world.ids.mint()}` as AskId,
    from: who.tendy,
    askedBy: "tendy",
    context,
    questions: questions.map((one) => ({ question: one.question, options: one.options.map(optionOf), several: false, ownWords: "none" })),
    wait: waiting,
    raisedAt: stampOf(raisedAt),
    answerBy: stampOf(raisedAt + ANSWER_WITHIN_MS),
    field: { kind: "choice" },
  })
}

const option = {
  type: "object",
  properties: {
    label: "string",
    consequence: "string",
    lean: "boolean",
    whole: { type: "object", optional: true, properties: { label: "string", consequence: "string" } },
  },
} as const

export default defineToolkit({
  id: "messages",
  name: "Messages",
  settings: [],
  secrets: [],
  tools: {
    mail: {
      says: "Mails another Tendy, named by its id or its name, as you; the mail owner decides whether it reaches it.",
      input: { to: "string", body: "string" },
      onlyReads: false,
      call: async (tend, input) => mail(tend, input.to, input.body),
    },
    ask: {
      says: "Asks the person your questions, as your own ask; it waits on the person, blocking you or on an assumption you name.",
      input: {
        context: "string",
        questions: { type: "array", items: { type: "object", properties: { question: "string", options: { type: "array", items: option } } } },
        wait: { type: "object", properties: { kind: { type: "string", enum: ["blocks", "assumption"] }, assumption: { type: "string", optional: true } } },
      },
      onlyReads: false,
      call: async (tend, input) => ask(tend, input.context, input.questions, input.wait),
    },
    withdraw: {
      says: "Closes an ask, saying why: your own, or another Tendy's that went stale or was answered elsewhere, whose asker then hears answeredElsewhere in your words.",
      input: { ask: "string", why: "string", answeredElsewhere: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => tend.close(input.ask as AskId, input.why, input.answeredElsewhere ?? null),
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
