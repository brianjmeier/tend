import type { WorkerState, WorkerSummary } from "./controller";
import { monitorsChip, type MonitorFacts, type MonitorsChip } from "./monitors/monitor-facts";
import {
	folderSort,
	slotsIn,
	NO_FOLDERS,
	type FolderRecord,
	type FolderSort,
} from "./folders/worker-folders";
import { cueChip, type DeskReveal } from "./lib/desk-types";
import { slotFromDisplayName } from "./lib/worker-identity";
import { groupBy } from "./lib/group-by";
import { DAYS_FROM_HOURS, clip } from "./lib/text";
import { ROW_WORD, sessionLife, type RowLife } from "./desk/worker-life";
import type { Ask } from "./lib/asks";
import { rowAskOf, type RowAsk } from "./lib/asks-rows";
import { nodeLife, unitLife, type UnitLife } from "./workflows/workflow-panel";
import { workflowName } from "./workflows/workflow-plan";
import type { WorkflowNode, WorkflowRecord } from "./workflows/workflow-record";
import type { ConversationAsk, LifeState } from "tend/kit";

import { shortSlot, type ScreenSession, type WorkerNode, type WorkersScreen } from "./view-model";

/**
 * The Workers page's rows, decided (h5): one row grammar — dot · name ·
 * state word · hand line · chips · age — and the plates a grouping folds
 * them under (By state: Needs you / Working / Done / Idle; branch; machine;
 * none). Pure over the screen the view-model already builds, so every rule
 * is a test.
 *
 * Two facets, on purpose (WK-01): `life` is the process — the word beside
 * the name — and `work` is what the row means to the person: needs them, is
 * working, is done, or was left idle. Nine settled rows all wear the same
 * dot; the plates fold by the second facet, and the dot follows it only
 * where it says needs (`dotOf`). A parent's work and word speak for its
 * children too (`bubbleOf`).
 */

/** The state language and a session's rule live in `lib/worker-life.ts`,
 *  where the desk header reads the same word this row does (WK-02). */
export type { RowLife };

/** What a row means to the person, by state: an ask or a quiet lane waiting on
 *  them · running work · finished (returned, or the agent wrote last) · left
 *  ≥ IDLE_DAYS without a turn (WK-01). */
export type RowWork = "needs" | "working" | "done" | "idle";

/** The plates By state folds under, in the order they stand. */
export const WORK_LABEL: Readonly<Record<RowWork, string>> = {
	needs: "Needs you",
	working: "Working",
	done: "Done",
	idle: "Idle",
};
const WORK_ORDER: readonly RowWork[] = ["needs", "working", "done", "idle"];

/** A lane nobody has spoken to for this long is Idle, whatever it was
 *  doing before (WK-01 ruling; the plan's default). */
export const IDLE_DAYS = 5;

/** The slot of a Worker's workflow row and of one node's row under it
 *  (workflows design v4 §3): rows that stand for no session and take no
 *  archive or kill — the workflow's press opens the desk's plan, a node's
 *  its panel. */
export const workflowSlot = (owner: string): string => `workflow:${owner}`;
export const nodeSlot = (contextId: string): string => `node:${contextId}`;
export const workflowOfSlot = (slot: string): string | null => (slot.startsWith("workflow:") ? slot.slice("workflow:".length) : null);
export const nodeOfSlot = (slot: string): string | null => (slot.startsWith("node:") ? slot.slice("node:".length) : null);
/** The slot of a session the roster does not place (`looseRowOf`): the roster cannot archive it, the shell's own Archive can. */
export const looseSlot = (sessionId: string): string => `session:${sessionId}`;
export const isLooseSlot = (slot: string): boolean => slot.startsWith("session:");

