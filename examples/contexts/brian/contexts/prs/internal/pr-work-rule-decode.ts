import { isRecord, isStringArray } from "../lib/decode";
import {
	type PrWorkAction,
	type PrWorkRuleId,
	type PrWorkRuleMatch,
} from "./pr-work-rule-model";
import { PR_WORK_RULES } from "./pr-work-rule-registry";

const WORK_RULE_IDS = new Set<string>(PR_WORK_RULES.map((candidate) => candidate.id));

export const decodePrWorkAction = (value: unknown): PrWorkAction | undefined => {
	if (!isRecord(value)) return undefined;
	if (value.kind === "comment" && typeof value.body === "string") {
		return { kind: "comment", body: value.body };
	}
	if (value.kind === "request-review" && isStringArray(value.reviewers)) {
		return { kind: "request-review", reviewers: value.reviewers };
	}
	return undefined;
};

const isPrWorkRuleId = (value: unknown): value is PrWorkRuleId =>
	typeof value === "string" && WORK_RULE_IDS.has(value);

const isDisposition = (value: unknown): value is PrWorkRuleMatch["disposition"] =>
	value === "worker" || value === "deterministic" || value === "waiting";

const isFold = (value: unknown): value is NonNullable<PrWorkRuleMatch["fold"]> =>
	value === "conflict" || value === "ci" || value === "review";

const decodeActions = (value: unknown): PrWorkAction[] | undefined => {
	if (!Array.isArray(value)) return undefined;
	const decoded = value.map(decodePrWorkAction);
	return decoded.every((action): action is PrWorkAction => action !== undefined)
		? decoded
		: undefined;
};

const decodePrWorkRule = (value: unknown): PrWorkRuleMatch | undefined => {
	if (
		!isRecord(value) ||
		!isPrWorkRuleId(value.id) ||
		typeof value.label !== "string" ||
		!isDisposition(value.disposition) ||
		!(value.fold === undefined || isFold(value.fold))
	) {
		return undefined;
	}

	const action = value.action === undefined ? undefined : decodePrWorkAction(value.action);
	if (value.action !== undefined && action === undefined) return undefined;
	const afterFix = value.afterFix === undefined ? undefined : decodeActions(value.afterFix);
	if (value.afterFix !== undefined && afterFix === undefined) return undefined;

	return {
		id: value.id,
		label: value.label,
		disposition: value.disposition,
		...(value.fold === undefined ? {} : { fold: value.fold }),
		...(action === undefined ? {} : { action }),
		...(afterFix === undefined ? {} : { afterFix }),
	};
};

/** Decode the optional wire form carried by a market row. */
export const decodePrWorkRules = (value: unknown): PrWorkRuleMatch[] | undefined => {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) return undefined;
	const decoded = value.map(decodePrWorkRule);
	return decoded.every((match): match is PrWorkRuleMatch => match !== undefined)
		? decoded
		: undefined;
};
