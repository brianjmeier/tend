import type { BoardOp, Tend } from "tend";
import { readWholeBoard } from "tend/kit";

import { messageOf } from "./errors";
import { isLeadSession } from "./lead-ref";
import type { ManagedCommandRunner } from "./managed-command";
import type { RosterEntry } from "./roster-entry";
import { engineFor } from "./rules-engine";
import type { LifeSession } from "./session-life";
import { summaryLineOf } from "./text";
import { unsavedWorkIn, type Clone } from "./unsaved-work";

export type { Clone } from "./unsaved-work";

/** How long a dead session may sit untouched before it archives itself, settled or not. */
export const RETIREMENT_IDLE_MS = 3 * 24 * 60 * 60 * 1000;

/** How long a clone found holding unsaved work waits before it is read again, unless its session moves first. */
export const UNSAVED_RECHECK_MS = 60 * 60_000;

/** How many clones one pass reads at once. */
const CLONES_AT_ONCE = 4;

const ARCHIVE_RETRY_FIRST_MS = 60_000;
const ARCHIVE_RETRY_LONGEST_MS = 60 * 60_000;

export const UNSAVED_BOARD = "unsaved-work";
export const UNSAVED_PAGE = "unsaved-work";
const UNSAVED_BOARD_NAME = "Unsaved work";

export type RetiringSession = LifeSession & {
	readonly id: string;
	readonly callsign: string;
	readonly alive: boolean;
	readonly refs?: readonly { readonly kind: string; readonly id: string }[];
	readonly createdAt?: string;
	readonly lastActiveAt?: string;
	readonly inputRevision?: number;
	readonly hostedIn?: string;
	readonly conversation?: LifeSession["conversation"] & { readonly turnEnd?: { readonly kind: string } };
};

/** One session a station owns, with what the station knows of it: whether
 *  its work is settled, what it worked on, and its own clone, if any. */
export type Held = { readonly session: RetiringSession; readonly isSettled: boolean; readonly about: string; readonly clone: Clone | null };

/** What a station knows of a Worker its roster holds. */
export type Known = { readonly isSettled: boolean; readonly about: string; readonly heads: readonly string[] };

/** A session kept on the board because its clone holds work not on GitHub. */
export type Kept = { readonly held: Held; readonly unsaved: string };

const ownsClone = (entry: RosterEntry): entry is RosterEntry & { workspace: { cwd: string } } =>
	entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited";

const isReclaimed = (entry: RosterEntry): boolean => entry.archived === true && entry.cloneRetention === undefined;

/** Whether a Worker's clone was reclaimed while its session stayed on the board. */
export const hasReclaimedClone = (entry: RosterEntry): boolean => ownsClone(entry) && isReclaimed(entry);

/** The clone a Worker's roster entry owns while it is on disk: none once it was reclaimed, kept while it is retained. */
export const workerCloneOf = (entry: RosterEntry, heads: readonly string[]): Clone | null =>
	ownsClone(entry) && !isReclaimed(entry) ? { cwd: entry.workspace.cwd, heads } : null;

/** What a Worker worked on, as its lead reads it: its PR, its ticket, or its goal. */
export const workerAboutOf = (entry: RosterEntry): string =>
	entry.done?.pr != null ? `PR #${entry.done.pr}` : entry.named?.ticket ?? summaryLineOf(entry.goal);

const heldOnRoster = <S extends RetiringSession>(sessions: readonly S[], entries: readonly RosterEntry[], know: (entry: RosterEntry, session: S) => Known): Held[] => {
	const bySession = new Map(entries.flatMap((entry) => (entry.sessionId === undefined ? [] : [[entry.sessionId, entry] as const])));
	return sessions.flatMap((session): Held[] => {
		const entry = bySession.get(session.id);
		if (entry === undefined || session.hostedIn !== undefined) return [];
		const known = know(entry, session);
		return [{ session, isSettled: known.isSettled, about: known.about, clone: workerCloneOf(entry, known.heads) }];
	});
};

type Facts = { readonly held: Held; readonly now: number; readonly hasWords: boolean };
type Verdict = "retires" | "stays";

const lastMovedAt = (session: RetiringSession): number => Date.parse(session.lastActiveAt ?? session.createdAt ?? "");

const isAskingOf = (session: RetiringSession): boolean => {
	const conversation = session.conversation;
	return conversation !== undefined && ((conversation.pendingRequests ?? 0) > 0 || conversation.asks.waiting > 0 || conversation.status === "waiting");
};

const isUnbegun = (session: RetiringSession): boolean => session.conversation?.status === "failed" && session.conversation.turnEnd === undefined;

