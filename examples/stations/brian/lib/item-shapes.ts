
import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { clip, oneLine } from "./text";

export type ItemTicket = { id: string; key: string; title: string; isDone: boolean };
type Placed = { url: string; repository: string };
export type SpecState = "none" | "speccing" | "specced";
export const SPEC_STATES: readonly SpecState[] = ["none", "speccing", "specced"];
export type Readiness = { spec?: SpecState; specSessionId?: string; isSpecWaiting?: boolean; blockedBy?: string[] };
export type Item = ({ kind: "ticket" } & ItemTicket & Placed & Readiness) | ({ kind: "project"; tickets: ItemTicket[] } & ItemTicket & Placed);
export type Items = { source: string; publishedAt: number; items: Item[] };

export const NO_ITEMS: Items = { source: "", publishedAt: 0, items: [] };
export const ITEMS_AT_MOST = 500;
export const TICKETS_AT_MOST = 100;
export const TITLE_AT_MOST = 200;
export const BLOCKERS_AT_MOST = 50;
const ID_AT_MOST = 200;
const KEY_AT_MOST = 64;
const URL_AT_MOST = 2048;
const REPOSITORY_AT_MOST = 200;
const NO_URL = "";
const NO_REPOSITORY = "";
export const ITEMS_FILE = "items.json";

export const RESOLVE_NAME = "resolve-name";
export type ResolveName = { words: string };
export type Resolved = { item: Item | null; source: string };
export const FILE_TICKET = "file-ticket";
export type FileTicket = { title: string };
const NOT_RESOLVED: Resolved = { item: null, source: "" };
export const FILE_AND_SPEC = "file-and-spec";
export type FileAndSpec = { title: string; notes?: string; repository?: string };
export type FiledAndSpeccing = Resolved & { sessionId: string };
export const WITHDRAW_TICKET = "withdraw-ticket";
export type WithdrawTicket = { key: string };
export type Withdrawn = { withdrawn: string };
export const UNBLOCK = "unblock";
export const REBLOCK = "reblock";
export type Blocking = { key: string; blockedBy: string };
export type Unblocked = { unblocked: string };
export type Reblocked = { reblocked: string };
export const REQUEST_AT_MOST_BYTES = 16 * 1024;
const SESSION_ID_AT_MOST = 200;

const lineOf = (text: string): string => clip(oneLine(text), TITLE_AT_MOST);

const boundedTicket = (ticket: ItemTicket): ItemTicket => ({ id: ticket.id, key: ticket.key, title: lineOf(ticket.title), isDone: ticket.isDone });

const boundedReadiness = ({ spec, specSessionId, isSpecWaiting, blockedBy }: Readiness): Readiness => ({
	...(spec === undefined ? {} : { spec }),
	...(specSessionId === undefined ? {} : { specSessionId }),
	...(isSpecWaiting === true ? { isSpecWaiting } : {}),
	...(blockedBy === undefined ? {} : { blockedBy: blockedBy.slice(0, BLOCKERS_AT_MOST) }),
});

const boundedItem = (item: Item): Item =>
	item.kind === "project"
		? { ...boundedTicket(item), kind: "project", url: item.url, repository: item.repository, tickets: item.tickets.slice(0, TICKETS_AT_MOST).map(boundedTicket) }
		: { ...boundedTicket(item), kind: "ticket", url: item.url, repository: item.repository, ...boundedReadiness(item) };

export const boundedItems = (items: Items): Items => ({ source: lineOf(items.source), publishedAt: items.publishedAt, items: items.items.slice(0, ITEMS_AT_MOST).map(boundedItem) });

export const encodeItems = (items: Items) => ({ ...items, publishedAt: new Date(items.publishedAt).toISOString() });

const isKey = (value: unknown): value is string => isString(value) && value.length <= KEY_AT_MOST;
const isTitle = (value: unknown): value is string => isString(value) && value.length <= TITLE_AT_MOST;

const isTicket = (value: unknown): value is ItemTicket =>
	isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isKey(value.key) && isTitle(value.title) && typeof value.isDone === "boolean";

const isProjectShape = (value: Record<string, unknown>): boolean =>
	value.kind === "project" && Array.isArray(value.tickets) && value.tickets.length <= TICKETS_AT_MOST && value.tickets.every(isTicket);

