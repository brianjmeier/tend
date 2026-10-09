import { engineFor, type Gate } from "../lib/rules-engine";
import { isRetired, workflowOf, type RosterEntry, type WorkerLaunchWorkflow } from "../lib/roster-entry";
import { nodeOf, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

const entries = engineFor<RosterEntry>();
const SETTLE_CHECKS = [
	entries.check("accepted-node-launch", "No accepted workflow node launch.", (worker) => workflowOf(worker) !== undefined),
	entries.check("session-landed", "The Worker has no session yet.", (worker) => worker.sessionId !== undefined),
	entries.check("not-retired", "The Worker is archived or departed.", (worker) => !isRetired(worker)),
];

export const workflowSettleDecision = (entry: RosterEntry): Gate<"refused"> => entries.gate(SETTLE_CHECKS, entry);

type LandingFacts = { record: WorkflowRecord | null; node: WorkflowNode | null; sessionId: string };
const landings = engineFor<LandingFacts>();
const LANDING_CHECKS = [
	landings.check("workflow-still-present", "The workflow was removed.", ({ record }) => record !== null),
	landings.check("node-still-present", "The workflow node was removed.", ({ node }) => node !== null),
	landings.check("not-already-landed", "This session already entered this node.", ({ node, sessionId }) => !node?.stays.some((stay) => stay.session === sessionId)),
];

export const workflowLandingDecision = (
	workflow: WorkerLaunchWorkflow,
	record: WorkflowRecord | null,
	sessionId: string,
): { evaluation: Gate<"refused">; node: WorkflowNode | null } => {
	const node = record === null ? null : nodeOf(record, workflow.node);
	return { evaluation: landings.gate(LANDING_CHECKS, { record, node, sessionId }), node };
};