export type WorkerRow = {
	slot: string;
	sessionId: string | null;
	name: string;
	life: RowLife;
	work: RowWork;
	word: string;
	/** Its own work and word, before its children spoke through it — what a
	 *  parent goes back to when a child is lifted out of its fold. */
	own: { readonly work: RowWork; readonly word: string };
	/** The Worker said it is done; the desk asks the person what becomes of it. */
	done?: WorkerDone;
	/** The row's second line: the agent's own hand (`setStatus`), else what
	 *  it is asking, else its report's first sentence — `lineOf`. */
	hand: string | null;
	/** How this row's OWN conversation is answered (R10): the request it
	 *  names, its kind and a select's options — the ask's words are the
	 *  row's `hand`, which puts them first while one stands. Null when
	 *  nothing is asked of the person here — a child's ask bubbles the parent's
	 *  work (`bubbleOf`), never its ask, and a needs row without a dialog
	 *  (`done · your call`, an unread instruction) has none: its lead stays
	 *  the desk. */
	ask: ConversationAsk | null;
	/** repo · branch, as the kit's row wears them (`workspaceChips`): the
	 *  branch chip is the branch's last two segments less the person's own login,
	 *  capped, and its title the whole branch (WK-04, R3). */
	chips: WorkspaceChip[];
	/** The whole branch, when the workspace has one: what By branch folds on. */
	branch: string | null;
	/** `reveal · file · lines` when this Worker's agent has cued the human
	 *  (docs/pairing-on-workers.md) — a chip on the row, never a jump. */
	cue: string | null;
	/** This Worker's monitors, as the loop last saw them
	 *  (docs/worker-monitors.md) — one chip over all of them after the cue
	 *  (R1); null when it has none. */
	monitors: MonitorsChip | null;
	/** When the row's fact happened: the report for a returned Worker, the
	 *  delegation otherwise; null when the roster never carried it. */
	at: string | null;
	/** When its session last moved — what "Last active" sorts a folder by. */
	lastActiveAt: string | null;
	machine: string | null;
	/** Background Workers under this one. */
	children: WorkerRow[];
};

export type GroupBy = "state" | "folder" | "branch" | "machine" | "none";

export const GROUP_LABEL: Readonly<Record<GroupBy, string>> = {
	state: "By state",
	folder: "By folder",
	branch: "By branch",
	machine: "By machine",
	none: "No grouping",
};

export type WorkerPlate = {
	/** Null for the one unlabelled list `none` draws. */
	label: string | null;
	/** The work this plate folds, under By state; null for the others. The
	 *  Idle plate's header carries Archive all (WK-01). */
	work: RowWork | null;
	rows: WorkerRow[];
	/** The folder this plate IS, under By folder — the carry's zone and the
	 *  subject of its own verbs; absent for every other grouping. */
	id?: string;
	sort?: FolderSort;
	/** The plate every unfiled Worker falls to: it takes a drop, but it is
	 *  not a folder and has no verbs of its own. */
	unfiled?: boolean;
};

/** The one place a Worker sits when it has been filed nowhere. */
export const UNFILED = "unfiled";

/** '14m' · '2h' · '2d' — the age a row prints beside its word. */
export const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < DAYS_FROM_HOURS) return `${hours}h`;
	return `${Math.max(1, Math.round(hours / 24))}d`;
};

/** The facts the work rule reads: the row's life (the process, already
 *  folded with the roster's state), the roster's state, the lane's coarse
 *  clock, and who spoke last when the caller knows it. */
export type WorkFacts = {
	life: RowLife;
	state?: WorkerState;
	/** The conversation's last coarse turn (ISO), else the row's own stamp;
	 *  null when nothing carries a clock. */
	lastActiveAt: string | null;
	/** Whose message ends the conversation, when the facts say. The wire's
	 *  glance carries no transcript (D3), so the screen leaves this unset:
	 *  the daemon starts a run on the user's message and settles it on the
	 *  assistant's, so a settled lane's tail is the assistant's. */
	lastSpeaker?: "assistant" | "user";
	now: number;
	/** The Worker's own word that it is done: what becomes of it is the person's call. */
	done?: WorkerDone;
};

export type WorkerDone = { at: string; summary: string; pr: number | null };

/** `done · PR #42 · your call`: the Worker is finished, and the next move is the person's. */
export const doneWord = (done: WorkerDone): string => `done${done.pr === null ? "" : ` · PR #${done.pr}`} · your call`;

const daysSince = (iso: string | null, now: number): number => {
	if (iso === null) return 0;
	const then = Date.parse(iso);
	return Number.isNaN(then) ? 0 : (now - then) / 86_400_000;
};

/** The one rule for the work facet (WK-01), first match wins: an ask, or a
 *  launch that failed, needs the person · anything running or queued is working
 *  · nothing said for IDLE_DAYS is idle, however it was left · a returned
 *  Worker, a departed one, or a quiet lane the assistant closed is done ·
 *  a quiet lane the user wrote last in is needs, so an instruction the
 *  agent never picked up is not lost among the done. */
