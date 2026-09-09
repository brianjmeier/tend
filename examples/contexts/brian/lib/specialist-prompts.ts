/** The goal and the one fact a Worker cannot discover for itself. */
export const workerBrief = ({ goal, supervisor }: { goal: string; supervisor?: string }): string =>
	supervisor === undefined
		? goal
		: `${goal}\n\nSupervisor session: ${supervisor}. Before you come to rest, send that session exactly one terminal report: the result on success, or the reason on failure. Do not send a separate completion notice. Delegate through actions.workers.delegate (not subagent). Discover model ids with actions.workers.models. Keep the returned workerId; inspect and logs expose terminal errors, wait returns bounded status, cancel interrupts a running child, and retry creates a linked new attempt after it stops. A returned lifecycle state alone does not mean success; check result.status. Do not retry unavailable tools in a loop.`;

export const planningPrompt = (task: string): string => `Plan ${task}.`;

/** The free-text Plan: the person named a ticket in their own words, so the
 *  session's first job is to find it — it may or may not be assigned. */
export const findAndPlanPrompt = (request: string): string =>
	`Find the Linear ticket described by ${JSON.stringify(request)} and plan it.`;
