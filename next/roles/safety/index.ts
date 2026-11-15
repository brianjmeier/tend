import { defineRole, type GatedCall, type Tend } from "tend"

import { safetyRules } from "../../tools/safety-rules/index"
import { ASK_THROUGH_TEND, reviewersRuling, ruleFor, sharedRuling, type RuleId } from "./rules"

const matched = (rule: RuleId) => async (_tend: Tend, call: GatedCall): Promise<true | null> => (ruleFor(call.gated) === rule ? true : null)

export default defineRole({
  id: "safety",
  tools: ["safety-rules.decisions", "safety-rules.classify"],
  listens: [],
  supervises: [
    { id: "native-asks", when: matched("native-asks"), then: async () => ({ kind: "refuse", reason: ASK_THROUGH_TEND }) },
    { id: "reviewers-by-hand", when: matched("reviewers-by-hand"), then: async (_tend, call) => reviewersRuling(call.gated) },
    { id: "shared-rules", when: matched("shared-rules"), then: async (tend, call) => sharedRuling(await safetyRules.rule(tend, call, null), call.madeBy) },
  ],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