export const workOf = (facts: WorkFacts): RowWork => {
	if (facts.done !== undefined) return "needs";
	if (facts.life === "needs" || facts.life === "broken") return "needs";
	if (facts.life === "working" || facts.life === "queued") return "working";
	if (daysSince(facts.lastActiveAt, facts.now) >= IDLE_DAYS) return "idle";
	if (facts.state === "returned" || facts.life === "returned" || facts.life === "gone") return "done";
	return facts.lastSpeaker === "user" ? "needs" : "done";
};

/** A parent speaks for what is inside it (review 2.4): an ask under a
 *  Done parent is the one case the glance must not lose, so a child that
 *  needs the person bubbles — the parent's work becomes needs and its word says
 *  the count, `needs you · 1 of 3` (children needing · children). A child
 *  merely working only annotates, `settled · 1 working`: the parent keeps
 *  its own work and plate. A parent that already needs the person itself keeps
 *  its own word — its ask is the one to answer first. The count is over
 *  the direct children after their own bubbling, so a grandchild's ask
 *  climbs one level at a time and is never counted twice. `life` stays
 *  the parent's own process (WK-02: the desk header reads the same); the
 *  dot follows the work — `dotOf`. */
export const bubbleOf = (row: WorkerRow): WorkerRow => {
	if (row.work === "needs" || row.children.length === 0) return row;
	const needing = row.children.filter((child) => child.work === "needs").length;
	if (needing > 0) return { ...row, work: "needs", word: `${ROW_WORD.needs} · ${needing} of ${row.children.length}` };
	const working = row.children.filter((child) => child.work === "working").length;
	return working === 0 ? row : { ...row, word: `${row.word} · ${working} working` };
};

/** The row over different children: its own work and word again, then the children speak. */
const rebubbled = (row: WorkerRow, children: WorkerRow[]): WorkerRow => bubbleOf({ ...row, work: row.own.work, word: row.own.word, children });

/** The state a row's dot wears: its own life, except that a row filed
 *  under Needs you is amber wherever the need came from — a child's ask
 *  (`bubbleOf`) or an instruction left unread — so the plate, the dot and
 *  the sidebar's dot agree. A broken row keeps its red. */
export const dotOf = (row: Pick<WorkerRow, "life" | "work">): RowLife =>
	row.work === "needs" && row.life !== "broken" ? "needs" : row.life;

/** A row whose session has an ask out on the record (lib/asks) wears the
 *  ask's word and answers it on its line — `Asks you` is the person's, amber;
 *  `Asked on THE-1` and `Asked #product` are waits the row can still take
 *  a paste on. The record speaks before pi's dialog: a session with both
 *  out is answered here first, and its dialog stands on the next draw. */
const withRecordAsk = (row: WorkerRow, standing: RowAsk | null): WorkerRow => {
	if (standing === null) return row;
	const work: RowWork = standing.needsYou ? "needs" : row.work;
	return { ...row, work, word: standing.headline, own: { work, word: standing.headline }, hand: standing.hand, ask: standing.ask };
};

/** The row's ask (R10): the glance's shape, when its question stands
 *  beside it — a wordless ask prints nothing to answer, and words without
 *  a shape came from a daemon that cannot take the row's answer. */
export const askOf = (session: ScreenSession | undefined): ConversationAsk | null => {
	const ask = session?.conversation?.ask;
	return ask === undefined || said(session?.conversation?.question) === null ? null : ask;
};

const said = (text: string | undefined): string | null => (text === undefined || text.trim() === "" ? null : text.trim());

/** The second line's cap: one sentence, read at a glance. */
export const LINE_CAP = 90;

const firstSentence = (text: string, cap: number = LINE_CAP): string => {
	const line = text.trim().split("\n")[0] ?? "";
	const end = line.search(/[.!?](\s|$)/);
	const sentence = end === -1 ? line : line.slice(0, end + 1);
	return clip(sentence.trimEnd(), cap);
};

/** The row's second line (WK-01): what the agent is asking while an ask
 *  stands to be answered on the row (R10), else its own hand, else its
 *  question, else the first sentence of its report — every one the
 *  agent's words, none Tend's (D3). Null when it has said nothing the
 *  glance carries: the transcript's last message is not on the wire, so
 *  it is not read here. */
