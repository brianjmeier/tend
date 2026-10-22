import type { StationRequest } from "tend";

import type { Answer } from "./lib/request-pass";

export const PUSH_LIMIT = "push-limit";
export const PUSH_LIMIT_RELEASE = "push-limit-release";
export const PUSH_LIMIT_KINDS: readonly string[] = [PUSH_LIMIT, PUSH_LIMIT_RELEASE];

export type PushLimit = { branches: readonly string[]; by: string };
export type PushLimits = Readonly<Record<string, PushLimit>>;
export type Ruling = { limits: PushLimits; answer: Answer<unknown> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isName = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isBranches = (value: unknown): value is string[] => Array.isArray(value) && value.every(isName);

export const decodePushLimits = (text: string | null, where: string): PushLimits => {
	if (text === null) return {};
	const parsed = JSON.parse(text) as unknown;
	if (!isRecord(parsed)) throw new Error(`${where} is not a JSON object of push limits.`);
	for (const [session, limit] of Object.entries(parsed)) {
		if (!isRecord(limit) || !isBranches(limit.branches) || !isName(limit.by)) throw new Error(`${where} holds a malformed push limit for ${session}.`);
	}
	return parsed as PushLimits;
};

const refused = (limits: PushLimits, refusal: string): Ruling => ({ limits, answer: { refusal } });

const limitOf = (limits: PushLimits, by: string, input: unknown): Ruling => {
	if (!isRecord(input) || !isName(input.session) || !isBranches(input.branches)) return refused(limits, "A push limit takes { session, branches }.");
	const { session, branches } = input;
	const standing = limits[session];
	if (standing !== undefined && branches.some((branch) => !standing.branches.includes(branch))) {
		return refused(limits, `A push limit only narrows: ${session} may already push only to ${standing.branches.length > 0 ? standing.branches.join(", ") : "no branch"}.`);
	}
	return { limits: { ...limits, [session]: { branches, by: standing?.by ?? by } }, answer: { result: { session, branches } } };
};

const releaseOf = (limits: PushLimits, by: string, input: unknown): Ruling => {
	if (!isRecord(input) || !isName(input.session)) return refused(limits, "A push-limit release takes { session }.");
	const { session } = input;
	const standing = limits[session];
	if (standing === undefined) return { limits, answer: { result: { session, released: false } } };
	if (standing.by !== by) return refused(limits, `Only the station that set ${session}'s push limit releases it.`);
	const { [session]: _released, ...rest } = limits;
	return { limits: rest, answer: { result: { session, released: true } } };
};

export const ruleOn = (limits: PushLimits, request: StationRequest): Ruling => {
	if (request.from.kind !== "station") return refused(limits, "Only a station limits a session's pushes.");
	return request.kind === PUSH_LIMIT ? limitOf(limits, request.from.stationId, request.input) : releaseOf(limits, request.from.stationId, request.input);
};
