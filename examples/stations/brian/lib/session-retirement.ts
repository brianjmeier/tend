import type { BoardOp, Tend } from "tend";
import { readWholeBoard } from "tend/kit";

import { messageOf } from "./errors";
import { isLeadSession } from "./lead-ref";
import type { RosterEntry } from "./roster-entry";
import { engineFor } from "./rules-engine";
import { sessionLife, type LifeSession, type RowLife } from "./session-life";
import { summaryLineOf } from "./text";
import type { Clone } from "./unsaved-work";

export type { Clone } from "./unsaved-work";

/** How long a dead session may sit untouched before it archives itself, settled or not. */
export const RETIREMENT_IDLE_MS = 3 * 24 * 60 * 60 * 1000;

/** How long a clone found holding unsaved work waits before it is read again, unless its session moves first. */
export const UNSAVED_RECHECK_MS = 10 * 60_000;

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
	readonly conversation?: LifeSession["conversation"] & { readonly turnEnd?: { readonly kind: string } };
};

/** One session a station owns, with what the station knows of it: whether
 *  its work is settled, what it worked on, and its own clone, if any. */
export type Held = { readonly session: RetiringSession; readonly isSettled: boolean; readonly about: string; readonly clone: Clone | null };

/** What a station knows of a Worker its roster holds. */
export type Known = { readonly isSettled: boolean; readonly about: string; readonly heads: readonly string[] };

/** A session kept on the board because its clone holds work not on GitHub. */
export type Kept = { readonly held: Held; readonly unsaved: string };

/** What a clone holds that GitHub does not, read through the station's own command runner, or null when nothing. */
export type UnsavedIn = (clone: Clone) => Promise<string | null>;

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

/** The station's own sessions its roster holds, each with what the station knows of it. */
export const heldOnRoster = <S extends RetiringSession & { readonly hostedIn?: string }>(sessions: readonly S[], entries: readonly RosterEntry[], know: (entry: RosterEntry, session: S) => Known): Held[] => {
	const bySession = new Map(entries.flatMap((entry) => (entry.sessionId === undefined ? [] : [[entry.sessionId, entry] as const])));
	return sessions.flatMap((session): Held[] => {
		const entry = bySession.get(session.id);
		if (entry === undefined || session.hostedIn !== undefined) return [];
		const known = know(entry, session);
		return [{ session, isSettled: known.isSettled, about: known.about, clone: workerCloneOf(entry, known.heads) }];
	});
};

type Facts = { readonly held: Held; readonly now: number };
type Verdict = "retires" | "stays";

const MID_TURN: readonly RowLife[] = ["working", "stopping", "queued"];

const lastMovedAt = (session: RetiringSession): number => Date.parse(session.lastActiveAt ?? session.createdAt ?? "");

const { check, branch, otherwise, table, show } = engineFor<Facts>();
const isLead = check("lead", "it is not a lead or long-lived session", ({ held }) => isLeadSession(held.session));
const isMidTurn = check("mid-turn", "its turn is not running", ({ held }) => MID_TURN.includes(sessionLife(held.session)));
const isRefusedStart = check("refused start", "it has run", ({ held }) => held.session.conversation?.status === "failed" && held.session.conversation.turnEnd === undefined);
const isSettled = check("settled", "its work is not settled", ({ held }) => held.isSettled);
const isIdle = check("idle", "it moved within three days", ({ held, now }) => now - lastMovedAt(held.session) >= RETIREMENT_IDLE_MS);

const RETIREMENT = table<Verdict>([
	branch("a lead stays", [isLead], () => "stays"),
	branch("mid-turn stays", [isMidTurn], () => "stays"),
	branch("a refused start retires", [isRefusedStart], () => "retires"),
	branch("settled work retires", [isSettled], () => "retires"),
	branch("idle retires", [isIdle], () => "retires"),
], otherwise("live work stays", () => "stays"));

type RetiringTend = Pick<Tend, "board"> & { readonly sessions: Pick<Tend["sessions"], "archive"> };

type Reading = { readonly key: string; readonly unsaved: string | null; readonly at: number };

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
 *  leaves once no session is kept. */
const createUnsavedPage = (station: string) => {
	const drawn = new Map<string, string>();
	return async (tend: RetiringTend, lead: string, kept: readonly Kept[]): Promise<void> => {
		const html = pageOf(kept);
		if (drawn.get(lead) === html) return;
		const board = await readWholeBoard(tend, { session: lead, board: UNSAVED_BOARD });
		const standing = board.shapes.find((shape) => shape.id === UNSAVED_PAGE) as PageShape | undefined;
		const ops = html === "" ? removalOf(standing) : drawingOf(station, board.revision, standing, html);
		if (ops.length > 0 && standing?.html !== html) await tend.board.patch({ session: lead, board: UNSAVED_BOARD, ops, ...(board.revision === 0 ? { create: true } : {}) });
		drawn.set(lead, html);
	};
};

/** The one rule a station's dead sessions archive by. A session archives
 *  itself once it is not a lead, not mid-turn, and either never ran, has
 *  settled work, or sat three days; but never while its clone holds work
 *  GitHub does not: that session stays, with one line on the lead's page. */
export const createSessionRetirement = ({ station, now, warn }: {
	station: string;
	now: () => number;
	warn: (line: string) => void;
}) => {
	const readings = new Map<string, Reading>();
	const keepPage = createUnsavedPage(station);

	const unsavedOf = async (held: Held, at: number, unsavedIn: UnsavedIn): Promise<string | null> => {
		const clone = held.clone;
		if (clone === null) return null;
		const key = keyOf(held, clone);
		const standing = readings.get(held.session.id);
		const isFresh = standing !== undefined && standing.key === key && (standing.unsaved === null || at - standing.at < UNSAVED_RECHECK_MS);
		if (isFresh) return standing.unsaved;
		const unsaved = await unsavedIn(clone);
		readings.set(held.session.id, { key, unsaved, at });
		return unsaved;
	};

	/** One pass over the sessions a station owns; the lead's page follows. */
	const pass = async (tend: RetiringTend, input: { readonly held: readonly Held[]; readonly lead: string | null; readonly unsavedIn: UnsavedIn }): Promise<{ archived: string[]; kept: Kept[] }> => {
		const at = now();
		const due = input.held.filter((held) => show(RETIREMENT, { held, now: at }).value === "retires");
		const read = await Promise.all(due.map(async (held) => ({ held, unsaved: await unsavedOf(held, at, input.unsavedIn) })));
		const clean = read.filter((each) => each.unsaved === null).map((each) => each.held.session.id);
		const kept = read.flatMap((each): Kept[] => (each.unsaved === null ? [] : [{ held: each.held, unsaved: each.unsaved }]));
		const archives = await Promise.allSettled(clean.map((id) => tend.sessions.archive(id)));
		archives.forEach((archive, index) => { if (archive.status === "rejected") warn(`could not archive ${clean[index]}: ${messageOf(archive.reason)}`); });
		const standing = new Set(input.held.map((held) => held.session.id));
		for (const id of readings.keys()) if (!standing.has(id)) readings.delete(id);
		if (input.lead !== null) await keepPage(tend, input.lead, kept).catch((error: unknown) => warn(`the lead's page of unsaved work could not be drawn: ${messageOf(error)}`));
		return { archived: clean.filter((_, index) => archives[index]!.status === "fulfilled"), kept };
	};

	return { pass };
};
