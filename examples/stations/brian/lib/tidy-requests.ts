
import type { StationRequest } from "tend";

import { boundedLine, exactKeys, isRecord } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

export const TIDY = "tidy";

export const CONFIRMED_KINDS = ["fresh", "archive", "delete"] as const;
export type ConfirmedKind = (typeof CONFIRMED_KINDS)[number];
export const DIRECT_KINDS = ["file", "newFolder", "renameFolder"] as const;
export type DirectKind = (typeof DIRECT_KINDS)[number];
export const TIDY_KINDS = [...CONFIRMED_KINDS, ...DIRECT_KINDS] as const;
export type TidyKind = (typeof TIDY_KINDS)[number];

export type ConfirmedProposal = { id: string; kind: ConfirmedKind; workerId: string; reason: string };
export type FileProposal = { id: string; kind: "file"; workerId: string; folder: string; reason: string };
export type NewFolderProposal = { id: string; kind: "newFolder"; name: string; reason: string };
export type RenameFolderProposal = { id: string; kind: "renameFolder"; folder: string; name: string; reason: string };
export type DirectProposal = FileProposal | NewFolderProposal | RenameFolderProposal;
export type TidyProposal = ConfirmedProposal | DirectProposal;
export type Tidy = { proposals: TidyProposal[] };

export type TidyResult = { id: string; state: "applied" | "pending" } | { id: string; state: "refused"; reason: string };
export type Tidied = { results: TidyResult[]; accepted: number };

export const TIDY_AT_MOST_BYTES = 16 * 1024;
export const PROPOSALS_AT_MOST = 50;
const ID_AT_MOST = 128;
const WORKER_ID_AT_MOST = 200;
const FOLDER_AT_MOST = 200;
export const REASON_AT_MOST = 300;
const SHAPE = `A tidy request names 1–${PROPOSALS_AT_MOST} proposals, each once, as { id, kind, reason } with fresh | archive | delete naming workerId, file naming workerId and folder, newFolder naming name, renameFolder naming folder and name`;

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

const KEYS_OF: Record<TidyKind, Readonly<Record<string, number>>> = {
	fresh: { workerId: WORKER_ID_AT_MOST },
	archive: { workerId: WORKER_ID_AT_MOST },
	delete: { workerId: WORKER_ID_AT_MOST },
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

export const tidyOf = (proposals: readonly TidyProposal[]): Tidy => {
	const encoded = { proposals: proposals.map((proposal) => ({ ...proposalOf(proposal), reason: proposal.reason.replace(/\s+/g, " ").trim() })) };
	if (!isTidy(encoded)) throw new Error(`${SHAPE}, with a one-line reason of at most ${REASON_AT_MOST} characters, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.`);
	return encoded;
};

export const decodeTidy = (value: unknown): Tidy | null => (isTidy(value) ? { proposals: value.proposals.map(proposalOf) } : null);

const resultOf = (value: unknown): TidyResult | null => {
	if (!isRecord(value) || typeof value.id !== "string") return null;
	if (value.state === "refused" && typeof value.reason === "string") return { id: value.id, state: "refused", reason: value.reason };
	if (value.state === "applied" || value.state === "pending") return { id: value.id, state: value.state };
	return null;
};

const isResult = (value: TidyResult | null): value is TidyResult => value !== null;

const tidiedOf = (results: TidyResult[]): Tidied => ({ results, accepted: results.filter((result) => result.state === "pending").length });

export const decodeTidied = (value: unknown): Tidied | null => {
	if (!isRecord(value) || !Array.isArray(value.results)) return null;
	const results = value.results.map(resultOf);
	return results.every(isResult) ? tidiedOf(results) : null;
};

export type TidyPolicy = { asker: string };
export type TidyApplier = (tidy: Tidy) => Promise<TidyResult[]>;

export const answerTidy = async (request: Pick<StationRequest, "from" | "input">, policy: TidyPolicy, apply: TidyApplier): Promise<Answer<Tidied>> => {
	if (request.from.kind !== "station" || request.from.stationId !== policy.asker) return { refusal: `Only ${policy.asker} proposes a tidy.` };
	const tidy = decodeTidy(request.input);
	if (tidy === null) return { refusal: `${SHAPE}, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.` };
	try {
		return { result: tidiedOf(await apply(tidy)) };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};
