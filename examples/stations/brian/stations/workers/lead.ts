import type { Skills } from "tend";
import { createLead, type LeadSkill, type LeadWatchConfig, type Subject } from "./lib/lead";
import type { SessionMonitors } from "./lib/session-monitors";
import { laneAtRest, type WorkerSummary } from "./lib/worker-projection";
import type { WorkerSession } from "./lib/worker-tend";
import { LEAD_DECISIONS_LINE, PROPOSE_DECISION_ACTION, READ_DECISIONS_ACTION } from "./lib/decisions-guidance";
import { STATION_LEAD_ON_PROJECTS } from "./lib/projects/peer-guidance";
import { attentionOf, type WorkerRow } from "./view-model-rows";
import { BRIAN_WORDS_IN_A_BRIEF } from "./collaboration-guidance";

export const LEAD_NAME = "Lead Worker";
export { LEAD_REF } from "./lead-ref";
import { LEAD_REF } from "./lead-ref";

export const BACKLOG_COLLABORATE = "actions.backlog.collaborate";
const FIXERS_BLOCKERS = ["actions.fixers.block", "actions.fixers.unblock"] as const;

/** The Lead Worker's own outside waits, besides the timers every lead holds. */
export const LEAD_OWN_MONITORS = ["addMonitor"] as const;

export const READS = [
	"overview", "keptClones", "inspect", "readWorkerTranscript", "readWorkerBoards", "listMonitors",
] as const;
export const PRESSES = ["answer", "closeDone", "dismissRestedWork", "archive", "delete", "endWorkflow", "to-prs", "retry", "cancel", "stopTree", "setMonitor", "removeMonitor"] as const;
export const STARTS = ["delegate", "resolveRevision"] as const;
export const ORGANIZING = ["rename", "switchProgram", "folders", "groupWorkers", "fileWorker", "fileWorkers", "newFolder", "newFolders", "renameFolder", "removeFolder", "orderFolders", "sortFolder"] as const;
export const LEAD_ACTIONS = [...READS, ...PRESSES, ...STARTS, ...ORGANIZING] as const;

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

export type AskerState = "running" | "resting" | "archived";

export type BoardQuestion = { id: string; waits: boolean; askerState: AskerState; lastPersonMessageAt: string | null; questions: { question: string; options: { label: string; consequence: string }[] }[] };

export const askerOf = (session: (WorkerSession & { readonly lastPromptAt?: string }) | undefined, askedAt: string): Pick<BoardQuestion, "askerState" | "lastPersonMessageAt"> => ({
	askerState: session === undefined ? "archived" : laneAtRest(session) ? "resting" : "running",
	lastPersonMessageAt: session?.lastPromptAt !== undefined && session.lastPromptAt > askedAt ? session.lastPromptAt : null,
});

type Overview = {
	callsign: string | null; sessionId: string | null; slot: string; name: string;
	attention: ReturnType<typeof attentionOf>; work: WorkerRow["work"]; word: string; hand: string | null;
	ask: WorkerRow["ask"]; boardQuestions: BoardQuestion[]; done: WorkerRow["done"] | null; branch: string | null; ticket: string | null; project: string | null;
	machine: string | null; lastActiveAt: string | null; batch: BatchShown | null; children: Overview[];
};

/** A batch Worker's queue as its lead sees it: each ticket in order, and whether the Worker has been given it yet. */
export type BatchShown = { project: string; queue: { ticket: string; given: boolean }[] };

export const batchShownOf = (worker: Pick<WorkerSummary, "batch"> | undefined): BatchShown | null =>
	worker?.batch === undefined ? null : { project: worker.batch.project, queue: worker.batch.queue.map((queued) => ({ ticket: queued.ticket, given: queued.told })) };

export const overviewOf = (rows: readonly WorkerRow[], callsignOf: (sessionId: string) => string | undefined, isLead: (sessionId: string) => boolean, boardOf: (sessionId: string) => BoardQuestion[], batchOf: (slot: string) => BatchShown | null): Overview[] =>
	rows.filter((row) => row.sessionId === null || !isLead(row.sessionId)).map((row) => ({
		callsign: row.sessionId === null ? null : callsignOf(row.sessionId) ?? null,
		sessionId: row.sessionId, slot: row.slot, name: row.name,
		attention: attentionOf(row), work: row.work, word: row.word, hand: row.hand, ask: row.ask, boardQuestions: row.sessionId === null ? [] : boardOf(row.sessionId), done: row.done ?? null,
		branch: row.branch, ticket: row.ticket, project: row.project?.name ?? null, machine: row.machine, lastActiveAt: row.lastActiveAt,
		batch: batchOf(row.slot),
		children: overviewOf(row.children, callsignOf, isLead, boardOf, batchOf),
	}));