const { check, branch, otherwise, table, show } = engineFor<Facts>();
const isLead = check("lead", "it is not a lead or long-lived session", ({ held }) => isLeadSession(held.session));
const isAsking = check("asking", "it waits on no answer", ({ held }) => isAskingOf(held.session));
const isRefusedStart = check("refused start", "it has run", ({ held, hasWords }) => isUnbegun(held.session) && !hasWords);
const isAlive = check("alive", "its program has stopped", ({ held }) => held.session.alive);
const isSettled = check("settled", "its work is not settled", ({ held }) => held.isSettled);
const isIdle = check("idle", "it moved within three days", ({ held, now }) => now - lastMovedAt(held.session) >= RETIREMENT_IDLE_MS);

const RETIREMENT = table<Verdict>([
	branch("a lead stays", [isLead], () => "stays"),
	branch("a session waiting on an answer stays", [isAsking], () => "stays"),
	branch("a refused start retires", [isRefusedStart], () => "retires"),
	branch("a live session stays", [isAlive], () => "stays"),
	branch("settled work retires", [isSettled], () => "retires"),
	branch("idle retires", [isIdle], () => "retires"),
], otherwise("live work stays", () => "stays"));

type RetiringTend = Pick<Tend, "board"> & { readonly sessions: Pick<Tend["sessions"], "archive" | "transcript"> };

type Reading = { readonly key: string; readonly unsaved: string | null; readonly at: number };
type Backoff = { readonly failures: number; readonly notBefore: number };

const keyOf = (held: Held, clone: Clone): string => JSON.stringify([clone.cwd, clone.heads, held.session.lastActiveAt ?? null, held.session.inputRevision ?? null]);

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const lineOf = ({ held, unsaved }: Kept): string =>
	`<li><a data-board-session="${escaped(held.session.id)}" class="tend-chip">${escaped(held.session.callsign)}</a> · ${escaped(held.about)} · ${escaped(unsaved)}</li>`;

/** The lead's page of sessions kept for unsaved work, or "" when none is. */
const pageOf = (kept: readonly Kept[]): string =>
	kept.length === 0 ? "" : `<h1>Kept: their clones hold work not on GitHub</h1><ul>${kept.map(lineOf).join("")}</ul>`;

type PageShape = { readonly id: string; readonly kind: string; readonly x?: number; readonly y?: number; readonly w?: number; readonly h?: number; readonly html?: string };

const removalOf = (standing: PageShape | undefined): BoardOp[] => (standing === undefined ? [] : [{ op: "remove", id: UNSAVED_PAGE }]);

const drawingOf = (station: string, revision: number, standing: PageShape | undefined, html: string): BoardOp[] => {
	const page = { id: UNSAVED_PAGE, kind: "html" as const, x: standing?.x ?? 0, y: standing?.y ?? 0, w: standing?.w ?? 900, h: standing?.h ?? 360, html, drawnBy: station };
	const named: BoardOp[] = revision === 0 ? [{ op: "rename", name: UNSAVED_BOARD_NAME }] : [];
	return [...named, standing === undefined ? { op: "add", shape: page } : { op: "replace", shape: page }];
};

/** One line per kept session on the lead's own page, drawn by the station:
 *  a pass that reads as the page already does writes nothing, and the page
 *  leaves once no session is kept, or once another session leads. */
const createUnsavedPage = (station: string) => {
	const drawn = new Map<string, string>();
	let lastLead: string | null = null;
	const keep = async (tend: RetiringTend, lead: string, kept: readonly Kept[]): Promise<void> => {
		const html = pageOf(kept);
		if (drawn.get(lead) === html) return;
		const board = await readWholeBoard(tend, { session: lead, board: UNSAVED_BOARD });
		const standing = board.shapes.find((shape) => shape.id === UNSAVED_PAGE) as PageShape | undefined;
		const ops = html === "" ? removalOf(standing) : drawingOf(station, board.revision, standing, html);
		if (ops.length > 0 && standing?.html !== html) await tend.board.patch({ session: lead, board: UNSAVED_BOARD, ops, ...(board.revision === 0 ? { create: true } : {}) });
		drawn.set(lead, html);
	};
	return async (tend: RetiringTend, lead: string | null, kept: readonly Kept[]): Promise<void> => {
		const left = lastLead !== null && lastLead !== lead ? lastLead : null;
		lastLead = lead;
		if (left !== null) {
			await keep(tend, left, []);
			drawn.delete(left);
		}
		if (lead !== null) await keep(tend, lead, kept);
	};
};

const inGroups = async <T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> => {
	const done: R[] = [];
	for (let at = 0; at < items.length; at += size) done.push(...(await Promise.all(items.slice(at, at + size).map(run))));
	return done;
};

