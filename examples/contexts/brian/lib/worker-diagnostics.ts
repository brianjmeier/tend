/** Bounded, provider-neutral diagnostics from Tend's public conversation snapshot. */
export type WorkerResult = {
	status: "succeeded" | "failed" | "cancelled" | "unknown";
	at: string;
	summary: string;
	error?: { category: string; message: string; retryable: boolean; httpStatus?: number };
	model?: string;
	thinkingLevel?: string;
	revision?: number;
};
export type WorkerTranscript = {
	items: unknown[];
	status?: string;
	epoch?: number;
	revision?: number;
	model?: unknown;
	thinkingLevel?: string | null;
};
export const recordOf = (v: unknown): Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const diagnosticText = (s: string): string =>
	s
		.replace(/(Bearer\s+)[^\s"']+/gi, "$1[redacted]")
		.replace(
			/(["']?(?:api[_-]?key|authorization|access_token|secret)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
			"$1[redacted]",
		)
		.slice(0, 2000);
export const modelName = (value: unknown): string | undefined => {
	if (typeof value === "string") return value;
	const m = recordOf(value);
	return typeof m.provider === "string" && typeof m.id === "string"
		? `${m.provider}/${m.id}`
		: undefined;
};
/** A provider saying the money is out: LiteLLM's `budget_exceeded` 429, an exhausted quota or credit balance — an error waking the worker cannot fix. */
export const BUDGET_EXHAUSTED = /budget_exceeded|budget has been exceeded|budget.{0,40}(exceed|exhaust)|(exceed|exhaust).{0,30}budget/i;

const CATEGORY_OF_STATUS: Record<number, string> = { 400: "invalid_request", 401: "authentication", 403: "authentication", 429: "rate_limit" };
const categoryOfStatus = (httpStatus: number | undefined): string => (httpStatus === undefined ? "provider" : CATEGORY_OF_STATUS[httpStatus] ?? "provider");

/** The message an item carries: its `message` when it wraps one, itself otherwise. */
const spokenIn = (item: unknown): Record<string, unknown> => {
	const outer = recordOf(item);
	return outer.message ? recordOf(outer.message) : outer;
};

const isSaid = (message: Record<string, unknown>): boolean => message.role === "user" || message.role === "assistant";

/** The latest thing said in the transcript, by either side. Only the newest
 *  assistant response of the current turn may determine its outcome: tool
 *  failures, quoted user errors and old failures followed by a new prompt do
 *  not, and a user message newer than any assistant one means no verdict. */
const latestSaidIn = (items: readonly unknown[]): Record<string, unknown> | undefined => {
	for (let index = items.length - 1; index >= 0; index--) {
		const said = spokenIn(items[index]);
		if (isSaid(said)) return said;
	}
	return undefined;
};

const hasErrored = (message: Record<string, unknown>): boolean =>
	message.stopReason === "error" || typeof message.errorMessage === "string";

const errorMessageOf = (message: Record<string, unknown>): string =>
	diagnosticText(
		typeof message.errorMessage === "string" && message.errorMessage.trim().length > 0
			? message.errorMessage
			: "Agent request failed without an error message.",
	);

const httpStatusIn = (message: string): number | undefined => {
	const status = message.match(/\b([45]\d{2})\b/);
	return status ? Number(status[1]) : undefined;
};

/* A provider saying the money is out reads as a 429, but waking the worker
   fixes nothing — the cap is a person's to raise. It is never retried. */
const failedResult = (base: WorkerResult, message: string): WorkerResult => {
	const httpStatus = httpStatusIn(message);
	const budget = BUDGET_EXHAUSTED.test(message);
	const retryable = !budget && (httpStatus === 429 || (httpStatus !== undefined && httpStatus >= 500));
	return {
		...base,
		status: "failed",
		summary: message,
		error: {
			category: budget ? "budget" : categoryOfStatus(httpStatus),
			message,
			retryable,
			...(httpStatus === undefined ? {} : { httpStatus }),
		},
	};
};

export function resultFromTranscript(
	snapshot: WorkerTranscript,
	at: string,
	reported = false,
): WorkerResult {
	const model = modelName(snapshot.model);
	const base: WorkerResult = {
		status: reported ? "succeeded" : "unknown",
		at,
		summary: reported ? "Worker reported and returned." : "Worker came to rest without reporting.",
		...(model ? { model } : {}),
		...(snapshot.thinkingLevel ? { thinkingLevel: snapshot.thinkingLevel } : {}),
		...(snapshot.revision === undefined ? {} : { revision: snapshot.revision }),
	};
	const latest = latestSaidIn(snapshot.items);
	if (latest === undefined || latest.role !== "assistant") return base;
	if (latest.stopReason === "aborted") return { ...base, status: "cancelled", summary: "Worker turn was aborted." };
	return hasErrored(latest) ? failedResult(base, errorMessageOf(latest)) : base;
}

export type WorkerModel = {
	id: string;
	name: string;
	provider: string;
	modelId: string;
	reasoning?: boolean;
};
export function modelsFromInfo(info: { models: unknown }): WorkerModel[] {
	const raw = Array.isArray(info.models) ? info.models : recordOf(info.models).models;
	if (!Array.isArray(raw)) throw new Error("The agent returned no usable model catalog.");
	return raw.flatMap((value) => {
		const m = recordOf(value);
		if (typeof m.id !== "string" || typeof m.provider !== "string") return [];
		return [
			{
				id: `${m.provider}/${m.id}`,
				provider: m.provider,
				modelId: m.id,
				name: typeof m.name === "string" ? m.name : m.id,
				...(typeof m.reasoning === "boolean" ? { reasoning: m.reasoning } : {}),
			},
		];
	});
}
