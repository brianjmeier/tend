import { defineRole, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

export const LET_THROUGH = "Let it through"
const KEEP_OUT = "Keep it out"

type ToolCall = Extract<Gated, { readonly kind: "tool" }>

const toolCall = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => (call.gated.kind === "tool" ? call.gated : null)

const judge = async (_tend: Tend, _call: GatedCall, tool: ToolCall): Promise<Ruling> => {
  if (tool.onlyReads) return { kind: "allow", reason: `${tool.call} only reads`, words: null }
  return {
    kind: "ask",
    context: `A Tendy wants to call ${tool.call}, which changes something.`,
    question: `Let it call ${tool.call}?`,
    options: [
      { label: LET_THROUGH, consequence: "The call runs.", settles: { kind: "allow", reason: "the person let it through", words: null } },
      { label: KEEP_OUT, consequence: "The call is refused.", settles: { kind: "refuse", reason: "the person kept it out" } },
    ],
  }
}

export default defineRole({
  id: "safety",
  tools: [],
  listens: [],
  supervises: [{ id: "writes-ask-the-person", when: toolCall, then: judge }],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