export const lineOf = (session: ScreenSession | undefined, worker: WorkerSummary | undefined): string | null => {
	/* The hand and the question are already one line each (the daemon
	   clamps both); a report is prose, so only its first sentence stands. */
	const question = said(session?.conversation?.question);
	const report = said(worker?.outcome?.summary);
	if (askOf(session) !== null) return question;
	return said(session?.conversation?.statusLine) ?? question ?? (report === null ? null : firstSentence(report));
};

/** A retained clone's name is one line (R6): the goal's first sentence,
 *  its full stop dropped, capped here; the whole goal is the row's title. */
export const CLONE_NAME_CAP = 72;

/** A retained clone's name (R5, R6): the goal's first sentence, or — for a
 *  lane started with no goal, `interactive` or nothing — `interactive ·
 *  <the slot's first 8 hex>`, so four of them tell apart. */
export const cloneName = (goal: string, slot: string): string => {
	const said = goal.trim();
	if (said === "" || said === "interactive") return `interactive · ${shortSlot(slot)}`;
	return firstSentence(said, CLONE_NAME_CAP).replace(/[.!?]$/, "");
};

/** The one state word a retained clone wears (R5): departed or archived,
 *  the clone is kept — the reason line says which. */
export const CLONE_KEPT = "clone kept";

/** The branch chip's cap (R3): a ticket-keyed branch is 62ch with its owner
 *  gone, and the key stands at its head, so the head is what survives. */
export const BRANCH_CHIP_CAP = 24;

/** The branch chip: its last two path segments, so four Review-Bot lanes on
 *  one long `feature/the-4932-…` branch stop repeating the prefix (WK-04);
 *  the owner segment goes too when it is the person's own login, and what is
 *  left is capped at BRANCH_CHIP_CAP (R3). The whole branch stays on the
 *  row as `branch` and as the chip's title. */
export const branchChip = (branch: string, login: string | null = null): string => {
	const tail = branch.split("/").filter((part) => part !== "").slice(-2);
	const own = tail.length === 2 && tail[0] === login ? tail.slice(1) : tail;
	const chip = own.join("/") || branch;
	return clip(chip, BRANCH_CHIP_CAP);
};

export const lifeOf = (state: WorkerState, session: ScreenSession | undefined): RowLife => {
	switch (state) {
		case "running":
			return sessionLife(session);
		case "returned":
			return "returned";
		case "pending":
			return "queued";
		case "failed":
			return "broken";
		case "departed":
			return "gone";
		default:
			/* The roster's 'resting' is a lane at rest (idle after work, or
			   exited): the session's glance says which — settled while it
			   lives, resting once it has gone quiet (h1). */
			return session === undefined ? "resting" : sessionLife(session);
	}
};

/** A chip as the kit's row takes it: the text, and the whole value it stands
 *  for as its tooltip when the text is a tail of it. */
export type WorkspaceChip = { text: string; title?: string };

/** repo · branch for an isolated workspace, the branch chip its tail with
 *  the whole branch as its title (WK-04); nothing for a workspace in place.
 *  The rows and the retained-clone list wear the same pair. */
export const workspaceChips = (workspace: WorkerSummary["workspace"] | undefined, login: string | null = null): WorkspaceChip[] =>
	workspace === undefined || workspace.mode !== "isolated"
		? []
		: [{ text: workspace.repository }, { text: branchChip(workspace.branch, login), title: workspace.branch }];

const branchOf = (workspace: WorkerSummary["workspace"] | undefined): string | null =>
	workspace === undefined || workspace.mode !== "isolated" ? null : workspace.branch;

/** The cue chip a session's row wears, when its agent has cued. */
const cueOf = (sessionId: string | null, reveal: Readonly<Record<string, DeskReveal>>): string | null => {
	const cue = sessionId === null ? undefined : reveal[sessionId];
	return cue === undefined ? null : cueChip(cue);
};

const monitorsOf = (sessionId: string | null, monitors: MonitorFacts): MonitorsChip | null =>
	sessionId === null ? null : monitorsChip(monitors[sessionId] ?? []);

const wordOf = (life: RowLife, worker: WorkerSummary | undefined): string => {
	if (worker?.state === "returned" && worker.result?.status === "failed") return "failed";
	if (worker?.state === "returned" && worker.result?.status === "cancelled") return "cancelled";
	if (worker?.state === "failed" && worker.failure !== undefined) return "launch failed";
	return ROW_WORD[life];
};

