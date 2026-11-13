import type { WorkerState, WorkerSummary } from "./controller";
import { codeChip, type CodeChip, type SavedCodeFacts } from "./code-facts";
import type { MonitorFacts } from "./monitors/monitor-facts";
import {
	folderSort,
	slotsIn,
	NO_FOLDERS,
	type FolderRecord,
	type FolderSort,
} from "./folders/worker-folders";
import { branchOf } from "./lib/roster-entry";
import { slotFromDisplayName } from "./lib/worker-identity";
import { groupBy } from "./lib/group-by";
import { ageOf, clip } from "./lib/text";
import { isWaitingForMemory, machineWaitWord, ROW_WORD, sessionLife, type RowLife } from "./lib/session-life";
import type { Ask } from "./lib/asks";
import { rowAskOf, type RowAsk } from "./lib/asks-rows";
import type { ConversationAsk } from "tend/kit";
import { ATTENTION_LABEL, inboxOf, type Attention, type Inbox, type InboxCell } from "./lib/inbox";
import type { Project, TicketKey } from "./lib/projects";
import type { WorkerFiling } from "./worker-filing";

import { shortSlot, type ScreenSession, type WorkerNode, type WorkersScreen } from "./view-model";


export type { RowLife };

export type RowWork = "needs" | "working" | "done" | "idle";

const ATTENTION_OF_WORK: Readonly<Record<RowWork, Attention>> = { needs: "needs", working: "running", done: "idle", idle: "idle" };
const WORK_ORDER: readonly RowWork[] = ["needs", "working", "done", "idle"];

export const IDLE_DAYS = 5;

export const looseSlot = (sessionId: string): string => `session:${sessionId}`;
export const isLooseSlot = (slot: string): boolean => slot.startsWith("session:");

export type WorkerRow = {
	slot: string;
	sessionId: string | null;
	name: string;
	life: RowLife;
	work: RowWork;
	word: string;
	own: { readonly work: RowWork; readonly word: string };
	done?: WorkerDone;
	hand: string | null;
	ask: ConversationAsk | null;
	chips: WorkspaceChip[];
	branch: string | null;
	code: CodeChip | null;
	at: string | null;
	lastActiveAt: string | null;
	promptedAt: string | null;
	machine: string | null;
	ticket: TicketKey | null;
	project: Project | null;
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
	label: string | null;
	attention: Attention | null;
	rows: WorkerRow[];
	cells?: readonly InboxCell<WorkerRow>[];
	id?: string;
	sort?: FolderSort;
	unfiled?: boolean;
};

export const UNFILED = "unfiled";

export { ageOf } from "./lib/text";

export type WorkFacts = {
	life: RowLife;
	state?: WorkerState;
	lastActiveAt: string | null;
	lastSpeaker?: "assistant" | "user";
	now: number;
	done?: WorkerDone;
};

export type WorkerDone = { at: string; summary: string; pr: number | null };

export const doneWord = (done: WorkerDone): string => `done${done.pr === null ? "" : ` · PR #${done.pr}`} · your call`;

const daysSince = (iso: string | null, now: number): number => {
	if (iso === null) return 0;
	const then = Date.parse(iso);
	return Number.isNaN(then) ? 0 : (now - then) / 86_400_000;
};

export const workOf = (facts: WorkFacts): RowWork => {
	if (facts.done !== undefined) return "needs";
	if (facts.life === "needs" || facts.life === "broken") return "needs";
	if (facts.life === "working" || facts.life === "stopping" || facts.life === "queued") return "working";
	if (daysSince(facts.lastActiveAt, facts.now) >= IDLE_DAYS) return "idle";
	if (facts.state === "returned" || facts.life === "returned" || facts.life === "gone") return "done";
	return facts.lastSpeaker === "user" ? "needs" : "done";
};

export const bubbleOf = (row: WorkerRow): WorkerRow => {
	if (row.work === "needs" || row.children.length === 0) return row;
	const needing = row.children.filter((child) => child.work === "needs").length;
	if (needing > 0) return { ...row, work: "needs", word: `${ROW_WORD.needs} · ${needing} of ${row.children.length}` };
	const working = row.children.filter((child) => child.work === "working").length;
	return working === 0 ? row : { ...row, word: `${row.word} · ${working} working` };
};

const rebubbled = (row: WorkerRow, children: WorkerRow[]): WorkerRow => bubbleOf({ ...row, work: row.own.work, word: row.own.word, children });

export const dotOf = (row: Pick<WorkerRow, "life" | "work">): RowLife =>
	row.work === "needs" && row.life !== "broken" ? "needs" : row.life;

