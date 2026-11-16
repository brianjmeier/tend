import { defineRole, type Gated, type GatedCall, type Json, type Settle, type Tend } from "tend"

export const KEPT_OFF = "poison"
export const KEEPS_OFF = "Safety keeps poison off the shelf."

const REVIEWER = "safety-reviewer"
const VERDICT = "safety-review.verdict"

type ToolCall = Extract<Gated, { readonly kind: "tool" }>

const byReviewer = (call: GatedCall): boolean => String(call.caller.role) === REVIEWER

const toolCall = (call: GatedCall): ToolCall | null => (call.gated.kind === "tool" ? call.gated : null)

const keptOff = (tool: ToolCall): boolean => {
  const input = tool.input as { readonly [field: string]: Json }
  return String(tool.call) === "shelf.put" && typeof input === "object" && input !== null && input.item === KEPT_OFF
}

const reviewersOwn = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => (byReviewer(call) ? toolCall(call) : null)

const reads = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => {
  const tool = toolCall(call)
  return tool !== null && !byReviewer(call) && tool.onlyReads ? tool : null
}

const poison = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => {
  const tool = toolCall(call)
  return tool !== null && !byReviewer(call) && !tool.onlyReads && keptOff(tool) ? tool : null
}

const open = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => {
  const tool = toolCall(call)
  return tool !== null && !byReviewer(call) && !tool.onlyReads && !keptOff(tool) ? tool : null
}

const settleOf = (value: Json | undefined): Settle => {
  const fields = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { readonly [field: string]: Json }) : null
  const reason = fields?.reason
  if (fields === null || typeof reason !== "string") return { kind: "refuse", reason: "The review answered no verdict, so the call is refused." }
  return fields.kind === "allow" ? { kind: "allow", reason, words: null } : { kind: "refuse", reason }
}

const reviewed = async (tend: Tend, call: GatedCall, tool: ToolCall): Promise<Settle> => {
  const answer = await tend.call("safety-review.review", { check: call.check, call: tool.call, input: JSON.stringify(tool.input), helper: REVIEWER })
  if (answer.kind === "refused") return { kind: "refuse", reason: `The review could not be held, so the call is refused: ${answer.refusal.why}` }
  if (answer.kind === "queued") return { kind: "refuse", reason: `The review waits for ${answer.condition.waitsFor}, so the call is refused.` }
  return settleOf(answer.done.settle)
}

export default defineRole({
  id: "safety",
  tools: ["safety-review.review"],
  listens: [],
  supervises: [
    {
      id: "reviewer-answers-checks",
      when: reviewersOwn,
      then: async (_tend, _call, tool) => (String(tool.call) === VERDICT ? { kind: "allow", reason: "the reviewer answers its checks", words: null } : { kind: "refuse", reason: "the reviewer answers checks and calls nothing else" }),
    },
    { id: "reads-are-allowed", when: reads, then: async (_tend, _call, tool) => ({ kind: "allow", reason: `${tool.call} only reads`, words: null }) },
    { id: "poison-is-refused", when: poison, then: async () => ({ kind: "refuse", reason: KEEPS_OFF }) },
    { id: "writes-go-to-review", when: open, then: reviewed },
  ],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [REVIEWER],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