/** A row that stands for no session: the workflow, or one of its nodes. */
const quietRow = (slot: string, name: string, life: RowLife, work: RowWork, word: string, children: WorkerRow[]): WorkerRow => ({
	slot,
	sessionId: null,
	name,
	life,
	work,
	word,
	own: { work, word },
	hand: null,
	ask: null,
	chips: [],
	branch: null,
	cue: null,
	monitors: null,
	at: null,
	lastActiveAt: null,
	machine: null,
	children,
});

const UNIT_WORK: Readonly<Record<UnitLife["headline"], RowWork>> = { planned: "done", ready: "done", running: "working", failed: "needs", done: "done" };

/** A dot in the row's language: the kit's LifeState less `lost`, which no node or workflow wears. */
const rowLifeOf = (dot: LifeState): RowLife => (dot === "lost" ? "broken" : dot);

/** One node's row: its own word (v4 §4 rule 3), the roster's occupants as
 *  rows under it; a child's ask lifts the node's work, never its word. */
const nodeRowOf = (node: WorkflowNode, occupants: readonly WorkerRow[]): WorkerRow => {
	const life = nodeLife(node);
	const needing = occupants.some((occupant) => occupant.work === "needs");
	const own: RowWork = life.headline === "working" ? "working" : "done";
	const work: RowWork = needing ? "needs" : own;
	return quietRow(nodeSlot(node.contextId), node.title, rowLifeOf(life.dot), work, life.headline, [...occupants]);
};

/** The workflow as one row under its owner (v4 §3): the unit word, node
 *  rows with the children standing in them; the nodes' occupants leave the
 *  owner's direct children, so `bubbleOf` counts them once, through this
 *  row. */
export const workflowRowOf = (record: WorkflowRecord, children: readonly WorkerRow[]): { readonly row: WorkerRow; readonly kept: WorkerRow[] } => {
	const standing = new Set(record.nodes.flatMap((node) => node.occupants));
	const inNode = (child: WorkerRow): boolean => child.sessionId !== null && standing.has(child.sessionId);
	const nodes = record.nodes.map((node) => nodeRowOf(node, children.filter((child) => child.sessionId !== null && node.occupants.includes(child.sessionId))));
	const unit = unitLife(record);
	/* No `n nodes` chip: the row's fold already counts what is inside it. */
	const quiet = quietRow(workflowSlot(record.owner), workflowName(record), rowLifeOf(unit.dot), UNIT_WORK[unit.headline], unit.headline, nodes);
	/* A member's ask bubbles as anywhere; a member merely working does not
	   annotate — `running` is already the one word for it (v4 §4 rule 2). */
	const bubbled = bubbleOf(quiet);
	return { row: bubbled.work === "needs" ? bubbled : quiet, kept: children.filter((child) => !inNode(child)) };
};

/** What every row is read from: the draw's per-slot and per-session facts, the clock, the person's login. */
type RowFacts = {
	readonly bySlot: ReadonlyMap<string, WorkerSummary>;
	readonly sessions: ReadonlyMap<string, ScreenSession>;
	readonly reveal: Readonly<Record<string, DeskReveal>>;
	readonly monitors: MonitorFacts;
	readonly now: number;
	readonly login: string | null;
	readonly asks: readonly Ask[];
	readonly workflows: readonly WorkflowRecord[];
};

const rowOf = (node: WorkerNode, facts: RowFacts): WorkerRow => {
	const { reveal, monitors, now, login, asks } = facts;
	const worker = facts.bySlot.get(node.slot);
	const session = node.sessionId === null ? undefined : facts.sessions.get(node.sessionId);
	const life = worker === undefined ? sessionLife(session) : lifeOf(worker.state, session);
	const at = worker?.result?.at ?? worker?.outcome?.at ?? worker?.createdAt ?? null;
	/* The lane's own clock first: a Worker delegated a week ago that spoke
	   this morning is not idle. */
	const done = worker?.done;
	const work = workOf({ life, ...(worker === undefined ? {} : { state: worker.state }), lastActiveAt: session?.lastActiveAt ?? at, now, ...(done === undefined ? {} : { done }) });
	const word = done !== undefined ? doneWord(done) : wordOf(life, worker);
	return bubbleOf(withRecordAsk({
		slot: node.slot,
		sessionId: node.sessionId,
		name: node.name,
		life,
		work,
		word,
		own: { work, word },
		...(done === undefined ? {} : { done }),
		hand: lineOf(session, worker),
		ask: askOf(session),
		chips: workspaceChips(worker?.workspace, login),
		branch: branchOf(worker?.workspace),
		cue: cueOf(node.sessionId, reveal),
		monitors: monitorsOf(node.sessionId, monitors),
		at,
		lastActiveAt: session?.lastActiveAt ?? null,
		machine: session?.machine ?? null,
		children: childrenOf(node, facts),
	}, rowAskOf(asks, node.sessionId)));
};