export const leadSkill = (station: string): LeadSkill => ({
	who: "his Workers — every agent session on the Workers page, what each is doing, what it waits on, and what it needs from him; you do not do their work, you see it all, help him decide, and press for him",
	reads: [
		`\`actions.${station}.overview\`: every Worker as the page shows it — callsign, attention tier, its word and last line, an open question, the questions it put to Brian on its board (\`boardQuestions\`: each ask's id as \`requestId\` for \`answer\`, its questions, the options with what each does, \`askerState\` running, resting or archived, and \`lastPersonMessageAt\` when Brian last wrote to that Worker after it asked, or null), a done banner, branch, ticket and project, a batch Worker's \`batch\` (its project and its queue of small tickets in order, each \`given\` once the Worker has it) — with the Workers it delegated inside it.`,
		`\`actions.${station}.keptClones\`: archived Workers whose clone holds commits on no remote or changed files, each with its ticket, branch, commit count and reason. Ask Brian before \`delete\` with \`confirmed: true\`: it throws that work away.`,
		`One Worker: \`actions.${station}.inspect\` \`{sessionId}\` its record (goal, state, result, workspace, mail); \`actions.${station}.readWorkerTranscript\` \`{workerId}\` a page of its conversation (\`read\`/\`cursor\`, or \`contentId\`/\`offset\`, page further); \`actions.${station}.readWorkerBoards\` \`{workerId}\` its boards.`,
		`\`actions.${station}.listMonitors\` (or \`{workerId}\` for one Worker): every monitor and its last run.`,
	],
	presses: [
		`Create work in Backlog when Brian asks: \`${BACKLOG_COLLABORATE}\` with \`{title, body?, notes?, priority?, startWhenSpecced?}\`. It files the ticket, starts Backlog's spec worker, and when \`startWhenSpecced\` is not false a green landed spec can delegate a Worker and reach Fixers without another person press.`,
		`Start a Worker when Brian asks: \`actions.${station}.delegate\` with the same input as New worker — a goal, role, and workspace/model choices as needed. Do not use shell commands or subagents to start Workers.`,
		"If a PR must not leave draft, call `actions.fixers.block` with `{pr, reason}` and the decision or ask it waits on (`decision` or `ask`): Fixers keeps it a draft, labels it, and clears it once that is answered; `actions.fixers.unblock` `{pr, id}` clears it sooner.",
		`Resolve a Fixers request that mails you for a PR no Worker works: \`actions.${station}.resolveRevision\` with \`{requestId}\` and, when a Worker already works it, its \`sessionId\` (omit it to start one).`,
		`A question a Worker put to Brian on its board: \`actions.${station}.answer\` with \`{sessionId, requestId, answer}\`, its \`boardQuestions\` id as \`requestId\`; its program's own dialogs (a permission, a secret, a choice) are Brian's alone and you never answer them. The answer is one option's label or Brian's words, or \`{kind: "answers"}\` naming each question's number.`,
		`Archive one Worker or many in one call: \`actions.${station}.archive\` \`{workers: [{by: "sessionId", id, reach: "worker" | "tree"}]}\`. \`reach: "worker"\` takes that row and the sub-Workers it delegated; \`reach: "tree"\` takes every Worker under it, frontline Workers included — so a parent Brian wants retired goes in one call rather than its children one by one. When he names a folder, archive it whole with \`{by: "folder", id, reach: "worker"}\`, its id from \`actions.${station}.folders\`. In a tree or a folder you archive, running ones are skipped and listed under \`skipped\`: tell him which. Naming a folder or a root covers archiving and filing the Workers in it, never answering or replying to them.`,
		`Its life: \`actions.${station}.closeDone\` \`{sessionId}\`, \`actions.${station}.delete\` \`{workerId, confirmed: true}\` once he said to delete it, \`actions.${station}.endWorkflow\` \`{workflow, confirmed: true}\` once he said to end a Worker's workflow (its session or a wf-… station: its Workers come home and its stations go), \`actions.${station}.to-prs\` \`{pr, sessionId}\` to hand its PR to Fixers, \`actions.${station}.retry\` and \`actions.${station}.cancel\` \`{workerId}\`, \`actions.${station}.stopTree\` \`{root}\` to stop a Worker and the Workers it delegated.`,
		`A Worker that rested again with work outside a PR (uncommitted files, commits on no remote, or a pushed branch with no PR) has a line on your board "Rested with work outside a PR", and its supervisor's rest mail leads with it. Tell Brian; once he says the work should stay as it is, \`actions.${station}.dismissRestedWork\` \`{sessionId}\` takes the line off until it changes.`,
		`Small tickets queue to a batch Worker, one commit each and one PR; your board "Batches of small tickets" has a line per open batch with its queue in order.`,
		`Its monitors: \`actions.${station}.setMonitor\` \`{monitorId, enabled}\`, \`actions.${station}.removeMonitor\` \`{monitorId}\`.`,
	],
	monitors: [
		`For an outside wait of your own (a deploy, a service, a page), \`actions.${station}.addMonitor\` with \`{name, source, timeoutSeconds, when, once, then}\`: \`source\` is the body of \`async function check(api)\` returning \`{status: "ok" | "alert", summary}\`; it runs about every 30 seconds while you rest and mails you, or acts, as \`when\` and \`then\` say. \`addMonitor\` with \`kind: "timer"\` is the same as \`wakeAt\`.`,
	],
	rules: [
		STATION_LEAD_ON_PROJECTS,
		LEAD_DECISIONS_LINE,
		BRIAN_WORDS_IN_A_BRIEF,
		"Brian names a Worker by its callsign (he may write @callsign), by the ticket it works on (THE-123, or just its number), or by its PR number. When he describes one in other words, find it in the overview, say which callsign you mean and what it is doing, and ask him to confirm with `sessions_ask`.",
		`Move Workers to another program when the person asks ("move all running workers to Claude Code"): \`actions.${station}.switchProgram\` \`{program, model, scope, ids}\` with \`scope: "all"\` (every Worker on every station, \`ids: []\`) or \`scope: "named"\` and session ids on this station, and \`model: ""\` for the program's own model; a busy Worker switches when its turn ends and comes back under pending; it answers what switched, is pending, was skipped, or failed.`,
		`Organize when he asks: \`actions.${station}.rename\` \`{workerId, name}\`, and the folder actions \`actions.${station}.folders\`, \`actions.${station}.groupWorkers\`, \`actions.${station}.fileWorkers\`, \`actions.${station}.newFolders\`, \`actions.${station}.renameFolder\`, \`actions.${station}.removeFolder\`, \`actions.${station}.orderFolders\`, \`actions.${station}.sortFolder\`. Use the plural folder actions when changing more than one row or folder. These need no name in his message, but still wait for him to ask; say what you moved.`,
	],
});