const withRecordAsk = (row: WorkerRow, standing: RowAsk | null): WorkerRow => {
	if (standing === null) return row;
	const work: RowWork = standing.needsYou ? "needs" : row.work;
	return { ...row, work, word: standing.headline, own: { work, word: standing.headline }, hand: standing.hand, ask: standing.ask };
};

export const askOf = (session: ScreenSession | undefined): ConversationAsk | null => {
	const ask = session?.conversation?.ask;
	return ask === undefined || said(session?.conversation?.question) === null ? null : ask;
};

const said = (text: string | undefined): string | null => (text === undefined || text.trim() === "" ? null : text.trim());

export const LINE_CAP = 90;

const firstSentence = (text: string, cap: number = LINE_CAP): string => {
	const line = text.trim().split("\n")[0] ?? "";
	const end = line.search(/[.!?](\s|$)/);
	const sentence = end === -1 ? line : line.slice(0, end + 1);
	return clip(sentence.trimEnd(), cap);
};

export const lineOf = (session: ScreenSession | undefined, worker: WorkerSummary | undefined): string | null => {
	const question = said(session?.conversation?.question);
	const report = said(worker?.outcome?.summary);
	if (askOf(session) !== null) return question;
	return said(session?.conversation?.statusLine) ?? question ?? (report === null ? null : firstSentence(report));
};

export const CLONE_NAME_CAP = 72;

export const cloneName = (goal: string, slot: string): string => {
	const said = goal.trim();
	if (said === "" || said === "interactive") return `interactive · ${shortSlot(slot)}`;
	return firstSentence(said, CLONE_NAME_CAP).replace(/[.!?]$/, "");
};

export const CLONE_KEPT = "clone kept";

export const BRANCH_CHIP_CAP = 24;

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
		case "leaving":
			return "stopping";
		case "departed":
			return "gone";
		default:
			return session === undefined ? "resting" : sessionLife(session);
	}
};

export type WorkspaceChip = { text: string; title?: string };

export const workspaceChips = (workspace: WorkerSummary["workspace"] | undefined, login: string | null = null): WorkspaceChip[] =>
	workspace === undefined || workspace.mode !== "isolated"
		? []
		: [{ text: workspace.repository }, { text: branchChip(workspace.branch, login), title: workspace.branch }];

export const freedChips = (worker: WorkerSummary | undefined): WorkspaceChip[] =>
	worker?.checkoutFreedAt === undefined ? [] : [{ text: "checkout freed", title: `Checkout freed ${worker.checkoutFreedAt}; waking the Worker makes a fresh one` }];

export const handoffChips = (handoffs: Readonly<Record<string, string>>, sessionId: string | null): WorkspaceChip[] => {
	const word = sessionId === null ? undefined : handoffs[sessionId];
	return word === undefined ? [] : [{ text: word, title: word }];
};

export type CodeFacts = { readonly monitors: MonitorFacts; readonly saved: SavedCodeFacts };

export const NO_CODE: CodeFacts = { monitors: {}, saved: {} };

export const codeFactsOf = (draw: { readonly monitors?: MonitorFacts; readonly saved?: SavedCodeFacts } | null | undefined): CodeFacts => ({
	monitors: draw?.monitors ?? {},
	saved: draw?.saved ?? {},
});

export const codeChipOf = (sessionId: string, { monitors, saved }: CodeFacts): CodeChip | null => codeChip(saved[sessionId] ?? [], monitors[sessionId] ?? []);

const codeOf = (sessionId: string | null, code: CodeFacts): CodeChip | null => (sessionId === null ? null : codeChipOf(sessionId, code));

const wordOf = (life: RowLife, worker: WorkerSummary | undefined, session: ScreenSession | undefined): string => {
	if (isWaitingForMemory(session)) return machineWaitWord(session);
	if (worker?.state === "returned" && worker.result?.status === "failed") return "failed";
	if (worker?.state === "returned" && worker.result?.status === "cancelled") return "cancelled";
	if (worker?.state === "failed" && worker.failure !== undefined) return "launch failed";
	if (worker?.state === "leaving") return "leaving";
	return ROW_WORD[life];
};

type RowFacts = {
	readonly bySlot: ReadonlyMap<string, WorkerSummary>;
	readonly sessions: ReadonlyMap<string, ScreenSession>;
	readonly code: CodeFacts;
	readonly now: number;
	readonly login: string | null;
	readonly asks: readonly Ask[];
	readonly filed: Readonly<Record<string, WorkerFiling>>;
	readonly handoffs: Readonly<Record<string, string>>;
};

const filingOf = (slot: string, filed: Readonly<Record<string, WorkerFiling>>): Pick<WorkerRow, "ticket" | "project"> => {
	const filing = filed[slot];
	return { ticket: filing?.ticket ?? null, project: filing?.project ?? null };
};

