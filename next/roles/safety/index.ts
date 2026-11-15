import { defineRole, type GatedCall, type Ruling, type Tend } from "tend"

import { safetyRules } from "../../tools/safety-rules/index"
import { ASK_THROUGH_TEND, REVIEWER, reviewerRuling, reviewersRuling, ruleFor, sharedRuling, type Judged, type RuleId } from "./rules"

const matched = (rule: RuleId) => async (_tend: Tend, call: GatedCall): Promise<true | null> => (ruleFor(call) === rule ? true : null)

const settled = async (tend: Tend, call: GatedCall, judged: Judged): Promise<Ruling> =>
  judged.kind === "ruled" ? judged.ruling : safetyRules.review(tend, call, { reason: judged.reason, helper: REVIEWER, needsWords: judged.needsWords })

export default defineRole({
  id: "safety",
  tools: ["safety-rules.decisions", "safety-rules.classify", "safety-rules.review"],
  listens: [],
  supervises: [
    { id: "reviewer-runs-nothing", when: matched("reviewer-runs-nothing"), then: async (_tend, call) => reviewerRuling(call.gated) },
    { id: "native-asks", when: matched("native-asks"), then: async () => ({ kind: "refuse", reason: ASK_THROUGH_TEND }) },
    { id: "reviewers-by-hand", when: matched("reviewers-by-hand"), then: (tend, call) => settled(tend, call, reviewersRuling(call.gated)) },
    { id: "shared-rules", when: matched("shared-rules"), then: async (tend, call) => settled(tend, call, sharedRuling(await safetyRules.rule(tend, call, null), call.madeBy)) },
  ],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [REVIEWER],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