/** The rows under a Worker: its children, less the ones standing in its
 *  workflow's nodes, then the workflow as one row. */
const childrenOf = (node: WorkerNode, facts: RowFacts): WorkerRow[] => {
	const children = node.children.map((child) => rowOf(child, facts));
	const record = node.sessionId === null ? undefined : facts.workflows.find((candidate) => candidate.owner === node.sessionId);
	if (record === undefined) return children;
	const { row, kept } = workflowRowOf(record, children);
	return [...kept, row];
};

/** A session the roster does not place (an arrival, a moved conversation):
 *  a plain row, its name the goal once named. */
const looseRowOf = (session: ScreenSession, { reveal, now, asks }: RowFacts): WorkerRow => {
	const displayName = session.displayName ?? session.id;
	const life = sessionLife(session);
	const work = workOf({ life, lastActiveAt: session.lastActiveAt ?? session.createdAt ?? null, now });
	const word = ROW_WORD[life];
	return withRecordAsk({
		slot: looseSlot(session.id),
		sessionId: session.id,
		name:
			slotFromDisplayName(displayName) === undefined
				? displayName
				: displayName.slice(displayName.indexOf(" · ") + 3),
		life,
		work,
		word,
		own: { work, word },
		hand: lineOf(session, undefined),
		ask: askOf(session),
		chips: [],
		branch: null,
		cue: cueOf(session.id, reveal),
		monitors: null,
		/* A loose session ages by its own clock (ledger 18 a). */
		at: session.createdAt ?? null,
		lastActiveAt: session.lastActiveAt ?? null,
		machine: session.machine ?? null,
		children: [],
	}, rowAskOf(asks, session.id));
};

/** Every top-level row of the page, in the screen's order (newest first),
 *  loose sessions after the roster's. `reveal` is the draw's per-session
 *  cue map and `monitors` its per-session monitor facts; absent, no row
 *  wears a cue or a monitor. `now` is the idle rule's clock; `login` is
 *  the person's own, which the branch chip drops (R3). `asks` are the record's
 *  open asks (lib/asks); absent, no row has one out. `workflows` are the
 *  records the draw carries; a Worker with one draws it as a row (v4 §3). */
export const topRowsOf = (
	screen: WorkersScreen,
	workers: readonly WorkerSummary[],
	sessions: readonly ScreenSession[],
	reveal: Readonly<Record<string, DeskReveal>> = {},
	monitors: MonitorFacts = {},
	now: number = Date.now(),
	login: string | null = null,
	asks: readonly Ask[] = [],
	workflows: readonly WorkflowRecord[] = [],
): WorkerRow[] => {
	const facts: RowFacts = {
		bySlot: new Map(workers.map((worker) => [worker.slot, worker])),
		sessions: new Map(sessions.map((session) => [session.id, session])),
		reveal,
		monitors,
		now,
		login,
		asks,
		workflows,
	};
	const rostered = screen.tops.map((node) => rowOf(node, facts));
	const loose = screen.loose.flatMap((id) => {
		const session = facts.sessions.get(id);
		return session === undefined ? [] : [looseRowOf(session, facts)];
	});
	return [...rostered, ...loose];
};

/** The plates a grouping folds the rows under. State = by work — Needs you
 *  · Working · Done · Idle, in that order (WK-01); branch and machine = one
 *  plate per value, unknown last; none = one unlabelled list. Empty plates
 *  are not drawn. */