const rowOf = (node: WorkerNode, facts: RowFacts): WorkerRow => {
	const { code, now, login, asks, handoffs } = facts;
	const worker = facts.bySlot.get(node.slot);
	const session = node.sessionId === null ? undefined : facts.sessions.get(node.sessionId);
	const life = worker === undefined ? sessionLife(session) : lifeOf(worker.state, session);
	const at = worker?.result?.at ?? worker?.outcome?.at ?? worker?.createdAt ?? null;
	const done = worker?.done;
	const work = workOf({ life, ...(worker === undefined ? {} : { state: worker.state }), lastActiveAt: session?.lastActiveAt ?? at, now, ...(done === undefined ? {} : { done }) });
	const word = done !== undefined ? doneWord(done) : wordOf(life, worker, session);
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
		chips: [...workspaceChips(worker?.workspace, login), ...freedChips(worker), ...handoffChips(handoffs, node.sessionId)],
		branch: branchOf(worker?.workspace),
		code: codeOf(node.sessionId, code),
		at,
		lastActiveAt: session?.lastActiveAt ?? null,
		promptedAt: session?.lastPromptAt ?? worker?.createdAt ?? session?.createdAt ?? null,
		machine: session?.machine ?? null,
		...filingOf(node.slot, facts.filed),
		children: node.children.map((child) => rowOf(child, facts)),
	}, rowAskOf(asks, node.sessionId)));
};


const looseRowOf = (session: ScreenSession, { now, asks, filed, handoffs }: RowFacts): WorkerRow => {
	const displayName = session.displayName ?? session.id;
	const life = sessionLife(session);
	const work = workOf({ life, lastActiveAt: session.lastActiveAt ?? session.createdAt ?? null, now });
	const word = isWaitingForMemory(session) ? machineWaitWord(session) : ROW_WORD[life];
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
		chips: handoffChips(handoffs, session.id),
		branch: null,
		code: null,
		at: session.createdAt ?? null,
		lastActiveAt: session.lastActiveAt ?? null,
		promptedAt: session.lastPromptAt ?? session.createdAt ?? null,
		machine: session.machine ?? null,
		...filingOf(looseSlot(session.id), filed),
		children: [],
	}, rowAskOf(asks, session.id));
};

export const topRowsOf = (
	screen: WorkersScreen,
	workers: readonly WorkerSummary[],
	sessions: readonly ScreenSession[],
	code: CodeFacts,
	now: number,
	login: string | null = null,
	asks: readonly Ask[] = [],
	filed: Readonly<Record<string, WorkerFiling>> = {},
	handoffs: Readonly<Record<string, string>> = {},
): WorkerRow[] => {
	const facts: RowFacts = {
		bySlot: new Map(workers.map((worker) => [worker.slot, worker])),
		sessions: new Map(sessions.map((session) => [session.id, session])),
		code,
		now,
		login,
		asks,
		filed,
		handoffs,
	};
	const rostered = screen.tops.map((node) => rowOf(node, facts));
	const loose = screen.loose.flatMap((id) => {
		const session = facts.sessions.get(id);
		return session === undefined ? [] : [looseRowOf(session, facts)];
	});
	return [...rostered, ...loose];
};

const membersOf = (row: WorkerRow): WorkerRow[] => [row, ...row.children.flatMap(membersOf)];

export const attentionOf = (row: Pick<WorkerRow, "work">): Attention => ATTENTION_OF_WORK[row.work];

const lastActive = (row: WorkerRow): number => stampOf(row.lastActiveAt ?? row.at);

/** Rows arrive with their project resolved; `projects` is only the order of
 *  the cells. A Worker files whole under its most urgent member. */
export const workInboxOf = (rows: readonly WorkerRow[], projects: readonly Project[] = []): Inbox<WorkerRow> =>
	inboxOf(rows, {
		membersOf,
		attentionOf,
		projectOf: (row) => row.project,
		within: byWork,
		leadsPage: () => false,
		projects,
	});

