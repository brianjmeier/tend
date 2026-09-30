// published-items.ts — what a station publishes of its items for other stations to name things by: tickets and projects, each with an opaque id, the key it prints, a title, done or not, the link the source opens it at and the repository the publisher works it in, a project's tickets inside it, a ticket's spec state, whether its spec conversation waits on Brian, and its blockers when the publisher says, the source's label, and when the source was read. The publisher owns every mapping into this shape; a reader interprets nothing. One durable file under the publisher's state root, written on its tick and bounded; `resolve-name` asks the publisher, through tend.requests, whether some words name one of its items, `file-ticket` asks it to file some words as a ticket, `file-and-spec` asks it to file one and open a spec conversation with Brian about it, and `withdraw-ticket` asks it to take back a ticket it filed for the asker, and `unblock` and `reblock` ask it to take away or put back what makes one of its tickets block another. Imports decode, durable-file, private-state, text.

import { join } from "node:path";

import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { stateRoot } from "./private-state";
import { clip } from "./text";

export type ItemTicket = { id: string; key: string; title: string; isDone: boolean };
/** `url` is where the source opens the item, a web address; `repository` is the repository the publisher works it in, by the name its workers are cloned under; each empty when there is none. */
type Placed = { url: string; repository: string };
/** How far a ticket's spec stands: none, being specced (a conversation or a worker on it), or specced. */
export type SpecState = "none" | "speccing" | "specced";
export const SPEC_STATES: readonly SpecState[] = ["none", "speccing", "specced"];
/** What a publisher that knows says of a ticket's readiness; absent when it says nothing (one written before tickets said so). `specSessionId` is the session the spec is being written in, when there is one to open; `isSpecWaiting` true while that conversation rests waiting on Brian's reply; `blockedBy` the keys of the open tickets that block it. */
export type Readiness = { spec?: SpecState; specSessionId?: string; isSpecWaiting?: boolean; blockedBy?: string[] };
export type Item = ({ kind: "ticket" } & ItemTicket & Placed & Readiness) | ({ kind: "project"; tickets: ItemTicket[] } & ItemTicket & Placed);
/** `publishedAt` is when the publisher last read its source: 0 when nothing was ever published. */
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

/** The request a reader opens with the publisher (tend.requests): do these words name one of your items? */
export const RESOLVE_NAME = "resolve-name";
export type ResolveName = { words: string };
export type Resolved = { item: Item | null; source: string };
/** The request a reader opens with the publisher (tend.requests) once Brian pressed for it: file these words as a ticket of yours. The answer is a `Resolved` naming the ticket filed. */
export const FILE_TICKET = "file-ticket";
export type FileTicket = { title: string };
const NOT_RESOLVED: Resolved = { item: null, source: "" };
/** The request a reader opens with the publisher (tend.requests) once Brian pressed for it: file this ticket, then open a spec conversation with him about it, seeded with the notes, reading `repository` (the publisher's own when absent). The answer is a `Resolved` naming the ticket filed, with the conversation's session. */
export const FILE_AND_SPEC = "file-and-spec";
export type FileAndSpec = { title: string; notes?: string; repository?: string };
export type FiledAndSpeccing = Resolved & { sessionId: string };
/** The request a reader opens with the publisher (tend.requests) once Brian undid there what had it filed: withdraw the ticket the publisher filed for this reader, by the key it printed. The publisher alone says which tickets it filed for whom; the answer names the ticket withdrawn. */
export const WITHDRAW_TICKET = "withdraw-ticket";
export type WithdrawTicket = { key: string };
export type Withdrawn = { withdrawn: string };
/** The requests a reader opens with the publisher (tend.requests) on Brian's word there: `unblock` takes away what makes `blockedBy` block `key`, `reblock` puts it back — the undo. The publisher alone says who may ask; each answer names the ticket. */
export const UNBLOCK = "unblock";
export const REBLOCK = "reblock";
export type Blocking = { key: string; blockedBy: string };
export type Unblocked = { unblocked: string };
export type Reblocked = { reblocked: string };
/** A request's input is at most 16 KiB of JSON (tend.requests). */
export const REQUEST_AT_MOST_BYTES = 16 * 1024;
const SESSION_ID_AT_MOST = 200;

export const itemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), ITEMS_FILE);

const lineOf = (text: string): string => clip(text.replace(/\s+/g, " ").trim(), TITLE_AT_MOST);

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

const encodeItems = (items: Items) => ({ ...items, publishedAt: new Date(items.publishedAt).toISOString() });

export const publishItems = (path: string, items: Items): Promise<void> => saveDurableFile(path, encodeItems(boundedItems(items)));

const isKey = (value: unknown): value is string => isString(value) && value.length <= KEY_AT_MOST;
const isTitle = (value: unknown): value is string => isString(value) && value.length <= TITLE_AT_MOST;

const isTicket = (value: unknown): value is ItemTicket =>
	isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isKey(value.key) && isTitle(value.title) && typeof value.isDone === "boolean";

const isProjectShape = (value: Record<string, unknown>): boolean =>
	value.kind === "project" && Array.isArray(value.tickets) && value.tickets.length <= TICKETS_AT_MOST && value.tickets.every(isTicket);

