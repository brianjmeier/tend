import { join } from "node:path";

import type { LifeState } from "tend/kit";

import { boundedLine, isRecord, isString } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { stateRoot } from "./private-state";
import type { TicketKey } from "./projects";
import { clip, oneLine } from "./text";

/** One open pull request as the PRs station last drew it: its ticket by
 *  branch, title or builder, and its row's state dot and word. */
export type PublishedPr = { number: number; title: string; url: string; ticket: TicketKey | null; state: LifeState; word: string };
export type PublishedPrs = { prs: PublishedPr[] };

export const PRS_FILE = "prs.rows.json";
export const NO_PRS: PublishedPrs = { prs: [] };
export const PUBLISHED_PRS_AT_MOST = 500;
const TITLE_AT_MOST = 200;
const WORD_AT_MOST = 40;
const KEY_AT_MOST = 64;
const URL_AT_MOST = 2048;

const LIFE: Readonly<Record<LifeState, true>> = { working: true, stopping: true, settled: true, queued: true, needs: true, returned: true, resting: true, gone: true, broken: true, lost: true };

const isLife = (value: unknown): value is LifeState => isString(value) && Object.hasOwn(LIFE, value);
const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isUrl = (value: unknown): value is string => isString(value) && value.length <= URL_AT_MOST && /^https?:\/\//.test(value);
const isTicket = (value: unknown): value is TicketKey | null => value === null || boundedLine(value, KEY_AT_MOST);

const isPr = (value: unknown): value is PublishedPr =>
	isRecord(value) && isNumber(value.number) && boundedLine(value.title, TITLE_AT_MOST) && isUrl(value.url) && isTicket(value.ticket) && isLife(value.state) && boundedLine(value.word, WORD_AT_MOST);

const boundedPr = (pr: PublishedPr): PublishedPr => ({ number: pr.number, title: clip(oneLine(pr.title), TITLE_AT_MOST), url: pr.url, ticket: pr.ticket, state: pr.state, word: clip(oneLine(pr.word), WORD_AT_MOST) });

export const decodePrs = (value: unknown): PublishedPrs => {
	if (!isRecord(value) || !Array.isArray(value.prs) || value.prs.length > PUBLISHED_PRS_AT_MOST || !value.prs.every(isPr)) throw new Error("Not published pull requests.");
	return { prs: value.prs.map(boundedPr) };
};

/** Where the PRs station under `publisher` publishes its open pull requests. */
export const prsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), PRS_FILE);

export const publishPrs = (path: string, prs: PublishedPrs): Promise<void> =>
	saveDurableFile(path, { prs: prs.prs.slice(0, PUBLISHED_PRS_AT_MOST).map(boundedPr) });

/** The pull requests last published at `path`; none when nothing was, or it does not read. */
export const readPrs = async (path: string): Promise<PublishedPrs> => {
	const loaded = await loadDurableFile(path, { decode: decodePrs, missing: () => NO_PRS });
	return loaded.ok ? loaded.value : NO_PRS;
};
