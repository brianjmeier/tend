
import type { StationRequest } from "tend";

import { boundedLine, isRecord } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

export const LAND = "land";

export type PrRef = { repository: string; number: number };
export type Land = { pr: PrRef } | { stackRoot: PrRef };
export type Landed = { accepted: true; prs: number[] };

const REPOSITORY_AT_MOST = 200;

const refOf = (value: unknown): PrRef | null =>
	isRecord(value) && boundedLine(value.repository, REPOSITORY_AT_MOST) && Number.isSafeInteger(value.number) && (value.number as number) > 0
		? { repository: value.repository, number: value.number as number }
		: null;

export const decodeLand = (value: unknown): Land | null => {
	if (!isRecord(value) || ("pr" in value) === ("stackRoot" in value)) return null;
	const pr = refOf(value.pr);
	if (pr !== null) return { pr };
	const stackRoot = refOf(value.stackRoot);
	return stackRoot === null ? null : { stackRoot };
};

export const targetOf = (land: Land): { ref: PrRef; isStack: boolean } =>
	"pr" in land ? { ref: land.pr, isStack: false } : { ref: land.stackRoot, isStack: true };

export const decodeLanded = (value: unknown): Landed | null =>
	isRecord(value) && value.accepted === true && Array.isArray(value.prs) && value.prs.every((pr) => Number.isSafeInteger(pr) && pr > 0)
		? { accepted: true, prs: value.prs as number[] }
		: null;

export type LandPolicy = { asker: string; repository: string };
export type Lander = (id: string, number: number, isStack: boolean) => Promise<number[]>;

const isFromAsker = (request: Pick<StationRequest, "from">, policy: LandPolicy): boolean => request.from.kind === "station" && request.from.stationId === policy.asker;

const askedOf = (request: Pick<StationRequest, "from" | "input">, policy: LandPolicy): { land: Land } | { refusal: string } => {
	if (!isFromAsker(request, policy)) return { refusal: `Only ${policy.asker} asks for a land, on Brian's press there.` };
	const land = decodeLand(request.input);
	if (land === null) return { refusal: "A land request names one pull request, { pr }, or one stack root, { stackRoot }, each as { repository, number }." };
	if (targetOf(land).ref.repository !== policy.repository) return { refusal: `Only pull requests of ${policy.repository} land here.` };
	return { land };
};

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

export type ClearLand = { root: PrRef };
export type ClearedLand = { cleared: true };

export const decodeClearLand = (value: unknown): ClearLand | null => {
	if (!isRecord(value) || Object.keys(value).length !== 1) return null;
	const root = refOf(value.root);
	return root === null ? null : { root };
};

export const decodeClearedLand = (value: unknown): ClearedLand | null => (isRecord(value) && value.cleared === true ? { cleared: true } : null);

export type Clearer = (number: number) => Promise<void>;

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
