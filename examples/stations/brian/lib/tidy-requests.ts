// tidy-requests.ts — the `tidy` request Day opens with Workers (tend.requests): a list of proposals, each with Day's reason. Filing a Worker in a folder, making a folder and renaming one are Workers' collaboration with Day, applied the moment Workers reads them; a fresh session, an archive and a clone's deletion wait on Workers' page for Brian's press, row by row (rulings 9, 10 — 2026-09-30). Workers answers each proposal: applied, pending, or refused saying why. What became of a pending one is read off Workers' Day feed, never off this answer. Imports decode, errors, request-pass.

import type { ContextRequest } from "tend";

import { boundedLine, exactKeys, isRecord } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

export const TIDY = "tidy";

/** The acts Brian confirms on Workers' page. `fresh` is a new Worker on the same goal in the same checkout and folder, opening on a blank conversation (no brief: it reads the goal itself), the old one archived with its clone kept for the new one. */
export const CONFIRMED_KINDS = ["fresh", "archive", "deleteClone"] as const;
export type ConfirmedKind = (typeof CONFIRMED_KINDS)[number];
/** The acts Workers applies at once. A `folder` names one by id or by name. */
export const DIRECT_KINDS = ["file", "newFolder", "renameFolder"] as const;
export type DirectKind = (typeof DIRECT_KINDS)[number];
export const TIDY_KINDS = [...CONFIRMED_KINDS, ...DIRECT_KINDS] as const;
export type TidyKind = (typeof TIDY_KINDS)[number];

/** `workerId` is a Worker's roster slot or its session id; `reason` is Day's one line for Brian and for Day's Log. */
export type ConfirmedProposal = { id: string; kind: ConfirmedKind; workerId: string; reason: string };
export type FileProposal = { id: string; kind: "file"; workerId: string; folder: string; reason: string };
export type NewFolderProposal = { id: string; kind: "newFolder"; name: string; reason: string };
export type RenameFolderProposal = { id: string; kind: "renameFolder"; folder: string; name: string; reason: string };
export type DirectProposal = FileProposal | NewFolderProposal | RenameFolderProposal;
export type TidyProposal = ConfirmedProposal | DirectProposal;
export type Tidy = { proposals: TidyProposal[] };

export type TidyResult = { id: string; state: "applied" | "pending" } | { id: string; state: "refused"; reason: string };
/** Every proposal's result in the request's order; `accepted` counts the pending ones. */
export type Tidied = { results: TidyResult[]; accepted: number };

/** A request's input is at most 16 KiB of JSON (tend.requests). */
export const TIDY_AT_MOST_BYTES = 16 * 1024;
export const PROPOSALS_AT_MOST = 50;
const ID_AT_MOST = 128;
const WORKER_ID_AT_MOST = 200;
const FOLDER_AT_MOST = 200;
export const REASON_AT_MOST = 300;
const SHAPE = `A tidy request names 1–${PROPOSALS_AT_MOST} proposals, each once, as { id, kind, reason } with fresh | archive | deleteClone naming workerId, file naming workerId and folder, newFolder naming name, renameFolder naming folder and name`;

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** Each kind's own keys beside id, kind and reason, with the bound each carries. */
const KEYS_OF: Record<TidyKind, Readonly<Record<string, number>>> = {
	fresh: { workerId: WORKER_ID_AT_MOST },
	archive: { workerId: WORKER_ID_AT_MOST },
	deleteClone: { workerId: WORKER_ID_AT_MOST },
	file: { workerId: WORKER_ID_AT_MOST, folder: FOLDER_AT_MOST },
	newFolder: { name: FOLDER_AT_MOST },
	renameFolder: { folder: FOLDER_AT_MOST, name: FOLDER_AT_MOST },
};

const isTidyKind = (value: unknown): value is TidyKind => TIDY_KINDS.some((kind) => kind === value);

export const isConfirmedKind = (value: unknown): value is ConfirmedKind => CONFIRMED_KINDS.some((kind) => kind === value);