export const workersLead = (station: string, watch: LeadWatchConfig, monitors: SessionMonitors, voice?: Skills) => createLead({ seat: null, station, voice, name: LEAD_NAME, ref: LEAD_REF, actions: LEAD_ACTIONS, extraActions: [BACKLOG_COLLABORATE, ...FIXERS_BLOCKERS, READ_DECISIONS_ACTION, PROPOSE_DECISION_ACTION, ...LEAD_OWN_MONITORS.map((action) => `actions.${station}.${action}`)], skill: leadSkill(station), watch, monitors });

/** What the Lead Worker may watch on a Worker, by its session id, slot or callsign. */
export const WORKER_FACTS = {
	state: { means: "where the Worker stands: running a turn, resting, returned to the Worker that delegated it, pending launch, failed, leaving, departed or archived, or gone once it left the page", values: ["running", "resting", "returned", "pending", "failed", "leaving", "departed", "archived", "gone"] },
	done: { means: "whether it said its work is done", values: ["yes", "no"] },
} as const;

export const GONE_WORKER: Readonly<Record<keyof typeof WORKER_FACTS, string>> = { state: "gone", done: "no" };

export const workerFactsOf = (worker: Pick<WorkerSummary, "state" | "done">): Readonly<Record<keyof typeof WORKER_FACTS, string>> =>
	({ state: worker.state, done: worker.done === undefined ? "no" : "yes" });
