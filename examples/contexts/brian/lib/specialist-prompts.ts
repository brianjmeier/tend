/** The one capability every Worker must know it has (docs/worker-monitors.md):
 *  a monitor, not a poll, whenever it waits on the world outside. */
export const MONITOR_REMINDER =
	"When you must wait on something outside this conversation (CI, a review, a merge, a deploy, a job, a row), add a monitor with actions.workers.addMonitor instead of polling or sleeping; it runs inside Tend and mails you on change. See the brian-worker-monitors skill.";

/** The one way words reach another session (lib/message-delivery): the
 *  verb, and the choice it never makes for the sender. */
export const MESSAGE_REMINDER =
	'Every message to your supervisor or a sub-Worker goes through actions.workers.message { to, body, delivery } — never sessions.send or sessions.prompt. Choose delivery every time, there is no default: "queue" is mail read at the recipient\'s next turn boundary (a report, an answer, findings — anything that can wait for a natural pause); "steer" interrupts its running turn after the current tool call and redirects it now — only to stop or redirect work in flight. A terminal report is "queue".';

/** The goal and the facts a Worker cannot discover for itself. */
export const workerBrief = ({ goal, supervisor }: { goal: string; supervisor?: string }): string =>
	supervisor === undefined
		? `${goal}\n\n${MONITOR_REMINDER}`
		: `${goal}\n\nSupervisor session: ${supervisor}. Before you come to rest, send that session exactly one terminal report: the result on success, or the reason on failure. Do not send a separate completion notice. ${MESSAGE_REMINDER} Delegate through actions.workers.delegate (not subagent). Discover model ids with actions.workers.models. Keep the returned workerId; inspect and logs expose terminal errors, wait returns bounded status, cancel interrupts a running child, and retry creates a linked new attempt after it stops. A returned lifecycle state alone does not mean success; check result.status. Do not retry unavailable tools in a loop. ${MONITOR_REMINDER}`;

export const planningPrompt = (task: string): string => `Plan ${task}.`;

/** The free-text Plan: the person named a ticket in their own words, so the
 *  session's first job is to find it — it may or may not be assigned. */
export const findAndPlanPrompt = (request: string): string =>
	`Find the Linear ticket described by ${JSON.stringify(request)} and plan it.`;
