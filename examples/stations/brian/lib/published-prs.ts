import { join } from "node:path";

import type { LifeState } from "tend/kit";

import { boundedLine, isRecord, isString, isTimestamp } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { stateRoot } from "./private-state";
import type { TicketKey } from "./projects";
import { clip, oneLine } from "./text";

/** One open pull request as the PRs station last drew it: its ticket by
 *  branch, title or builder, the project its row files under, and its
 *  row's state dot and word. */
export type PublishedPr = { number: number; title: string; url: string; ticket: TicketKey | null; project: string | null; state: LifeState; word: string };
/** The PRs station's open pull requests as of its GitHub read at `readAt`. */
export type PublishedPrs = { station: string; readAt: string; prs: PublishedPr[] };
export type PrsRead = { kind: "published"; published: PublishedPrs } | { kind: "unpublished" };

export const PRS_FILE = "prs.rows.json";
export const PUBLISHED_PRS_AT_MOST = 500;
const TITLE_AT_MOST = 200;
const WORD_AT_MOST = 40;
const KEY_AT_MOST = 64;
const ID_AT_MOST = 200;
const URL_AT_MOST = 2048;
const UNPUBLISHED: PrsRead = { kind: "unpublished" };

const LIFE: Readonly<Record<LifeState, true>> = { working: true, stopping: true, settled: true, queued: true, needs: true, returned: true, resting: true, gone: true, broken: true, lost: true };

const isLife = (value: unknown): value is LifeState => isString(value) && Object.hasOwn(LIFE, value);
const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isText = (atMost: number) => (value: unknown): value is string => isString(value) && value.length <= atMost;
const isUrl = (value: unknown): value is string => isString(value) && value.length <= URL_AT_MOST && /^https?:\/\//.test(value);
const isLineOrNull = (atMost: number) => (value: unknown): value is string | null => value === null || boundedLine(value, atMost);
const isTicket = isLineOrNull(KEY_AT_MOST);
const isProject = isLineOrNull(ID_AT_MOST);

const isPr = (value: unknown): value is PublishedPr =>
	isRecord(value) && isNumber(value.number) && isText(TITLE_AT_MOST)(value.title) && isUrl(value.url) && isTicket(value.ticket) && isProject(value.project) && isLife(value.state) && isText(WORD_AT_MOST)(value.word);

const boundedPr = (pr: PublishedPr): PublishedPr => ({ number: pr.number, title: clip(oneLine(pr.title), TITLE_AT_MOST), url: pr.url, ticket: pr.ticket, project: pr.project, state: pr.state, word: clip(oneLine(pr.word), WORD_AT_MOST) });

export const decodePrs = (value: unknown): PublishedPrs => {
	if (!isRecord(value) || !boundedLine(value.station, ID_AT_MOST) || !isTimestamp(value.readAt) || !Array.isArray(value.prs) || value.prs.length > PUBLISHED_PRS_AT_MOST || !value.prs.every(isPr)) throw new Error("Not published pull requests.");
	return { station: value.station, readAt: value.readAt, prs: value.prs.map(boundedPr) };
};

const PR_STATIONS = ["fixers", "reviewers"] as const;
export const prsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), PRS_FILE);

export const publishPrs = (path: string, published: PublishedPrs): Promise<void> =>
	saveDurableFile(path, { station: published.station, readAt: published.readAt, prs: published.prs.slice(0, PUBLISHED_PRS_AT_MOST).map(boundedPr) });

/** The pull requests last published at `path`; unpublished when nothing was, or it does not read. */
export const readPrs = async (path: string): Promise<PrsRead> => {
	const loaded = await loadDurableFile<PrsRead>(path, { decode: (value) => ({ kind: "published", published: decodePrs(value) }), missing: () => UNPUBLISHED });
	return loaded.ok ? loaded.value : UNPUBLISHED;
};

/** Both PR stations' rows together: each row keeps the station that published it, for the desk it opens. */
export const readBothPrs = async (environment: Readonly<Record<string, string | undefined>>): Promise<PrsRead> => {
	const reads = await Promise.all(PR_STATIONS.map((station) => readPrs(prsPath(environment, station))));
	const published = reads.flatMap((read) => (read.kind === "published" ? [read.published] : []));
	if (published.length === 0) return UNPUBLISHED;
	return { kind: "published", published: { station: published[0]!.station, readAt: published.map((each) => each.readAt).sort()[0]!, prs: published.flatMap((each) => each.prs.map((pr) => ({ ...pr, station: each.station }))) } };
};

export const prsUnder = (read: PrsRead, project: string): PrsRead =>
	read.kind === "unpublished" ? read : { kind: "published", published: { ...read.published, prs: read.published.prs.filter((pr) => pr.project === project) } };