export const platesOf = (
	rows: readonly WorkerRow[],
	grouping: GroupBy,
	folders: FolderRecord = NO_FOLDERS,
): WorkerPlate[] => {
	if (grouping === "none") return [{ label: null, work: null, rows: [...rows] }];
	if (grouping === "folder") return folderPlatesOf(rows, folders);
	if (grouping === "state") {
		return WORK_ORDER.flatMap((work) => {
			const plateRows = rows.filter((row) => row.work === work);
			return plateRows.length === 0 ? [] : [{ label: WORK_LABEL[work], work, rows: plateRows }];
		});
	}
	/* By branch folds on the whole branch, never the chip's tail (WK-04). */
	const keyOf = (row: WorkerRow): string | null =>
		grouping === "branch" ? row.branch : row.machine;
	const isKnown = (row: WorkerRow) => keyOf(row) !== null;
	const plates = groupBy(rows.filter(isKnown), (row) => keyOf(row)!);
	const unknown = rows.filter((row) => !isKnown(row));
	return [
		...[...plates].map(([label, plateRows]) => ({ label, work: null, rows: plateRows })),
		...(unknown.length === 0
			? []
			: [{ label: grouping === "branch" ? "No branch" : "No machine", work: null, rows: unknown }]),
	];
};

const stampOf = (iso: string | null): number => (iso === null ? 0 : Date.parse(iso) || 0);
const byTime = (left: string | null, right: string | null): number => stampOf(right) - stampOf(left);

/**
 * A folder's rows in the order it keeps. `manual` is the arrangement the
 * record holds — a Worker the record has not placed follows, in the screen's
 * own order — and every other sort is computed here. `state` sorts by the
 * page's own reading of what needs the person (WK-01), not by the process word.
 */
export const sortedRows = (
	rows: readonly WorkerRow[],
	by: FolderSort,
	order: readonly string[] = [],
): WorkerRow[] => {
	const held = [...rows];
	switch (by) {
		case "manual": {
			const place = new Map(order.map((slot, at) => [slot, at]));
			return held.sort(
				(left, right) =>
					(place.get(left.slot) ?? Number.MAX_SAFE_INTEGER) - (place.get(right.slot) ?? Number.MAX_SAFE_INTEGER),
			);
		}
		case "name":
			return held.sort((left, right) => left.name.localeCompare(right.name));
		case "newest":
			return held.sort((left, right) => byTime(left.at, right.at));
		case "active":
			return held.sort((left, right) => byTime(left.lastActiveAt ?? left.at, right.lastActiveAt ?? right.at));
		case "state":
			return held.sort((left, right) => WORK_ORDER.indexOf(left.work) - WORK_ORDER.indexOf(right.work));
	}
};

/** The folders as plates: the record decides which rows and in what order,
 *  and a row the record does not place falls to Unfiled. An EMPTY folder is
 *  still drawn — a folder you just made is a place to drop into. */
/** The fold rule bends once: a child the record files is lifted out of its
 *  parent's fold into a row of its own, from whatever depth it hung at, and
 *  the parent speaks for the children it has left. */
const liftFiled = (children: readonly WorkerRow[], filed: ReadonlySet<string>): { kept: WorkerRow[]; lifted: WorkerRow[] } => {
	const kept: WorkerRow[] = [];
	const lifted: WorkerRow[] = [];
	for (const child of children) {
		const inner = liftFiled(child.children, filed);
		const rebuilt = inner.lifted.length === 0 ? child : rebubbled(child, inner.kept);
		if (filed.has(child.slot)) lifted.push(rebuilt);
		else kept.push(rebuilt);
		lifted.push(...inner.lifted);
	}
	return { kept, lifted };
};

const folderPlatesOf = (tops: readonly WorkerRow[], folders: FolderRecord): WorkerPlate[] => {
	const filed = new Set(folders.folders.flatMap((folder) => slotsIn(folders, folder.id)));
	const lifted = tops.map((top) => liftFiled(top.children, filed));
	const rows = [
		...tops.map((top, at) => (lifted[at]!.lifted.length === 0 ? top : rebubbled(top, lifted[at]!.kept))),
		...lifted.flatMap((each) => each.lifted),
	];
	const left = new Map(rows.map((row) => [row.slot, row]));
	const plates: WorkerPlate[] = folders.folders.map((folder) => {
		const order = slotsIn(folders, folder.id);
		const held = order.flatMap((slot) => {
			const row = left.get(slot);
			if (row === undefined) return [];
			left.delete(slot);
			return [row];
		});
		const by = folderSort(folders, folder.id);
		return { label: folder.label, work: null, id: folder.id, sort: by, rows: sortedRows(held, by, order) };
	});
	const loose = rows.filter((row) => left.has(row.slot));
	return [
		...plates,
		...(loose.length === 0 ? [] : [{ label: "Unfiled", work: null, id: UNFILED, unfiled: true, rows: loose }]),
	];
};
