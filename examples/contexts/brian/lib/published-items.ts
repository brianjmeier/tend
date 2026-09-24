// published-items.ts — what a station publishes of its items for other stations to name things by: tickets and projects, each with an opaque id, the key it prints, a title and done or not, a project's tickets inside it, the source's label, and when the source was read. The publisher owns every mapping into this shape; a reader interprets nothing. One durable file under the publisher's state root, written on its tick and bounded; `resolve-name` asks the publisher, through lib/requests, whether some words name one of its items. Imports decode, durable-file, private-state, text.

import { join } from "node:path";

import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { stateRoot } from "./private-state";
import { clip } from "./text";

export type ItemTicket = { id: string; key: string; title: string; isDone: boolean };
export type Item = ({ kind: "ticket" } & ItemTicket) | ({ kind: "project"; tickets: ItemTicket[] } & ItemTicket);
/** `publishedAt` is when the publisher last read its source: 0 when nothing was ever published. */
export type Items = { source: string; publishedAt: number; items: Item[] };

export const NO_ITEMS: Items = { source: "", publishedAt: 0, items: [] };
export const ITEMS_AT_MOST = 500;
export const TICKETS_AT_MOST = 100;
export const TITLE_AT_MOST = 200;
const ID_AT_MOST = 200;
const KEY_AT_MOST = 64;
export const ITEMS_FILE = "items.json";

/** The request a reader opens in the publisher's inbox: do these words name one of your items? */
export const RESOLVE_NAME = "resolve-name";
export type ResolveName = { words: string };
export type Resolved = { item: Item | null; source: string };
const NOT_RESOLVED: Resolved = { item: null, source: "" };

export const itemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), ITEMS_FILE);

const lineOf = (text: string): string => clip(text.replace(/\s+/g, " ").trim(), TITLE_AT_MOST);

const boundedTicket = (ticket: ItemTicket): ItemTicket => ({ id: ticket.id, key: ticket.key, title: lineOf(ticket.title), isDone: ticket.isDone });

const boundedItem = (item: Item): Item =>
	item.kind === "project"
		? { ...boundedTicket(item), kind: "project", tickets: item.tickets.slice(0, TICKETS_AT_MOST).map(boundedTicket) }
		: { ...boundedTicket(item), kind: "ticket" };

export const boundedItems = (items: Items): Items => ({ source: lineOf(items.source), publishedAt: items.publishedAt, items: items.items.slice(0, ITEMS_AT_MOST).map(boundedItem) });

const encodeItems = (items: Items) => ({ ...items, publishedAt: new Date(items.publishedAt).toISOString() });

export const publishItems = (path: string, items: Items): Promise<void> => saveDurableFile(path, encodeItems(boundedItems(items)));

const isKey = (value: unknown): value is string => isString(value) && value.length <= KEY_AT_MOST;
const isTitle = (value: unknown): value is string => isString(value) && value.length <= TITLE_AT_MOST;

const isTicket = (value: unknown): value is ItemTicket =>
	isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isKey(value.key) && isTitle(value.title) && typeof value.isDone === "boolean";

const isItem = (value: unknown): value is Item => {
	if (!isTicket(value)) return false;
	const item = value as Record<string, unknown>;
	if (item.kind === "ticket") return true;
	return item.kind === "project" && Array.isArray(item.tickets) && item.tickets.length <= TICKETS_AT_MOST && item.tickets.every(isTicket);
};

const itemOf = (item: Item): Item => boundedItem(item);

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
