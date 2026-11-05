import { engineFor, type Shown } from "./rules-engine";
import { TICKET_REF_KIND } from "./projects";
import type { BatchTicket, RosterEntry, WorkerLaunchRef } from "./roster-entry";

export type BatchSettings = { size: number; perMachine: number };

export const BATCH_DEFAULTS: BatchSettings = Object.freeze({ size: 5, perMachine: 2 });

export const ticketsOfRefs = (refs: readonly Pick<WorkerLaunchRef, "kind" | "id">[]): string[] => [
	...new Set(refs.filter((ref) => ref.kind === TICKET_REF_KIND).map((ref) => ref.id.toUpperCase())),
];

/** What a small ticket asks of Workers: the project and repository its batch shares. */
export type BatchAsk = { project: string; repository: string; ticket: string; requestId: string };

type Wearer = { id: string; refs?: readonly { kind: string; id: string }[] };

export type Placement = { kind: "join"; slot: string; joined: boolean } | { kind: "open" } | { kind: "wait"; why: string };

type PlacementFacts = { joined: RosterEntry | null; room: RosterEntry | null; open: number; settings: BatchSettings };

const placement = engineFor<PlacementFacts>();
const hasJoined = placement.guard("hasJoined", "No batch holds this request yet.", (facts): facts is PlacementFacts & { joined: RosterEntry } => facts.joined !== null);
const hasRoom = placement.guard("hasRoom", "No open batch on this project and repository has room and an unopened PR.", (facts): facts is PlacementFacts & { room: RosterEntry } => facts.room !== null);
const isUnderMachineCap = placement.check("isUnderMachineCap", "This machine runs as many batches as it may.", (facts) => facts.open < facts.settings.perMachine);

const PLACEMENT = placement.table<Placement>([
	placement.branch("joined", [hasJoined], (facts) => ({ kind: "join", slot: facts.joined.slot, joined: true })),
	placement.branch("join", [hasRoom], (facts) => ({ kind: "join", slot: facts.room.slot, joined: false })),
	placement.branch("open", [isUnderMachineCap], () => ({ kind: "open" })),
], placement.otherwise("wait", (facts) => ({ kind: "wait", why: `${facts.open} batches are at work on this machine, the most it runs; the ticket waits for one to open its pull request.` })));

export const isStandingBatch = (entry: RosterEntry): boolean =>
	entry.batch !== undefined && entry.archived !== true && entry.departed !== true && entry.leaving === undefined && entry.launchFailure === undefined && entry.done === undefined;

const hasOpenedPr = (entry: RosterEntry, sessions: readonly Wearer[]): boolean =>
	sessions.some((session) => session.id === entry.sessionId && (session.refs ?? []).some((ref) => ref.kind === "pr"));

export const CONVERSATION_ONLY = "conversation";

const repositoryOf = (entry: RosterEntry): string | null => {
	const workspace = entry.launch?.workspace ?? entry.recipe?.workspace;
	if (workspace?.mode === "conversation") return CONVERSATION_ONLY;
	return workspace !== undefined && "repository" in workspace && typeof workspace.repository === "string" ? workspace.repository : null;
};

const hasRoomFor = (entry: RosterEntry, ask: BatchAsk, settings: BatchSettings, sessions: readonly Wearer[]): boolean =>
	isStandingBatch(entry) && entry.batch!.project === ask.project && repositoryOf(entry) === ask.repository && entry.batch!.queue.length < settings.size && !hasOpenedPr(entry, sessions);

export const placementOf = (entries: readonly RosterEntry[], sessions: readonly Wearer[], ask: BatchAsk, settings: BatchSettings): Shown<Placement> =>
	placement.show(PLACEMENT, {
		joined: entries.find((entry) => entry.batch?.queue.some((queued) => queued.requestId === ask.requestId) === true) ?? null,
		room: entries.find((entry) => hasRoomFor(entry, ask, settings, sessions)) ?? null,
		open: entries.filter((entry) => isStandingBatch(entry) && !hasOpenedPr(entry, sessions)).length,
		settings,
	});

const THEN_REST = "then end your turn: Tend compacts your conversation once you rest and tells you to carry on from that note.";

export const COMPACT_LINE = `At a natural break, such as after a commit, call \`sessions.compact\` with \`keep\` (what you have done and its commits, the branch, and what comes next), ${THEN_REST}`;

export const BATCH_COMPACT_LINE = `After each ticket's commit, call \`sessions.compact\` with \`keep\` (the tickets done and their commits, the branch, and what the next ticket needs), ${THEN_REST}`;

export const batchGoal = (queue: readonly BatchTicket[], compact: string | null): string => [
	`Work a batch of small tickets, one at a time in the order queued: ${queue.map((queued) => queued.ticket).join(", ")}.`,
	"Every ticket goes on this one branch as its own commit, its ticket id in the commit's subject. When the last queued ticket is committed, open one pull request naming every ticket.",
	...(compact === null ? [] : [compact]),
	"More tickets may be queued to you while you work; each arrives as a message. Take it after the ticket in hand.",
	...queue.map((queued, index) => `\n## Ticket ${index + 1}: ${queued.ticket}\n\n${queued.brief}`),
].join("\n");

export const queuedWords = (queued: BatchTicket, compact: string | null): string => [
	`Queued to your batch, after the ticket in hand: ${queued.ticket}. Give it its own commit on this branch, and name it in the batch's pull request.`,
	...(compact === null ? [] : [compact]),
	`\n${queued.brief}`,
].join("\n");

export const queuedAt = (entry: RosterEntry, queued: BatchTicket): RosterEntry => ({
	...entry,
	tickets: [...new Set([...(entry.tickets ?? []), queued.ticket])],
	batch: { project: entry.batch!.project, queue: [...entry.batch!.queue, queued] },
});

export const toldOf = (entry: RosterEntry, ticket: string): RosterEntry => ({
	...entry,
	batch: { project: entry.batch!.project, queue: entry.batch!.queue.map((queued) => (queued.ticket === ticket ? { ...queued, told: true } : queued)) },
});

export const toldAtLaunch = (entry: RosterEntry, launched: RosterEntry): RosterEntry => {
	const briefed = new Set((launched.batch?.queue ?? []).map((queued) => queued.ticket));
	return entry.batch === undefined ? entry : { ...entry, batch: { project: entry.batch.project, queue: entry.batch.queue.map((queued) => (briefed.has(queued.ticket) ? { ...queued, told: true } : queued)) } };
};

export const untoldOf = (entry: RosterEntry): BatchTicket[] => (entry.sessionId === undefined ? [] : (entry.batch?.queue ?? []).filter((queued) => !queued.told));

export const ticketsOfEntry = (entry: Pick<RosterEntry, "tickets" | "launch" | "recipe" | "named">): string[] => [
	...new Set([...(entry.tickets ?? []), ...ticketsOfRefs((entry.launch ?? entry.recipe)?.refs ?? []), ...(entry.named?.ticket === undefined ? [] : [entry.named.ticket.toUpperCase()])]),
];
