// land-requests.ts — the `land` request another station opens with PRs (tend.requests) once Brian pressed for it there: land this pull request, or this stack from its root up, in order. PRs owns how — auto merge on the root, each PR above it once the one below merged and its rebase is done — and answers as soon as the land is recorded: the PRs it will land in order, or a refusal saying why not. Progress — and the land's end, Landed or Held, which it reaches by itself — is read off PRs' published pull requests and lands (lib/pr-items), never off this answer. Once it ended, the same asker may send `clear-land` naming the land's root: PRs clears it as Brian's Clear does there, and answers that it did or why not. Imports decode, errors, request-pass.

import type { StationRequest } from "tend";

import { boundedLine, isRecord } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

export const LAND = "land";

export type PrRef = { repository: string; number: number };
export type Land = { pr: PrRef } | { stackRoot: PrRef };
/** `prs` in the order PRs lands them, bottom first. */
export type Landed = { accepted: true; prs: number[] };

const REPOSITORY_AT_MOST = 200;

const refOf = (value: unknown): PrRef | null =>
	isRecord(value) && boundedLine(value.repository, REPOSITORY_AT_MOST) && Number.isSafeInteger(value.number) && (value.number as number) > 0
		? { repository: value.repository, number: value.number as number }
		: null;

/** A land request's input, or null when it names neither exactly one pull request nor exactly one stack root. */
export const decodeLand = (value: unknown): Land | null => {
	if (!isRecord(value) || ("pr" in value) === ("stackRoot" in value)) return null;
	const pr = refOf(value.pr);
	if (pr !== null) return { pr };
	const stackRoot = refOf(value.stackRoot);
	return stackRoot === null ? null : { stackRoot };
};

/** The target a land names, and whether the whole stack above it lands too. */
export const targetOf = (land: Land): { ref: PrRef; isStack: boolean } =>
	"pr" in land ? { ref: land.pr, isStack: false } : { ref: land.stackRoot, isStack: true };

/** PRs' answer to a land, as the asker reads it; one that is not one is null. */
export const decodeLanded = (value: unknown): Landed | null =>
	isRecord(value) && value.accepted === true && Array.isArray(value.prs) && value.prs.every((pr) => Number.isSafeInteger(pr) && pr > 0)
		? { accepted: true, prs: value.prs as number[] }
		: null;

/** Who may ask a land, of which repository: `asker` is the one station whose press it carries. */
export type LandPolicy = { asker: string; repository: string };
/** The lander records the land asked under a request id and answers the PRs it will land, bottom first; it throws the words of a refusal. */
export type Lander = (id: string, number: number, isStack: boolean) => Promise<number[]>;

const isFromAsker = (request: Pick<StationRequest, "from">, policy: LandPolicy): boolean => request.from.kind === "station" && request.from.stationId === policy.asker;

const askedOf = (request: Pick<StationRequest, "from" | "input">, policy: LandPolicy): { land: Land } | { refusal: string } => {
	if (!isFromAsker(request, policy)) return { refusal: `Only ${policy.asker} asks for a land, on Brian's press there.` };
	const land = decodeLand(request.input);
	if (land === null) return { refusal: "A land request names one pull request, { pr }, or one stack root, { stackRoot }, each as { repository, number }." };
	if (targetOf(land).ref.repository !== policy.repository) return { refusal: `Only pull requests of ${policy.repository} land here.` };
	return { land };
};

/** The answer to one land request: the land recorded, or a refusal saying why — a stranger's ask, a shape that is not one, another repository, or the lander's own refusal. */
export const answerLand = async (request: Pick<StationRequest, "id" | "from" | "input">, policy: LandPolicy, lander: Lander): Promise<Answer<Landed>> => {
	const asked = askedOf(request, policy);
	if ("refusal" in asked) return asked;
	const { ref, isStack } = targetOf(asked.land);
	try {
		return { result: { accepted: true, prs: await lander(request.id, ref.number, isStack) } };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};

export const CLEAR_LAND = "clear-land";

/** `root` is the land's bottom PR, as PRs' lands name it. */
export type ClearLand = { root: PrRef };
export type ClearedLand = { cleared: true };

/** A clear-land request's input, or null when it names no one root. */
export const decodeClearLand = (value: unknown): ClearLand | null => {
	if (!isRecord(value) || Object.keys(value).length !== 1) return null;
	const root = refOf(value.root);
	return root === null ? null : { root };
};

/** PRs' answer to a clear-land, as the asker reads it; one that is not one is null. */
export const decodeClearedLand = (value: unknown): ClearedLand | null => (isRecord(value) && value.cleared === true ? { cleared: true } : null);

/** Clears the ended land holding a PR; it throws the words of a refusal — a land that still stands, or none. */
export type Clearer = (number: number) => Promise<void>;

/** The answer to one clear-land request: cleared, or a refusal saying why — a stranger's ask, a shape that is not one, another repository, or PRs' own refusal. */
export const answerClearLand = async (request: Pick<StationRequest, "from" | "input">, policy: LandPolicy, clearer: Clearer): Promise<Answer<ClearedLand>> => {
	if (!isFromAsker(request, policy)) return { refusal: `Only ${policy.asker} asks to clear a land, on Brian's press there.` };
	const clear = decodeClearLand(request.input);
	if (clear === null) return { refusal: "A clear-land request names the land's root, { root }, as { repository, number }." };
	if (clear.root.repository !== policy.repository) return { refusal: `Only lands of ${policy.repository} clear here.` };
	try {
		await clearer(clear.root.number);
		return { result: { cleared: true } };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};