export const isConfirmed = (proposal: TidyProposal): proposal is ConfirmedProposal => isConfirmedKind(proposal.kind);

const isProposal = (value: unknown): value is TidyProposal => {
	if (!isRecord(value) || !isTidyKind(value.kind)) return false;
	const own = KEYS_OF[value.kind];
	return exactKeys(value, ["id", "kind", "reason", ...Object.keys(own)]) &&
		boundedLine(value.id, ID_AT_MOST) && boundedLine(value.reason, REASON_AT_MOST) &&
		Object.entries(own).every(([key, most]) => boundedLine(value[key], most));
};

const hasUniqueIds = (proposals: readonly TidyProposal[]): boolean => new Set(proposals.map((proposal) => proposal.id)).size === proposals.length;

const isTidy = (value: unknown): value is Tidy =>
	isRecord(value) && exactKeys(value, ["proposals"]) && Array.isArray(value.proposals) &&
	value.proposals.length > 0 && value.proposals.length <= PROPOSALS_AT_MOST && value.proposals.every(isProposal) &&
	hasUniqueIds(value.proposals) && bytesOf(value) <= TIDY_AT_MOST_BYTES;

const proposalOf = (proposal: TidyProposal): TidyProposal => {
	const own = proposal as unknown as Record<string, string>;
	return Object.fromEntries(["id", "kind", ...Object.keys(KEYS_OF[proposal.kind]), "reason"].map((key) => [key, own[key]])) as TidyProposal;
};

/** A tidy input as Day sends it: each reason one trimmed line; one that would not decode on Workers' side is refused here, saying why. */
export const tidyOf = (proposals: readonly TidyProposal[]): Tidy => {
	const encoded = { proposals: proposals.map((proposal) => ({ ...proposalOf(proposal), reason: proposal.reason.replace(/\s+/g, " ").trim() })) };
	if (!isTidy(encoded)) throw new Error(`${SHAPE}, with a one-line reason of at most ${REASON_AT_MOST} characters, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.`);
	return encoded;
};

/** A tidy input as Workers reads it; one that is not one is null. */
export const decodeTidy = (value: unknown): Tidy | null => (isTidy(value) ? { proposals: value.proposals.map(proposalOf) } : null);

const resultOf = (value: unknown): TidyResult | null => {
	if (!isRecord(value) || typeof value.id !== "string") return null;
	if (value.state === "refused" && typeof value.reason === "string") return { id: value.id, state: "refused", reason: value.reason };
	if (value.state === "applied" || value.state === "pending") return { id: value.id, state: value.state };
	return null;
};

const isResult = (value: TidyResult | null): value is TidyResult => value !== null;

const tidiedOf = (results: TidyResult[]): Tidied => ({ results, accepted: results.filter((result) => result.state === "pending").length });

/** Workers' answer to a tidy, as Day reads it; one that is not one is null. */
export const decodeTidied = (value: unknown): Tidied | null => {
	if (!isRecord(value) || !Array.isArray(value.results)) return null;
	const results = value.results.map(resultOf);
	return results.every(isResult) ? tidiedOf(results) : null;
};

/** Who may ask a tidy: `asker` is the one context whose assistant proposes them. */
export type TidyPolicy = { asker: string };
/** Workers' side: applies the direct proposals and records the confirmed ones, in order, answering each; it throws the words of a refusal of the whole request. */
export type TidyApplier = (tidy: Tidy) => Promise<TidyResult[]>;

/** The answer to one tidy request: each proposal's result, or a refusal of the whole saying why — a stranger's ask, a shape that is not one, or Workers' own refusal. */
export const answerTidy = async (request: Pick<ContextRequest, "from" | "input">, policy: TidyPolicy, apply: TidyApplier): Promise<Answer<Tidied>> => {
	if (request.from.kind !== "context" || request.from.contextId !== policy.asker) return { refusal: `Only ${policy.asker} proposes a tidy.` };
	const tidy = decodeTidy(request.input);
	if (tidy === null) return { refusal: `${SHAPE}, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.` };
	try {
		return { result: tidiedOf(await apply(tidy)) };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};