const isUrl = (value: unknown): value is string => isString(value) && value.length <= URL_AT_MOST && (value === NO_URL || /^https?:\/\//.test(value));

/** A link of its own, or none when it was written before items had links. */
const hasLinkOrNone = (value: Record<string, unknown>): boolean => value.url === undefined || isUrl(value.url);

const isRepository = (value: unknown): value is string => value === NO_REPOSITORY || boundedLine(value, REPOSITORY_AT_MOST);

/** A repository of its own, or none when it was written before items had repositories. */
const hasRepositoryOrNone = (value: Record<string, unknown>): boolean => value.repository === undefined || isRepository(value.repository);

const isSpecState = (value: unknown): value is SpecState => SPEC_STATES.includes(value as SpecState);
const isBlockers = (value: unknown): value is string[] => Array.isArray(value) && value.length <= BLOCKERS_AT_MOST && value.every(isKey);

/** A ticket's readiness as its publisher said it, each part absent where it said nothing. */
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

const decodeItems = (value: unknown): Items => {
	if (!isRecord(value) || !isTitle(value.source) || !isTimestamp(value.publishedAt) || !Array.isArray(value.items)) throw new Error("Not published items.");
	if (value.items.length > ITEMS_AT_MOST || !value.items.every(isItem)) throw new Error("Not published items.");
	return { source: value.source, publishedAt: Date.parse(value.publishedAt), items: value.items.map(itemOf) };
};

/** What the publisher last wrote; nothing written, or a file that does not read as one, is none. */
export const readItems = async (path: string): Promise<Items> => {
	const loaded = await loadDurableFile(path, { decode: decodeItems, missing: () => NO_ITEMS });
	return loaded.ok ? loaded.value : NO_ITEMS;
};

/** A publisher's answer to `resolve-name`; one that is not one is none. */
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

/** A `file-and-spec` input as a reader sends it: the title one clipped line, notes and repository only when they say something; one that would not fit a request is refused, saying so. */
export const fileAndSpecOf = (input: FileAndSpec): FileAndSpec => {
	const title = lineOf(input.title);
	if (title === "") throw new Error("A ticket's title needs some words.");
	const notes = input.notes?.trim() ?? "";
	const repository = input.repository?.trim() ?? "";
	const encoded: FileAndSpec = { title, ...(notes === "" ? {} : { notes }), ...(repository === "" ? {} : { repository }) };
	if (!isFileAndSpec(encoded)) throw new Error(`A file-and-spec request carries at most ${REQUEST_AT_MOST_BYTES / 1024} KiB: say less in the notes.`);
	return encoded;
};

/** A `file-and-spec` input as the publisher reads it; one that is not one is none. */
export const decodeFileAndSpec = (value: unknown): FileAndSpec | null => {
	if (!isFileAndSpec(value)) return null;
	return { title: value.title, ...(value.notes === undefined ? {} : { notes: value.notes }), ...(value.repository === undefined ? {} : { repository: value.repository }) };
};

/** A publisher's answer to `file-and-spec`: the ticket it filed and the conversation it opened; one that is not one is none. */
export const decodeFiledAndSpeccing = (value: unknown): FiledAndSpeccing | null => {
	if (!isRecord(value) || !boundedLine(value.sessionId, SESSION_ID_AT_MOST) || !isRecord(value.item) || value.item.kind !== "ticket") return null;
	const resolved = decodeResolved(value);
	return resolved.item === null ? null : { ...resolved, sessionId: value.sessionId };
};

/** A `withdraw-ticket` input as the publisher reads it: exactly one key; anything else is none. */
export const decodeWithdrawTicket = (value: unknown): WithdrawTicket | null =>
	isRecord(value) && Object.keys(value).length === 1 && boundedLine(value.key, KEY_AT_MOST) ? { key: value.key } : null;

/** A publisher's answer to `withdraw-ticket`; one that is not one is none. */
export const decodeWithdrawn = (value: unknown): Withdrawn | null =>
	isRecord(value) && boundedLine(value.withdrawn, KEY_AT_MOST) ? { withdrawn: value.withdrawn } : null;

/** An `unblock` or `reblock` input as the publisher reads it: exactly two keys, a ticket and another that blocks it; anything else is none. */
export const decodeBlocking = (value: unknown): Blocking | null =>
	isRecord(value) && Object.keys(value).length === 2 && boundedLine(value.key, KEY_AT_MOST) && boundedLine(value.blockedBy, KEY_AT_MOST) && value.key !== value.blockedBy
		? { key: value.key, blockedBy: value.blockedBy }
		: null;

/** A publisher's answer to `unblock`; one that is not one is none. */
export const decodeUnblocked = (value: unknown): Unblocked | null =>
	isRecord(value) && boundedLine(value.unblocked, KEY_AT_MOST) ? { unblocked: value.unblocked } : null;

/** A publisher's answer to `reblock`; one that is not one is none. */
export const decodeReblocked = (value: unknown): Reblocked | null =>
	isRecord(value) && boundedLine(value.reblocked, KEY_AT_MOST) ? { reblocked: value.reblocked } : null;
