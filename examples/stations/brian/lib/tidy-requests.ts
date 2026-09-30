// tidy-requests.ts — the `tidy` request Day opens with Workers (tend.requests): a list of proposals to stop, archive or delete the clone of named Workers, each with Day's reason. Workers records them on its own page and answers at once with how many stand there; Brian confirms or dismisses each row, and Workers performs the act. What became of a proposal is read off Workers' Day feed, never off this answer (Q9, 2026-09-30). Imports decode, errors, request-pass.

import type { ContextRequest } from "tend";

import { boundedLine, exactKeys, isRecord } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

export const TIDY = "tidy";

export const TIDY_KINDS = ["stop", "archive", "deleteClone"] as const;
export type TidyKind = (typeof TIDY_KINDS)[number];
/** `workerId` is a Worker's roster slot or its session id; `reason` is Day's one line for Brian. */
export type TidyProposal = { id: string; kind: TidyKind; workerId: string; reason: string };
export type Tidy = { proposals: TidyProposal[] };
/** How many of the request's proposals stand on Workers' page once it is recorded. */
export type Tidied = { accepted: number };

/** A request's input is at most 16 KiB of JSON (tend.requests). */
export const TIDY_AT_MOST_BYTES = 16 * 1024;
export const PROPOSALS_AT_MOST = 50;
const ID_AT_MOST = 128;
const WORKER_ID_AT_MOST = 200;
export const REASON_AT_MOST = 300;

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

const isTidyKind = (value: unknown): value is TidyKind => TIDY_KINDS.some((kind) => kind === value);

const isProposal = (value: unknown): value is TidyProposal =>
	isRecord(value) && exactKeys(value, ["id", "kind", "workerId", "reason"]) &&
	boundedLine(value.id, ID_AT_MOST) && isTidyKind(value.kind) && boundedLine(value.workerId, WORKER_ID_AT_MOST) && boundedLine(value.reason, REASON_AT_MOST);

const hasUniqueIds = (proposals: readonly TidyProposal[]): boolean => new Set(proposals.map((proposal) => proposal.id)).size === proposals.length;

const isTidy = (value: unknown): value is Tidy =>
	isRecord(value) && exactKeys(value, ["proposals"]) && Array.isArray(value.proposals) &&
	value.proposals.length > 0 && value.proposals.length <= PROPOSALS_AT_MOST && value.proposals.every(isProposal) &&
	hasUniqueIds(value.proposals) && bytesOf(value) <= TIDY_AT_MOST_BYTES;

const proposalOf = (proposal: TidyProposal): TidyProposal => ({ id: proposal.id, kind: proposal.kind, workerId: proposal.workerId, reason: proposal.reason });

/** A tidy input as Day sends it: each reason one trimmed line; one that would not decode on Workers' side is refused here, saying why. */
export const tidyOf = (proposals: readonly TidyProposal[]): Tidy => {
	const encoded = { proposals: proposals.map((proposal) => ({ ...proposalOf(proposal), reason: proposal.reason.replace(/\s+/g, " ").trim() })) };
	if (!isTidy(encoded)) throw new Error(`A tidy request names 1–${PROPOSALS_AT_MOST} proposals, each once, as { id, kind: stop | archive | deleteClone, workerId, reason } with a one-line reason of at most ${REASON_AT_MOST} characters, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.`);
	return encoded;
};

/** A tidy input as Workers reads it; one that is not one is null. */
export const decodeTidy = (value: unknown): Tidy | null => (isTidy(value) ? { proposals: value.proposals.map(proposalOf) } : null);

/** Workers' answer to a tidy, as Day reads it; one that is not one is null. */
export const decodeTidied = (value: unknown): Tidied | null =>
	isRecord(value) && Number.isSafeInteger(value.accepted) && (value.accepted as number) >= 0 ? { accepted: value.accepted as number } : null;

/** Who may ask a tidy: `asker` is the one context whose assistant proposes them. */
export type TidyPolicy = { asker: string };
/** The recorder keeps the proposals on Workers' page and answers how many stand there; it throws the words of a refusal. */
export type TidyRecorder = (tidy: Tidy) => Promise<number>;

/** The answer to one tidy request: the proposals recorded, or a refusal saying why — a stranger's ask, a shape that is not one, or the recorder's own refusal. */
export const answerTidy = async (request: Pick<ContextRequest, "from" | "input">, policy: TidyPolicy, record: TidyRecorder): Promise<Answer<Tidied>> => {
	if (request.from.kind !== "context" || request.from.contextId !== policy.asker) return { refusal: `Only ${policy.asker} proposes a tidy.` };
	const tidy = decodeTidy(request.input);
	if (tidy === null) return { refusal: `A tidy request names 1–${PROPOSALS_AT_MOST} proposals, each once, as { id, kind: stop | archive | deleteClone, workerId, reason }, in at most ${TIDY_AT_MOST_BYTES / 1024} KiB.` };
	try {
		return { result: { accepted: await record(tidy) } };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};
