import { createLead, leadSkillOf, type Subject } from "./lib/lead";
import { attentionOf, type WorkerRow } from "./view-model-rows";

export const LEAD_NAME = "Lead Worker";
export { LEAD_REF } from "./lead-ref";
import { LEAD_REF } from "./lead-ref";

export const READS = [
	"overview", "inspect", "readWorkerTranscript", "readWorkerBoards", "listMonitors",
	"filesList", "filesStatus", "filesIndex", "filesGrep", "filesSymbols", "filesRead", "filesComplete",
] as const;
export const PRESSES = ["replyToWorker", "answer", "closeDone", "archive", "delete", "babysit", "retry", "cancel", "stopTree", "setMonitor", "removeMonitor"] as const;
export const ORGANIZING = ["rename", "folders", "groupWorkers", "fileWorker", "newFolder", "renameFolder", "removeFolder", "orderFolders", "sortFolder"] as const;
export const LEAD_ACTIONS = [...READS, ...PRESSES, ...ORGANIZING] as const;

export type Named = {
	sessionId: string | null;
	slot: string | null;
	workerId?: string;
	callsign?: string;
	displayName?: string;
	ticket?: string | null;
	launchTicket?: string | null;
	pr?: number | null;
};

const numberOf = (ticket: string): string | null => /-(\d+)$/.exec(ticket)?.[1] ?? null;

const present = <T,>(values: readonly (T | null | undefined)[]): T[] => values.filter((value): value is T => value !== null && value !== undefined);

export const workerSubject = (named: Named): Subject => {
	const tickets = present([named.ticket, named.launchTicket]);
	const names = present([named.callsign, named.sessionId, named.slot, named.workerId, ...tickets, ...tickets.map(numberOf), named.pr === null || named.pr === undefined ? null : String(named.pr)]);
	return {
		label: named.callsign === undefined ? named.displayName ?? named.slot ?? named.sessionId ?? "that Worker" : `@${named.callsign}`,
		names: [...new Set(names)],
		reserved: null,
	};
};

type Overview = {
	callsign: string | null; sessionId: string | null; slot: string; name: string;
	attention: ReturnType<typeof attentionOf>; work: WorkerRow["work"]; word: string; hand: string | null;
	ask: WorkerRow["ask"]; done: WorkerRow["done"] | null; branch: string | null; ticket: string | null; project: string | null;
	machine: string | null; lastActiveAt: string | null; children: Overview[];
};

export const overviewOf = (rows: readonly WorkerRow[], callsignOf: (sessionId: string) => string | undefined, isLead: (sessionId: string) => boolean): Overview[] =>
	rows.filter((row) => row.sessionId === null || !isLead(row.sessionId)).map((row) => ({
		callsign: row.sessionId === null ? null : callsignOf(row.sessionId) ?? null,
		sessionId: row.sessionId, slot: row.slot, name: row.name,
		attention: attentionOf(row), work: row.work, word: row.word, hand: row.hand, ask: row.ask, done: row.done ?? null,
		branch: row.branch, ticket: row.ticket, project: row.project?.name ?? null, machine: row.machine, lastActiveAt: row.lastActiveAt,
		children: overviewOf(row.children, callsignOf, isLead),
	}));

export const leadSkill = (station: string) => leadSkillOf({
	ref: LEAD_REF,
	station,
	name: LEAD_NAME,
	who: "his Workers — every agent session on the Workers page, what each is doing, what it waits on, and what it needs from him; you do not do their work, you see it all, help him decide, and press for him",
	reads: [
		`\`actions.${station}.overview\`: every Worker as the page shows it — callsign, attention tier, its word and last line, an open question, a done banner, branch, ticket and project — with the Workers it delegated inside it.`,
		`One Worker: \`actions.${station}.inspect\` \`{sessionId}\` its record (goal, state, result, workspace, mail); \`actions.${station}.readWorkerTranscript\` \`{workerId}\` a page of its conversation (\`read\`/\`cursor\`, or \`contentId\`/\`offset\`, page further); \`actions.${station}.readWorkerBoards\` \`{workerId}\` its boards.`,
		`\`actions.${station}.listMonitors\` (or \`{workerId}\` for one Worker): every monitor and its last run.`,
		`A Worker's own code, as its desk shows it: \`actions.${station}.filesList\`, \`filesStatus\`, \`filesIndex\`, \`filesGrep\`, \`filesSymbols\`, \`filesRead\` and \`filesComplete\` with its \`{sessionId, machine, root, path}\` — read-only; you never save into a Worker's clone. (Each is \`actions.${station}.<name>\`: \`actions.${station}.filesList\`, \`actions.${station}.filesStatus\`, \`actions.${station}.filesIndex\`, \`actions.${station}.filesGrep\`, \`actions.${station}.filesSymbols\`, \`actions.${station}.filesRead\`, \`actions.${station}.filesComplete\`.)`,
	],
	presses: [
		`Words to a Worker: \`actions.${station}.replyToWorker\` with \`{workerId, text}\` — it reaches the Worker as his composer's prompt, in his voice, marked as relayed by you. "Push it" is words too.`,
		`Its open question or dialog: \`actions.${station}.answer\` with \`{sessionId, requestId, answer}\` as its row names them.`,
		`Its life: \`actions.${station}.closeDone\` \`{sessionId}\`, \`actions.${station}.archive\` \`{by: "sessionId", id}\`, \`actions.${station}.delete\` \`{workerId, confirmed: true}\` once he said to delete it, \`actions.${station}.babysit\` \`{pr, sessionId}\` to hand its PR to Pull Requests, \`actions.${station}.retry\` and \`actions.${station}.cancel\` \`{workerId}\`, \`actions.${station}.stopTree\` \`{root}\` to stop a Worker and the Workers it delegated.`,
		`Its monitors: \`actions.${station}.setMonitor\` \`{monitorId, enabled}\`, \`actions.${station}.removeMonitor\` \`{monitorId}\`.`,
	],
	rules: [
		"Brian names a Worker by its callsign (he may write @callsign), by the ticket it works on (THE-123, or just its number), or by its PR number. When he describes one in other words, find it in the overview, say which callsign you mean and what it is doing, and ask him to confirm.",
		`Organize when he asks: \`actions.${station}.rename\` \`{workerId, name}\`, and the folder actions \`actions.${station}.folders\`, \`actions.${station}.groupWorkers\`, \`actions.${station}.fileWorker\`, \`actions.${station}.newFolder\`, \`actions.${station}.renameFolder\`, \`actions.${station}.removeFolder\`, \`actions.${station}.orderFolders\`, \`actions.${station}.sortFolder\`. These need no name in his message, but still wait for him to ask; say what you moved.`,
		"You cannot start a new Worker: ask Brian to press New worker.",
	],
});

export const workersLead = (station: string) => createLead({ station, name: LEAD_NAME, ref: LEAD_REF, actions: LEAD_ACTIONS, skill: leadSkill(station) });
