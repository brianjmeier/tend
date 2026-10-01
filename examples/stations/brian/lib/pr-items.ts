// pr-items.ts — what PRs publishes of its pull requests for other stations to read: per PR its number, repository, title and link, the state it stands in as PRs' own rows say it, the stack it sits in, the lane sessions PRs holds on it, draft or not, merged or not, closed without merging or not, auto merge on or off, whether Brian wrote it, when its head last moved, and — while a land stands on it — what the land waits on; and each land PRs holds, how it stands or how it ended. PRs owns every word here; a reader interprets nothing and places the reason beside its own rows. One durable file under PRs' state root, written on its tick and bounded; a reader marks it missing, fresh or stale. Imports decode, durable-file, private-state, text.

import { join } from "node:path";

import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { stateRoot } from "./private-state";
import { clip } from "./text";

/** `root` is the stack's bottom PR, `position` 0 for the root and one more per PR above it, `parent` the PR it is stacked on. */
export type PrStack = { root: number; position: number; parent: number | null };
/** A lane worker PRs holds on a PR — `fix`, `review`, `self-review`, `nudge`, `held-reply`, `cleanup` — by the session a reader opens; `isAlive` while PRs last saw it running. */
export type PrSession = { lane: string; sessionId: string; isAlive: boolean };
/** `reason` is the row's words — `Merge · auto merge on`, `Fix ready · held: …`, `reviewing`, `Merged`; `landing` the land's words on this PR — `Landing · #12 next`, `Waiting · after #11`, `Held · CI · failing`, `Merged`, `Landed` on a landed stack's root — none while no land holds it. A merged PR is listed only while a land that merged it is kept, until Brian clears it; its stack is the land's. A PR closed without merging is listed while it was closed lately (PRs bounds how lately), `reason` `Closed`, `isClosed` true, standing alone at its own stack's root; its `updatedAt` is when it was closed. `isClosed` is absent from a file written before PRs published closed PRs, which read as not closed. `updatedAt` is when the head last moved, or for a merged PR when PRs last read GitHub. `sessions`, the running one first, then the most lately active; absent where PRs did not say — a merged PR, or a file written before it published them. */
export type PrItem = {
	number: number;
	repository: string;
	title: string;
	url: string;
	reason: string;
	stack: PrStack;
	isDraft: boolean;
	isMerged: boolean;
	isClosed?: boolean;
	isAutoMergeOn: boolean;
	isMine: boolean;
	landing: string | null;
	updatedAt: number;
	sessions?: PrSession[];
};
export type PrLandState = "Landing" | "Landed" | "Held" | "Cancelled";
/** A land PRs holds, bottom first: `Landing` while it stands; it ends by itself as `Landed` once every PR merged, or `Held` when it cannot go on, `reason` naming the PR and why — `#12 CI · failing`; `Cancelled` when Brian withdrew it after a PR of it merged. `endedAt` is when it ended. Kept until Brian clears it. */
export type PrLand = { root: number; prs: number[]; state: PrLandState; reason: string; endedAt: number | null };
/** `publishedAt` is when PRs last read GitHub: 0 when nothing was ever published. */
export type PrItems = { repository: string; publishedAt: number; items: PrItem[]; lands: PrLand[] };
export type PrFeed = PrItems & { status: "missing" | "fresh" | "stale" };

export const NO_PR_ITEMS: PrItems = { repository: "", publishedAt: 0, items: [], lands: [] };
export const PR_ITEMS_FILE = "pr-items.json";
export const PR_ITEMS_AT_MOST = 500;
export const PR_LANDS_AT_MOST = 100;
const VERSION = 2;
const LAND_STATES: readonly PrLandState[] = ["Landing", "Landed", "Held", "Cancelled"];
const TITLE_AT_MOST = 200;
const REASON_AT_MOST = 300;
const REPOSITORY_AT_MOST = 200;
const URL_AT_MOST = 2048;
const SESSIONS_AT_MOST = 20;
const LANE_AT_MOST = 40;
const SESSION_ID_AT_MOST = 200;
/* GitHub is read every one to four minutes, slower under the budget's floor; past this the read is not today's picture. */
export const PR_ITEMS_STALE_MS = 15 * 60_000;
const SKEW_MS = 5_000;

export const prItemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), PR_ITEMS_FILE);

const lineOf = (text: string, most: number): string => clip(text.replace(/\s+/g, " ").trim(), most);

const boundedSessions = (item: PrItem): Pick<PrItem, "sessions"> => item.sessions === undefined ? {} : { sessions: item.sessions.slice(0, SESSIONS_AT_MOST) };

const boundedItem = (item: PrItem): PrItem => ({ ...item, ...boundedSessions(item), title: lineOf(item.title, TITLE_AT_MOST), reason: lineOf(item.reason, REASON_AT_MOST), landing: item.landing === null ? null : lineOf(item.landing, REASON_AT_MOST) });

const boundedLand = (land: PrLand): PrLand => ({ ...land, prs: land.prs.slice(0, PR_ITEMS_AT_MOST), reason: lineOf(land.reason, REASON_AT_MOST) });

export const boundedPrItems = (items: PrItems): PrItems => ({ repository: items.repository, publishedAt: items.publishedAt, items: items.items.slice(0, PR_ITEMS_AT_MOST).map(boundedItem), lands: items.lands.slice(0, PR_LANDS_AT_MOST).map(boundedLand) });

const iso = (at: number): string => new Date(at).toISOString();

