
import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { clip, oneLine } from "./text";

export type ItemTicket = { id: string; key: string; title: string; isDone: boolean };
type Placed = { url: string; repository: string };
export type SpecState = "none" | "speccing" | "specced";
export const SPEC_STATES: readonly SpecState[] = ["none", "speccing", "specced"];
export type Readiness = { spec?: SpecState; specSessionId?: string; isSpecWaiting?: boolean; blockedBy?: string[] };
/** The pull requests the ticket's builders opened, by number in its repository, and how the ticket was filed. */
export type Built = { prs?: number[]; filedAs?: FiledAs };
export type Item = ({ kind: "ticket" } & ItemTicket & Placed & Readiness & Built) | ({ kind: "project"; tickets: ItemTicket[] } & ItemTicket & Placed);
/** Every open-or-recent ticket's project, whatever the filter: the team keys
 *  Linear knows, its projects in display order, and ticket key → project id. */
export type IndexProject = { id: string; name: string };
/** A ticket's project id, or null when Linear says it is in none. */
export type IndexedTicket = { key: string; project: string | null };
export type TicketIndex = { prefixes: string[]; projects: IndexProject[]; tickets: IndexedTicket[] };
export type Items = { source: string; publishedAt: number; items: Item[]; index?: TicketIndex };

export const NO_ITEMS: Items = { source: "", publishedAt: 0, items: [] };
export const ITEMS_AT_MOST = 500;
export const TICKETS_AT_MOST = 100;
export const TITLE_AT_MOST = 200;
export const BLOCKERS_AT_MOST = 50;
export const PRS_AT_MOST = 20;
export const PREFIXES_AT_MOST = 50;
export const INDEX_PROJECTS_AT_MOST = 500;
export const INDEX_TICKETS_AT_MOST = 5000;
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
export type Placement = { kind: "backlog-default" } | { kind: "project"; team: string; project: string };
export type SpecFlow = { kind: "file" } | { kind: "build" };
export const flowKindOf = (kind: "file" | "build" | "interview"): SpecFlow["kind"] => (kind === "build" ? "build" : "file");
/** A ticket filed for what an approval of PR `fromPr` asked; `generation` counts the follow-ups behind it, 1 for a PR not itself built from one. */
export type FiledAs = { kind: "followup"; fromPr: number; generation: number };
export type FileAndSpec = { title: string; notes?: string; repository?: string; relatedTo?: string; placement: Placement; flow: SpecFlow; filedAs?: FiledAs };
const FOLLOWUP_FROM = "[Follow-up from ";
export const isFollowupTitle = (title: string): boolean => title.startsWith(FOLLOWUP_FROM);
export const followupTitleOf = (title: string, ticket: string | null): string =>
	ticket === null || title.startsWith(FOLLOWUP_FROM) ? title : `${FOLLOWUP_FROM}${ticket}] ${title}`;
export type Speccing = { kind: "filed" } | { kind: "build" } | { kind: "not-started"; why: string };
export type FiledAndSpeccing = Resolved & { spec: Speccing };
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

const filedAsOf = (filedAs: FiledAs): FiledAs => ({ kind: "followup", fromPr: filedAs.fromPr, generation: filedAs.generation });
const withFiledAs = (filedAs: FiledAs | undefined): { filedAs?: FiledAs } => (filedAs === undefined ? {} : { filedAs: filedAsOf(filedAs) });

const boundedBuilt = ({ prs, filedAs }: Built): Built => ({ ...(prs === undefined ? {} : { prs: prs.slice(0, PRS_AT_MOST) }), ...withFiledAs(filedAs) });

const boundedItem = (item: Item): Item =>
	item.kind === "project"
		? { ...boundedTicket(item), kind: "project", url: item.url, repository: item.repository, tickets: item.tickets.slice(0, TICKETS_AT_MOST).map(boundedTicket) }
		: { ...boundedTicket(item), kind: "ticket", url: item.url, repository: item.repository, ...boundedReadiness(item), ...boundedBuilt(item) };

const boundedIndex = (index: TicketIndex): TicketIndex => ({
	prefixes: index.prefixes.slice(0, PREFIXES_AT_MOST),
	projects: index.projects.slice(0, INDEX_PROJECTS_AT_MOST).map((project) => ({ id: project.id, name: lineOf(project.name) })),
	tickets: index.tickets.slice(0, INDEX_TICKETS_AT_MOST).map((ticket) => ({ key: ticket.key, project: ticket.project })),
});

export const boundedItems = (items: Items): Items => ({
	source: lineOf(items.source),
	publishedAt: items.publishedAt,
	items: items.items.slice(0, ITEMS_AT_MOST).map(boundedItem),
	...(items.index === undefined ? {} : { index: boundedIndex(items.index) }),
});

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

const isPrNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isGeneration = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isFiledAs = (value: unknown): value is FiledAs => isRecord(value) && value.kind === "followup" && isPrNumber(value.fromPr) && isGeneration(value.generation);
export const decodeFiledAs = (value: unknown): FiledAs | null => (isFiledAs(value) ? filedAsOf(value) : null);
const hasFiledAsOrNone = (value: Record<string, unknown>): boolean => value.filedAs === undefined || isFiledAs(value.filedAs);
const hasBuiltOrNone = (value: Record<string, unknown>): boolean =>
	(value.prs === undefined || (Array.isArray(value.prs) && value.prs.length <= PRS_AT_MOST && value.prs.every(isPrNumber))) && hasFiledAsOrNone(value);

type WrittenItem = Record<string, unknown> & ItemTicket;

