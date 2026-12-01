import { isRecord, type Answer, type Ask, type AskId, type CheckId, type Hand, type Json, type Refusal, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Trouble } from "../../../../packages/tend/src/owing"
import { toolkitOf, toolOf, type CallName } from "../../../../packages/tend/src/ids"
import { gatedWords, type Gated, type GatedCall, type RosterEntry } from "../../../../packages/tend/src/ports"
import { stampOf, type World } from "../../../../packages/world/src/index"
import type { Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { Asking, Refusing } from "./index"

export const ALLOW_ONCE = "Allow once"

export const ALWAYS_ALLOW = "Always allow"

export const REFUSE = "Refuse"

const ANSWERS = [ALLOW_ONCE, ALWAYS_ALLOW, REFUSE]

const RESTARTED = "Tend restarted since this call was refused, so it cannot be allowed from here: Refuse this ask, and the Tendy's next try will ask again."

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

const PERSON: Hand = { kind: "person" }

type Raised = { readonly ask: AskId; readonly check: CheckId; readonly tendy: TendyId; readonly key: string; readonly call: GatedCall }

export type ToolWords = { readonly kind: "told"; readonly toolkit: string; readonly says: string; readonly fields: readonly string[] } | { readonly kind: "untold" }

export const toolWordsIn = (code: Pick<Registry, "tool" | "toolkit">, call: CallName): ToolWords => {
  const tool = code.tool(call)
  const toolkit = code.toolkit(toolkitOf(call))
  return tool === null || toolkit === null ? { kind: "untold" } : { kind: "told", toolkit: toolkit.name, says: tool.says, fields: Object.keys(tool.input) }
}

export type RefusalAsksOptions = {
  readonly world: Pick<World, "clock">
  readonly told: (call: CallName) => ToolWords
  readonly entry: (tendy: TendyId) => RosterEntry | null
  readonly raise: (tendy: TendyId, trouble: Trouble) => Promise<Answer>
  readonly open: () => readonly Ask[]
  readonly allowOnce: (check: CheckId, by: Hand) => Answer
  readonly alwaysAllow: (call: GatedCall) => Promise<Answer>
  readonly report: Report
}

export type RefusalAsks = {
  refused(refused: Refusing): Asking
  answering(ask: Ask, values: readonly string[]): Promise<Refusal | null>
}

const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

const seen = (text: string): string => text.replace(UNSEEN, "?")

const lineOf = (text: string): string => text.split("\n")[0] ?? ""

const telling = ([field, value]: readonly [string, Json]): readonly string[] => {
  if (typeof value === "string") return [value.includes("\n") ? `${seen(field)} starting “${seen(lineOf(value))}”` : `${seen(field)} “${seen(value)}”`]
  if (typeof value === "number" || typeof value === "boolean") return [`${seen(field)} “${String(value)}”`]
  return []
}

const tellingOf = (input: Json): string => {
  const told = isRecord(input) ? Object.entries(input).flatMap(telling) : []
  return told.length === 0 ? "" : `, with ${told.join(", ")}`
}

const firstSentence = (says: string): string => {
  const end = says.indexOf(". ")
  return end < 0 ? says : says.slice(0, end + 1)
}

const toolNamed = (call: CallName): string => `“${toolOf(call).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase()}”`

const usedIn = (call: CallName, told: ToolWords): string => (told.kind === "told" ? `${toolNamed(call)} in ${told.toolkit}` : toolNamed(call))

const wantedOf = (gated: Gated, told: ToolWords): string => {
  if (gated.kind === "command") return gated.line.includes("\n") ? `running a command starting “${seen(lineOf(gated.line))}”` : `running ${seen(gated.line)}`
  if (gated.kind === "program") return gated.subject === null ? `using ${seen(gated.tool)}` : `using ${seen(gated.tool)} on ${seen(gated.subject)}`
  return `using ${usedIn(gated.call, told)}${tellingOf(gated.input)}`
}

const doesOf = (gated: Gated, told: ToolWords): string => (gated.kind === "tool" && told.kind === "told" ? `What ${usedIn(gated.call, told)} does, in the tool's own words: ${firstSentence(told.says)}\n\n` : "")

const indented = (lines: readonly string[]): readonly string[] => lines.map((line) => `  ${line}`)

const writtenOut = (value: Json): readonly string[] => {
  if (Array.isArray(value)) return value.flatMap((item) => (item !== null && typeof item === "object" ? ["-", ...indented(writtenOut(item))] : [`- ${seen(String(item))}`]))
  if (isRecord(value)) return Object.entries(value).flatMap(([field, item]) => fieldOut(seen(field), item))
  return seen(String(value)).split("\n")
}

const fieldOut = (field: string, value: Json): readonly string[] => {
  const lines = writtenOut(value)
  const nested = value !== null && typeof value === "object"
  return !nested && lines.length === 1 ? [`${field}: ${lines[0]}`] : [`${field}:`, ...indented(lines)]
}

const madeOf = (gated: Gated): string => {
  if (gated.kind === "command") return [`In ${seen(gated.cwd)}:`, ...indented(seen(gated.line).split("\n"))].join("\n")
  const lines = writtenOut(gated.input)
  return lines.length === 0 ? "It gave no input." : lines.join("\n")
}

export const refusedTrouble = (name: string, call: GatedCall, told: ToolWords, reason: string, now: number): Trouble => ({
  key: `refused-${gatedWords(call.gated)}`,
  holdsUp: `${name}'s work that needs this call`,
  context: `${name} made a call, and Safety refused it: ${reason}\n\n${doesOf(call.gated, told)}The call, as it was made:\n${madeOf(call.gated)}`,
  questions: [
    {
      question: `Safety stopped ${name} from ${wantedOf(call.gated, told)}. Let it run?`,
      options: [
        { label: ALLOW_ONCE, consequence: `${name} may make this exact call once more, and is told so.`, lean: false, whole: null },
        { label: ALWAYS_ALLOW, consequence: "Safety allows this exact call from now on, as your decision in Settings › Safety rules, where you can remove it; it may run once now.", lean: false, whole: null },
        { label: REFUSE, consequence: "The refusal stands.", lean: false, whole: null },
      ],
      several: false,
      ownWords: "none",
    },
  ],
  wait: { kind: "assumption", assumption: "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

const raisedAsk = (answer: Answer): AskId | null => {
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks") return null
  return answer.condition.on.asks[0] ?? null
}

const safetyRaised = (ask: Ask): boolean => ask.questions.length === 1 && JSON.stringify(ask.questions[0]?.options.map((option) => option.label)) === JSON.stringify(ANSWERS)

const refusalOf = (answer: Answer): Refusal | null => (answer.kind === "refused" ? answer.refusal : null)

export const refusalAsks = ({ world, told, entry, raise, open, allowOnce, alwaysAllow, report }: RefusalAsksOptions): RefusalAsks => {
  const raised = new Map<AskId, Raised>()
  const raising = new Set<string>()

  const waiting = (tendy: TendyId, key: string): boolean => {
    const opened = new Set(open().map((ask) => ask.id))
    return [...raised.values()].some((one) => one.tendy === tendy && one.key === key && opened.has(one.ask))
  }

  const raiseFor = async (refused: Refusing): Promise<void> => {
    const pending = `${refused.tendy} ${refused.key}`
    const by = entry(refused.tendy)
    if (by === null || by.helping !== null || raising.has(pending) || waiting(refused.tendy, refused.key)) return
    raising.add(pending)
    try {
      const answer = await raise(refused.tendy, refusedTrouble(by.name, refused.call, refused.call.gated.kind === "tool" ? told(refused.call.gated.call) : { kind: "untold" }, refused.reason, world.clock.now()))
      const ask = raisedAsk(answer)
      if (ask === null && answer.kind === "refused" && answer.refusal.kind.kind === "gone") return
      if (ask === null) return report(`asking the person about ${refused.check}, which Safety refused`, new Error(JSON.stringify(answer)))
      raised.set(ask, { ask, check: refused.check, tendy: refused.tendy, key: refused.key, call: refused.call })
    } finally {
      raising.delete(pending)
    }
  }

  const allowing = async (one: Raised, value: string): Promise<Refusal | null> => {
    if (value === ALLOW_ONCE) return refusalOf(allowOnce(one.check, PERSON))
    const kept = refusalOf(await alwaysAllow(one.call))
    return kept === null ? refusalOf(allowOnce(one.check, PERSON)) : kept
  }

  return {
    refused: (refused) => {
      const by = entry(refused.tendy)
      void raiseFor(refused).catch((error: unknown) => report(`asking the person about ${refused.check}, which Safety refused`, error))
      return by === null || by.helping !== null ? "unasked" : "asked"
    },
    answering: async (ask, values) => {
      const one = raised.get(ask.id)
      const value = values[0] ?? ""
      if (value === REFUSE) return null
      if (one === undefined) return safetyRaised(ask) ? refusal("invalid", RESTARTED) : null
      if (value !== ALLOW_ONCE && value !== ALWAYS_ALLOW) return refusal("invalid", `${value} is none of ${ALLOW_ONCE}, ${ALWAYS_ALLOW} or ${REFUSE}`)
      return allowing(one, value)
    },
  }
}

export const ALWAYS_TOOL = "safety-rules.alwaysAllow"

export const DECISIONS = "safety-rules.decisions"

export const REFUSED = "safety-rules.refused"

const listed = (value: Json | null): readonly Json[] => (Array.isArray(value) ? value : [])

export const alwaysAllowing =
  (press: (garden: TendyId, call: string, input: Json) => Promise<Answer>, chosen: () => Json | null, write: (value: Json) => Promise<Answer>) =>
  async (call: GatedCall): Promise<Answer> => {
    const decided = await press(call.caller.garden, ALWAYS_TOOL, { call: JSON.stringify(call) })
    if (decided.kind !== "done") return decided
    return write([...listed(chosen()), decided.done.decision ?? null])
  }