const isUrl = (value: unknown): value is string => isString(value) && value.length <= URL_AT_MOST && (value === NO_URL || /^https?:\/\//.test(value));

const hasLinkOrNone = (value: Record<string, unknown>): boolean => value.url === undefined || isUrl(value.url);

const isRepository = (value: unknown): value is string => value === NO_REPOSITORY || boundedLine(value, REPOSITORY_AT_MOST);

const hasRepositoryOrNone = (value: Record<string, unknown>): boolean => value.repository === undefined || isRepository(value.repository);

const isSpecState = (value: unknown): value is SpecState => SPEC_STATES.includes(value as SpecState);
const isBlockers = (value: unknown): value is string[] => Array.isArray(value) && value.length <= BLOCKERS_AT_MOST && value.every(isKey);

const hasReadinessOrNone = (value: Record<string, unknown>): boolean =>
	(value.spec === undefined || isSpecState(value.spec)) &&
	(value.specSessionId === undefined || boundedLine(value.specSessionId, SESSION_ID_AT_MOST)) &&
	(value.isSpecWaiting === undefined || typeof value.isSpecWaiting === "boolean") &&
	(value.blockedBy === undefined || isBlockers(value.blockedBy));

type WrittenItem = Record<string, unknown> & ItemTicket;

const isItem = (value: unknown): value is WrittenItem =>
	isRecord(value) && hasLinkOrNone(value) && hasRepositoryOrNone(value) && hasReadinessOrNone(value) && (value.kind === "ticket" || isProjectShape(value)) && isTicket(value);

const itemOf = (value: WrittenItem): Item =>
	boundedItem({ ...value, url: isUrl(value.url) ? value.url : NO_URL, repository: isRepository(value.repository) ? value.repository : NO_REPOSITORY } as Item);

export const decodeItems = (value: unknown): Items => {
	if (!isRecord(value) || !isTitle(value.source) || !isTimestamp(value.publishedAt) || !Array.isArray(value.items)) throw new Error("Not published items.");
	if (value.items.length > ITEMS_AT_MOST || !value.items.every(isItem)) throw new Error("Not published items.");
	return { source: value.source, publishedAt: Date.parse(value.publishedAt), items: value.items.map(itemOf) };
};

export const decodeResolved = (value: unknown): Resolved => {
	if (!isRecord(value) || !isTitle(value.source)) return NOT_RESOLVED;
	if (value.item === null) return { item: null, source: value.source };
	return isItem(value.item) ? { item: itemOf(value.item), source: value.source } : NOT_RESOLVED;
};

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

const isNotes = (value: unknown): boolean => value === undefined || isString(value);

const isFileAndSpec = (value: unknown): value is FileAndSpec =>
	isRecord(value) && boundedLine(value.title, TITLE_AT_MOST) && isNotes(value.notes) &&
	(value.repository === undefined || boundedLine(value.repository, REPOSITORY_AT_MOST)) && bytesOf(value) <= REQUEST_AT_MOST_BYTES;

export const fileAndSpecOf = (input: FileAndSpec): FileAndSpec => {
	const title = lineOf(input.title);
	if (title === "") throw new Error("A ticket's title needs some words.");
	const notes = input.notes?.trim() ?? "";
	const repository = input.repository?.trim() ?? "";
	const encoded: FileAndSpec = { title, ...(notes === "" ? {} : { notes }), ...(repository === "" ? {} : { repository }) };
	if (!isFileAndSpec(encoded)) throw new Error(`A file-and-spec request carries at most ${REQUEST_AT_MOST_BYTES / 1024} KiB: say less in the notes.`);
	return encoded;
};

export const decodeFileAndSpec = (value: unknown): FileAndSpec | null => {
	if (!isFileAndSpec(value)) return null;
	return { title: value.title, ...(value.notes === undefined ? {} : { notes: value.notes }), ...(value.repository === undefined ? {} : { repository: value.repository }) };
};

export const decodeFiledAndSpeccing = (value: unknown): FiledAndSpeccing | null => {
	if (!isRecord(value) || !boundedLine(value.sessionId, SESSION_ID_AT_MOST) || !isRecord(value.item) || value.item.kind !== "ticket") return null;
	const resolved = decodeResolved(value);
	return resolved.item === null ? null : { ...resolved, sessionId: value.sessionId };
};

export const decodeWithdrawTicket = (value: unknown): WithdrawTicket | null =>
	isRecord(value) && Object.keys(value).length === 1 && boundedLine(value.key, KEY_AT_MOST) ? { key: value.key } : null;

export const decodeWithdrawn = (value: unknown): Withdrawn | null =>
	isRecord(value) && boundedLine(value.withdrawn, KEY_AT_MOST) ? { withdrawn: value.withdrawn } : null;

export const decodeBlocking = (value: unknown): Blocking | null =>
	isRecord(value) && Object.keys(value).length === 2 && boundedLine(value.key, KEY_AT_MOST) && boundedLine(value.blockedBy, KEY_AT_MOST) && value.key !== value.blockedBy
		? { key: value.key, blockedBy: value.blockedBy }
		: null;

export const decodeUnblocked = (value: unknown): Unblocked | null =>
	isRecord(value) && boundedLine(value.unblocked, KEY_AT_MOST) ? { unblocked: value.unblocked } : null;

export const decodeReblocked = (value: unknown): Reblocked | null =>
	isRecord(value) && boundedLine(value.reblocked, KEY_AT_MOST) ? { reblocked: value.reblocked } : null;