export const encodePrItems = (items: PrItems) => {
	const bounded = boundedPrItems(items);
	return {
		version: VERSION, repository: bounded.repository, publishedAt: iso(bounded.publishedAt), items: bounded.items.map((item) => ({ ...item, updatedAt: iso(item.updatedAt) })),
		lands: bounded.lands.map((land) => ({ ...land, endedAt: land.endedAt === null ? null : iso(land.endedAt) })),
	};
};

export const publishPrItems = (path: string, items: PrItems): Promise<void> => saveDurableFile(path, encodePrItems(items));

const SHAPE = "Not published pull requests.";
const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isText = (value: unknown, most: number): value is string => isString(value) && value.length <= most;
const isUrl = (value: unknown): value is string => isText(value, URL_AT_MOST) && /^https?:\/\//.test(value);
const isStack = (value: unknown): value is PrStack =>
	isRecord(value) && isNumber(value.root) && Number.isSafeInteger(value.position) && (value.position as number) >= 0 && (value.parent === null || isNumber(value.parent));

export const isPrSession = (value: unknown): value is PrSession =>
	isRecord(value) && boundedLine(value.lane, LANE_AT_MOST) && boundedLine(value.sessionId, SESSION_ID_AT_MOST) && typeof value.isAlive === "boolean";
const isFlagOrAbsent = (value: unknown): boolean => value === undefined || typeof value === "boolean";
const isSessions = (value: unknown): boolean => value === undefined || (Array.isArray(value) && value.length <= SESSIONS_AT_MOST && value.every(isPrSession));

const isItem = (value: unknown): boolean =>
	isRecord(value) && isNumber(value.number) && boundedLine(value.repository, REPOSITORY_AT_MOST) && isText(value.title, TITLE_AT_MOST) && isUrl(value.url) &&
	isText(value.reason, REASON_AT_MOST) && isStack(value.stack) && typeof value.isDraft === "boolean" && typeof value.isMerged === "boolean" && isFlagOrAbsent(value.isClosed) && typeof value.isAutoMergeOn === "boolean" &&
	typeof value.isMine === "boolean" && (value.landing === null || isText(value.landing, REASON_AT_MOST)) && isTimestamp(value.updatedAt) && isSessions(value.sessions);

const sessionsOf = (value: unknown): Pick<PrItem, "sessions"> =>
	value === undefined ? {} : { sessions: (value as PrSession[]).map((session) => ({ lane: session.lane, sessionId: session.sessionId, isAlive: session.isAlive })) };

const itemOf = (value: Record<string, unknown>): PrItem => {
	const stack = value.stack as PrStack;
	return {
		number: value.number as number, repository: value.repository as string, title: value.title as string, url: value.url as string,
		reason: value.reason as string, stack: { root: stack.root, position: stack.position, parent: stack.parent },
		isDraft: value.isDraft as boolean, isMerged: value.isMerged as boolean, ...(value.isClosed === undefined ? {} : { isClosed: value.isClosed as boolean }), isAutoMergeOn: value.isAutoMergeOn as boolean, isMine: value.isMine as boolean,
		landing: value.landing as string | null, updatedAt: Date.parse(value.updatedAt as string), ...sessionsOf(value.sessions),
	};
};

const isLand = (value: unknown): boolean =>
	isRecord(value) && isNumber(value.root) && Array.isArray(value.prs) && value.prs.length > 0 && value.prs.length <= PR_ITEMS_AT_MOST && value.prs.every(isNumber) &&
	LAND_STATES.includes(value.state as PrLandState) && isText(value.reason, REASON_AT_MOST) && (value.endedAt === null || isTimestamp(value.endedAt));

const landOf = (value: Record<string, unknown>): PrLand => ({
	root: value.root as number, prs: [...(value.prs as number[])], state: value.state as PrLandState, reason: value.reason as string,
	endedAt: value.endedAt === null ? null : Date.parse(value.endedAt as string),
});

export const decodePrItems = (value: unknown): PrItems => {
	if (!isRecord(value) || value.version !== VERSION || !isText(value.repository, REPOSITORY_AT_MOST) || !isTimestamp(value.publishedAt) || !Array.isArray(value.items) || !Array.isArray(value.lands)) throw new Error(SHAPE);
	if (value.items.length > PR_ITEMS_AT_MOST || !value.items.every(isItem) || value.lands.length > PR_LANDS_AT_MOST || !value.lands.every(isLand)) throw new Error(SHAPE);
	return { repository: value.repository, publishedAt: Date.parse(value.publishedAt), items: (value.items as Record<string, unknown>[]).map(itemOf), lands: (value.lands as Record<string, unknown>[]).map(landOf) };
};

const statusOf = (publishedAt: number, now: number): PrFeed["status"] =>
	publishedAt > now + SKEW_MS || now - publishedAt > PR_ITEMS_STALE_MS ? "stale" : "fresh";

/** What PRs last wrote, and whether it is today's picture: nothing written, or a file that does not read as one, is missing; a read older than a quarter hour, or from the future, is stale. */
export const readPrItems = async (path: string, now: number = Date.now()): Promise<PrFeed> => {
	const loaded = await loadDurableFile(path, { decode: decodePrItems, missing: () => NO_PR_ITEMS });
	if (!loaded.ok || loaded.value.publishedAt === 0) return { ...NO_PR_ITEMS, status: "missing" };
	return { ...loaded.value, status: statusOf(loaded.value.publishedAt, now) };
};
