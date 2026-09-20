/**
 * A Worker's workflow on its desk (workflows design v4 §2; "Before it runs"),
 * as one surface: the words (workflow-life.ts), the plan region — the
 * workflow as a flow diagram (workflow-plan-diagram.tsx) — and the node panel
 * the flyout's Open node reaches (workflow-node-panel.tsx).
 *
 * A node has no state of its own past what its stays say: pending until
 * someone enters, working while someone stands in it, done once every stay
 * closed, failed when a stay's outcome says so (the board's rule 3). The
 * workflow's headline is one over all of them (v4 §4) and the frame legend is
 * the one place it appears in the drawing.
 */

export { arrivalText, findNode, handoffLineOf, handoffsOf, modelLine, modelShort, nodeLife, planKey, planOfKey, recordOf, stayLife, staysOf, unitLife, workflowKey, workflowOfKey } from "./workflow-life"
export type { NodeHeadline, NodeLife, NodeOnRecord, UnitHeadline, UnitLife } from "./workflow-life"
export { boxTone, edgeTone, WorkflowPlan } from "./workflow-plan-diagram"
export { NodePanel, WorkflowDesk } from "./workflow-node-panel"