/** The one rule a station's dead sessions archive by. A session archives
 *  itself once it is not a lead, waits on no answer, and either never ran,
 *  or has stopped and has settled work or sat three days; but never while
 *  its clone holds work GitHub does not: that session stays, with one line
 *  on the lead's page. */
export const createSessionRetirement = <Handle extends RetiringTend>({ station, now, warn, roster, commandsOf, isLead: isStationLead }: {
	station: string;
	now: () => number;
	warn: (line: string) => void;
	roster: { entries(): Promise<readonly RosterEntry[]> };
	commandsOf: (tend: Handle) => ManagedCommandRunner;
	isLead: (session: RetiringSession) => boolean;
}) => {
	const readings = new Map<string, Reading>();
	const spoken = new Map<string, { readonly revision: number | null; readonly hasWords: boolean }>();
	const backoffs = new Map<string, Backoff>();
	const keepPage = createUnsavedPage(station);

	const hasWordsOf = async (tend: Handle, session: RetiringSession): Promise<boolean> => {
		if (!isUnbegun(session)) return true;
		const revision = session.inputRevision ?? null;
		const standing = spoken.get(session.id);
		if (standing !== undefined && standing.revision === revision) return standing.hasWords;
		const hasWords = await tend.sessions.transcript({ id: session.id }).then((read) => read.items.length > 0, () => true);
		spoken.set(session.id, { revision, hasWords });
		return hasWords;
	};

	const unsavedOf = async (runner: ManagedCommandRunner, held: Held, at: number): Promise<string | null> => {
		const clone = held.clone;
		if (clone === null) return null;
		const key = keyOf(held, clone);
		const standing = readings.get(held.session.id);
		const isFresh = standing !== undefined && standing.key === key && (standing.unsaved === null || at - standing.at < UNSAVED_RECHECK_MS);
		if (isFresh) return standing.unsaved;
		const unsaved = await unsavedWorkIn(runner, clone);
		readings.set(held.session.id, { key, unsaved, at });
		return unsaved;
	};

	const isBackingOff = (id: string, at: number): boolean => (backoffs.get(id)?.notBefore ?? 0) > at;

	const failed = (id: string, at: number, reason: unknown): void => {
		const failures = (backoffs.get(id)?.failures ?? 0) + 1;
		backoffs.set(id, { failures, notBefore: at + Math.min(ARCHIVE_RETRY_FIRST_MS * 2 ** (failures - 1), ARCHIVE_RETRY_LONGEST_MS) });
		warn(`could not archive ${id}: ${messageOf(reason)}`);
	};

	/** One pass over the sessions a station owns: its roster's, each known
	 *  through `know`, and any others it holds as `also`. The lead's page follows. */
	const pass = async <S extends RetiringSession>(tend: Handle, sessions: readonly S[], input: { readonly know: (entry: RosterEntry, session: S) => Known; readonly also: readonly Held[] }): Promise<{ archived: string[]; kept: Kept[] }> => {
		const at = now();
		const runner = commandsOf(tend);
		const held = [...input.also, ...heldOnRoster(sessions, await roster.entries(), input.know)];
		const verdicts = await Promise.all(held.map(async (each) => ({ held: each, verdict: show(RETIREMENT, { held: each, now: at, hasWords: await hasWordsOf(tend, each.session) }).value })));
		const due = verdicts.filter((each) => each.verdict === "retires" && !isBackingOff(each.held.session.id, at)).map((each) => each.held);
		const read = await inGroups(due, CLONES_AT_ONCE, async (each) => ({ held: each, unsaved: await unsavedOf(runner, each, at) }));
		const clean = read.filter((each) => each.unsaved === null).map((each) => each.held.session.id);
		const kept = read.flatMap((each): Kept[] => (each.unsaved === null ? [] : [{ held: each.held, unsaved: each.unsaved }]));
		const archives = await Promise.allSettled(clean.map((id) => tend.sessions.archive(id)));
		archives.forEach((archive, index) => {
			if (archive.status === "rejected") failed(clean[index]!, at, archive.reason);
			else backoffs.delete(clean[index]!);
		});
		const standing = new Set(held.map((each) => each.session.id));
		for (const record of [readings, spoken, backoffs]) for (const id of record.keys()) if (!standing.has(id)) record.delete(id);
		const lead = sessions.find(isStationLead)?.id ?? null;
		await keepPage(tend, lead, kept).catch((error: unknown) => warn(`the lead's page of unsaved work could not be drawn: ${messageOf(error)}`));
		return { archived: clean.filter((_, index) => archives[index]!.status === "fulfilled"), kept };
	};

	return { pass };
};
