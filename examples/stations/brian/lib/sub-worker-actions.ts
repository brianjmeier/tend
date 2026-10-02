import type { ActionProps, ActionSection, InferActionInput, Tend } from "tend";

import { originOf } from "./caller";
import { opt } from "./decode";
import { delegateInput, workspaceChoice } from "./delegation-inputs";
import { recoveryActions } from "./recovery-actions";
import type { WorkerCard, WorkerDelegation } from "./worker-delegation";
import type { WorkflowProfile } from "./workflow-profile";

/**
 * A lane's own sub-Workers: the verbs a station mounts so the Workers it owns
 * delegate background children into its own roster, under the delegating
 * Worker, instead of handing a peer to the Workers station.
 */
export const subWorkerActions = <Region, Card extends WorkerCard>(profile: WorkflowProfile, delegation: WorkerDelegation): Record<string, ActionSection<Region, Card>> => {
	const { role: _role, node: _node, handoff: _handoff, link: _link, interactive: _interactive, ...input } = delegateInput(profile);
	const { stopTree: _stopTree, models, ...recovery } = recoveryActions<Region, Card>(delegation);
	return {
		delegate: {
			description:
				"This is the Tend delegation tool; do not call subagent. Durably accept one goal for a background sub-Worker of yours, grouped under you in this station, and return immediately. Its report is its success notification: it wakes you when it comes to rest, and silence is never success. Use models for configured model ids; use workerId for inspect, logs, wait, cancel and retry, and clearSettled when your children have returned.",
			input,
			run: async (tend: Tend<Region, Card>, given: InferActionInput<typeof input>, ctx: ActionProps) => {
				if (ctx.caller.kind !== "agent") throw new Error("Only a Worker here delegates a sub-Worker.");
				const selected = await delegation.validateSelection(tend, ctx, { program: given.program, model: given.model, thinkingLevel: given.thinkingLevel });
				return delegation.enqueue(tend, ctx, {
					role: "background",
					goal: given.goal,
					origin: originOf(ctx.caller),
					...opt("program", given.program),
					...opt("workspace", workspaceChoice(given.workspace)),
					...opt("model", given.model),
					...opt("thinkingLevel", given.thinkingLevel),
					...opt("refs", given.refs),
				}, selected);
			},
		},
		models,
		...recovery,
	};
};