const isItem = (value: unknown): value is WrittenItem =>
	isRecord(value) && hasLinkOrNone(value) && hasRepositoryOrNone(value) && hasReadinessOrNone(value) && hasBuiltOrNone(value) && (value.kind === "ticket" || isProjectShape(value)) && isTicket(value);

const itemOf = (value: WrittenItem): Item =>
	boundedItem({ ...value, url: isUrl(value.url) ? value.url : NO_URL, repository: isRepository(value.repository) ? value.repository : NO_REPOSITORY } as Item);

const isIndexProject = (value: unknown): value is IndexProject => isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isTitle(value.name);
const isIndexedTicket = (value: unknown): value is IndexedTicket => isRecord(value) && isKey(value.key) && (value.project === null || boundedLine(value.project, ID_AT_MOST));
const isBoundedList = <T>(value: unknown, atMost: number, holds: (entry: unknown) => entry is T): value is T[] =>
	Array.isArray(value) && value.length <= atMost && value.every(holds);

const isIndex = (value: unknown): value is TicketIndex =>
	isRecord(value) &&
	isBoundedList(value.prefixes, PREFIXES_AT_MOST, isKey) &&
	isBoundedList(value.projects, INDEX_PROJECTS_AT_MOST, isIndexProject) &&
	isBoundedList(value.tickets, INDEX_TICKETS_AT_MOST, isIndexedTicket);

export const decodeItems = (value: unknown): Items => {
	if (!isRecord(value) || !isTitle(value.source) || !isTimestamp(value.publishedAt) || !Array.isArray(value.items)) throw new Error("Not published items.");
	if (value.items.length > ITEMS_AT_MOST || !value.items.every(isItem)) throw new Error("Not published items.");
	if (value.index !== undefined && !isIndex(value.index)) throw new Error("Not published items.");
	const items: Items = { source: value.source, publishedAt: Date.parse(value.publishedAt), items: value.items.map(itemOf) };
	return value.index === undefined ? items : { ...items, index: boundedIndex(value.index) };
};

export const decodeResolved = (value: unknown): Resolved => {
	if (!isRecord(value) || !isTitle(value.source)) return NOT_RESOLVED;
	if (value.item === null) return { item: null, source: value.source };
	return isItem(value.item) ? { item: itemOf(value.item), source: value.source } : NOT_RESOLVED;
};

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

const isNotes = (value: unknown): boolean => value === undefined || isString(value);

const isPlacement = (value: unknown): value is Placement =>
	isRecord(value) && (value.kind === "backlog-default" || (value.kind === "project" && boundedLine(value.team, KEY_AT_MOST) && boundedLine(value.project, TITLE_AT_MOST)));
const isSpecFlow = (value: unknown): value is SpecFlow | { kind: "interview" } => isRecord(value) && (value.kind === "file" || value.kind === "interview" || value.kind === "build");

const isFileAndSpec = (value: unknown): value is FileAndSpec =>
	isRecord(value) && boundedLine(value.title, TITLE_AT_MOST) && isNotes(value.notes) &&
	(value.repository === undefined || boundedLine(value.repository, REPOSITORY_AT_MOST)) &&
	(value.relatedTo === undefined || boundedLine(value.relatedTo, KEY_AT_MOST)) &&
	isPlacement(value.placement) && isSpecFlow(value.flow) && hasFiledAsOrNone(value) && bytesOf(value) <= REQUEST_AT_MOST_BYTES;

const filled = <K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> => (value === undefined || value === "" ? {} : ({ [key]: value } as Record<K, string>));

const placementOf = (placement: Placement): Placement =>
	(placement.kind === "project" ? { kind: "project", team: placement.team.trim(), project: placement.project.trim() } : { kind: "backlog-default" });
const flowOf = (flow: SpecFlow | { kind: "interview" }): SpecFlow => ({ kind: flowKindOf(flow.kind) });

export const fileAndSpecOf = (input: FileAndSpec): FileAndSpec => {
	const title = lineOf(input.title);
	if (title === "") throw new Error("A ticket's title needs some words.");
	const encoded: FileAndSpec = { title, ...filled("notes", input.notes?.trim()), ...filled("repository", input.repository?.trim()), ...filled("relatedTo", input.relatedTo?.trim()), placement: placementOf(input.placement), flow: flowOf(input.flow), ...withFiledAs(input.filedAs) };
	if (!isFileAndSpec(encoded)) throw new Error(`A file-and-spec request carries at most ${REQUEST_AT_MOST_BYTES / 1024} KiB, a placement and a flow: say less in the notes.`);
	return encoded;
};

export const decodeFileAndSpec = (value: unknown): FileAndSpec | null => {
	if (!isFileAndSpec(value)) return null;
	return { title: value.title, ...filled("notes", value.notes), ...filled("repository", value.repository), ...filled("relatedTo", value.relatedTo), placement: placementOf(value.placement), flow: flowOf(value.flow), ...withFiledAs(value.filedAs) };
};

const isSpeccing = (value: unknown): value is Speccing =>
	isRecord(value) && (value.kind === "filed" || value.kind === "build" || (value.kind === "not-started" && isString(value.why)));
const speccingOf = (spec: Speccing): Speccing => {
	if (spec.kind === "not-started") return { kind: "not-started", why: spec.why };
	return { kind: spec.kind };
};

export const decodeFiledAndSpeccing = (value: unknown): FiledAndSpeccing | null => {
	if (!isRecord(value) || !isSpeccing(value.spec) || !isRecord(value.item) || value.item.kind !== "ticket") return null;
	const resolved = decodeResolved(value);
	return resolved.item === null ? null : { ...resolved, spec: speccingOf(value.spec) };
};