export const platesOf = (
	rows: readonly WorkerRow[],
	grouping: GroupBy,
	folders: FolderRecord = NO_FOLDERS,
	projects: readonly Project[] = [],
): WorkerPlate[] => {
	if (grouping === "none") return [{ label: null, attention: null, rows: [...rows].sort(byPrompted) }];
	if (grouping === "folder") return folderPlatesOf(rows, folders);
	if (grouping === "state") {
		return workInboxOf(rows, projects).tiers.map((tier) => ({
			label: ATTENTION_LABEL[tier.attention],
			attention: tier.attention,
			rows: tier.cells.flatMap((cell) => cell.rows.map((filed) => filed.item)),
			cells: tier.cells,
		}));
	}
	const keyOf = (row: WorkerRow): string | null =>
		grouping === "branch" ? row.branch : row.machine;
	const ordered = [...rows].sort(byPrompted);
	const isKnown = (row: WorkerRow) => keyOf(row) !== null;
	const plates = groupBy(ordered.filter(isKnown), (row) => keyOf(row)!);
	const unknown = ordered.filter((row) => !isKnown(row));
	return [
		...[...plates].map(([label, plateRows]) => ({ label, attention: null, rows: plateRows })),
		...(unknown.length === 0
			? []
			: [{ label: grouping === "branch" ? "No branch" : "No machine", attention: null, rows: unknown }]),
	];
};

const stampOf = (iso: string | null): number => (iso === null ? 0 : Date.parse(iso) || 0);
const byTime = (left: string | null, right: string | null): number => stampOf(right) - stampOf(left);

const needsSince = (member: WorkerRow): string | null => member.done?.at ?? member.lastActiveAt ?? member.at;

const earliestOf = (stamps: readonly (string | null)[]): string | null =>
	stamps.reduce<string | null>((earliest, iso) => {
		if (iso === null) return earliest;
		if (earliest === null) return iso;
		return stampOf(iso) < stampOf(earliest) ? iso : earliest;
	}, null);

const latestOf = (stamps: readonly (string | null)[]): string | null =>
	stamps.reduce<string | null>((latest, iso) => {
		if (iso === null) return latest;
		if (latest === null) return iso;
		return stampOf(iso) > stampOf(latest) ? iso : latest;
	}, null);

const familyNeedsSince = (row: WorkerRow): string | null => {
	const waiting = membersOf(row).filter((member) => member.own.work === "needs").map(needsSince);
	return earliestOf(waiting.length === 0 ? [needsSince(row)] : waiting);
};

const familyPrompted = (row: WorkerRow): string | null => latestOf(membersOf(row).map((member) => member.promptedAt));

const familyAt = (row: WorkerRow): string | null => latestOf(membersOf(row).map((member) => member.at));

const WITHIN_WORK: Readonly<Record<RowWork, (left: WorkerRow, right: WorkerRow) => number>> = {
	needs: (left, right) => stampOf(familyNeedsSince(left)) - stampOf(familyNeedsSince(right)),
	working: (left, right) => stampOf(familyPrompted(right)) - stampOf(familyPrompted(left)),
	done: (left, right) => stampOf(familyAt(right)) - stampOf(familyAt(left)),
	idle: (left, right) => lastActive(right) - lastActive(left),
};

const byWork = (left: WorkerRow, right: WorkerRow): number =>
	WORK_ORDER.indexOf(left.work) - WORK_ORDER.indexOf(right.work) ||
	WITHIN_WORK[left.work](left, right) ||
	left.slot.localeCompare(right.slot);

const byPrompted = (left: WorkerRow, right: WorkerRow): number =>
	stampOf(familyPrompted(right)) - stampOf(familyPrompted(left)) ||
	left.slot.localeCompare(right.slot);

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
			return held.sort(byWork);
	}
};

const liftFiled = (
	children: readonly WorkerRow[],
	home: string | null,
	folderOf: ReadonlyMap<string, string>,
): { kept: WorkerRow[]; lifted: WorkerRow[] } => {
	const kept: WorkerRow[] = [];
	const lifted: WorkerRow[] = [];
	for (const child of children) {
		const own = folderOf.get(child.slot) ?? null;
		const isElsewhere = own !== null && own !== home;
		const inner = liftFiled(child.children, isElsewhere ? own : home, folderOf);
		const rebuilt = inner.lifted.length === 0 ? child : rebubbled(child, inner.kept);
		if (isElsewhere) lifted.push(rebuilt);
		else kept.push(rebuilt);
		lifted.push(...inner.lifted);
	}
	return { kept, lifted };
};

const folderPlatesOf = (tops: readonly WorkerRow[], folders: FolderRecord): WorkerPlate[] => {
	const folderOf = new Map(folders.folders.flatMap((folder) => slotsIn(folders, folder.id).map((slot) => [slot, folder.id] as const)));
	const lifted = tops.map((top) => liftFiled(top.children, folderOf.get(top.slot) ?? null, folderOf));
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
		return { label: folder.label, attention: null, id: folder.id, sort: by, rows: sortedRows(held, by, order) };
	});
	const loose = rows.filter((row) => left.has(row.slot));
	return [
		...plates,
		...(loose.length === 0 ? [] : [{ label: "Unfiled", attention: null, id: UNFILED, unfiled: true, rows: [...loose].sort(byPrompted) }]),
	];
};
