import { defineRole, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type ToolCall = Extract<Gated, { readonly kind: "tool" }>

const toolCall = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => (call.gated.kind === "tool" ? call.gated : null)

const judge = async (_tend: Tend, _call: GatedCall, tool: ToolCall): Promise<Ruling> => {
  if (tool.onlyReads) return { kind: "allow", reason: `${tool.call} only reads`, words: null }
  return { kind: "refuse", reason: `${tool.call} changes something` }
}

export default defineRole({
  id: "safety",
  tools: [],
  listens: [],
  supervises: [{ id: "refuses-writes-allows-reads", when: toolCall, then: judge }],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
