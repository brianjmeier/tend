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
/** What a worker's transcript read carries, read tolerantly: Tend's rows
 *  (`{ item, cursor?, preview? }` over `ConversationItem`) and the program's
 *  description, whose reserved `model` and `effort` settings say what the
 *  worker wears — at rest as much as alive. A bare item is read too. A
 *  chip is the program's own words and is never read for a fact. */
export type WorkerTranscript = {
	items: readonly unknown[];
	status?: string;
	epoch?: number;
	revision?: number;
	program?: { settings?: readonly unknown[] };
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
/** The item a transcript row carries — a Tend row's `item`, else the value itself. */
export const itemOf = (row: unknown): Record<string, unknown> => {
	const outer = recordOf(row);
	return outer.item === undefined ? outer : recordOf(outer.item);
};
/** The value a program declared for a reserved setting id, when it is a string. */
const settingValueOf = (program: WorkerTranscript["program"], id: string): string | undefined => {
	const settings = program?.settings;
	if (!Array.isArray(settings)) return undefined;
	for (const setting of settings) {
		const record = recordOf(setting);
		if (record.id === id && typeof record.value === "string") return record.value;
	}
	return undefined;
};
/** The common cancellation fact: an `aborted` note part, on any adapter. */
const hasAbortedNote = (parts: unknown): boolean =>
	Array.isArray(parts) &&
	parts.some((part) => {
		const record = recordOf(part);
		return record.kind === "note" && record.note === "aborted";
	});
/** pi's own stop reasons, the vocabulary its transport reads. */
const PI_STOP_REASONS: ReadonlySet<string> = new Set(["stop", "length", "toolUse", "tool_use", "error", "aborted"]);
/** pi compatibility, read ONLY from the structured `detail` the pi adapter
 *  keeps beside each item. A generic adapter's agent rows carry no such
 *  detail and stay honest unknown; prose, tool errors, and quoted user
 *  errors can never be mistaken for the provider's failure. */
const piFailureOf = (detail: unknown): { message: string } | "aborted" | undefined => {
	const record = recordOf(detail);
	if (Object.keys(record).length === 0) return undefined;
	if (record.role !== "assistant") return undefined;
	if (typeof record.stopReason !== "string" || !PI_STOP_REASONS.has(record.stopReason)) return undefined;
	if (record.stopReason === "aborted") return "aborted";
	const explicit =
		typeof record.errorMessage === "string" && record.errorMessage.trim().length > 0
			? record.errorMessage
			: undefined;
	if (record.stopReason !== "error" && explicit === undefined) return undefined;
	return { message: explicit ?? "Agent request failed without an error message." };
};
/** A provider saying the money is out: LiteLLM's `budget_exceeded` 429, an
 *  exhausted quota or credit balance — an error waking the worker cannot fix. */
export const BUDGET_EXHAUSTED =
	/budget_exceeded|budget has been exceeded|budget.{0,40}(exceed|exhaust)|(exceed|exhaust).{0,30}budget/i;
const CATEGORY_OF_STATUS: Record<number, string> = {
	400: "invalid_request",
	401: "authentication",
	403: "authentication",
	429: "rate_limit",
};
const categoryOfStatus = (httpStatus: number | undefined): string =>
	httpStatus === undefined ? "provider" : CATEGORY_OF_STATUS[httpStatus] ?? "provider";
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
	const model = settingValueOf(snapshot.program, "model");
	const thinkingLevel = settingValueOf(snapshot.program, "effort");
	const base: WorkerResult = {
		status: reported ? "succeeded" : "unknown",
		at,
		summary: reported ? "Worker reported and returned." : "Worker came to rest without reporting.",
		...(model === undefined ? {} : { model }),
		...(thinkingLevel === undefined ? {} : { thinkingLevel }),
		...(snapshot.revision === undefined ? {} : { revision: snapshot.revision }),
	};
	// Only the latest agent response in the current turn may determine its
	// outcome. Tool failures, quoted user errors, and old failures followed by
	// a new prompt do not. A common `aborted` note is the one cancellation
	// fact every adapter speaks, and it overrides a reported success.
	const items: readonly unknown[] = Array.isArray(snapshot.items) ? snapshot.items : [];
	for (let i = items.length - 1; i >= 0; i--) {
		const item = itemOf(items[i]);
		if (item.role === "user") break;
		if (hasAbortedNote(item.parts))
			return { ...base, status: "cancelled", summary: "Worker turn was aborted." };
		if (item.role === "agent") {
			const pi = piFailureOf(item.detail);
			if (pi === "aborted") return { ...base, status: "cancelled", summary: "Worker turn was aborted." };
			if (pi === undefined) break;
			return failedResult(base, diagnosticText(pi.message));
		}
	}
	return base;
}

export type WorkerModel = {
	id: string;
	/** Exact value the selected program accepts for its model setting. */
	value: string;
	label: string;
	name: string;
	provider?: string;
	modelId?: string;
	reasoning?: boolean;
	cost?: { input: number; output: number };
	contextWindow?: number;
	maxTokens?: number;
	input?: ("text" | "image")[];
	image?: boolean;
	/** Display grouping supplied by the program; never inferred from a route. */
	legacy?: boolean;
};
export function modelsFromInfo(info: { models: unknown }): WorkerModel[] {
	const raw = Array.isArray(info.models) ? info.models : recordOf(info.models).models;
	if (!Array.isArray(raw)) throw new Error("The agent returned no usable model catalog.");
	return raw.flatMap((value) => {
		const m = recordOf(value);
		const route = typeof m.provider === "string" && typeof m.id === "string" ? (m.provider === "" ? m.id : `${m.provider}/${m.id}`) : undefined;
		const selected = typeof m.value === "string" ? m.value : route;
		if (selected === undefined || selected.length === 0 || selected.length > 4096 || /[\x00-\x1f\x7f]/.test(selected)) return [];
		const label = typeof m.label === "string" && m.label.length > 0 && m.label.length <= 200 && !/[\x00-\x1f\x7f]/.test(m.label)
			? m.label : typeof m.name === "string" && m.name.length > 0 && m.name.length <= 200 && !/[\x00-\x1f\x7f]/.test(m.name) ? m.name : selected;
		const slash = selected.indexOf("/");
		const routed = slash > 0 && slash < selected.length - 1;
		const cost = recordOf(m.cost);
		const rate = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1_000_000;
		const tokens = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 1_000_000_000;
		const input = Array.isArray(m.input) && m.input.length > 0 && m.input.length <= 2 && m.input.includes("text") && m.input.every(kind => kind === "text" || kind === "image")
			? [...new Set(m.input)] as ("text" | "image")[] : undefined;
		return [
			{
				id: selected, value: selected, label, name: label,
				...(routed ? { provider: selected.slice(0, slash), modelId: selected.slice(slash + 1) } : {}),
				...(typeof m.reasoning === "boolean" ? { reasoning: m.reasoning } : {}),
				...(typeof m.legacy === "boolean" ? { legacy: m.legacy } : {}),
				...(rate(cost.input) && rate(cost.output) ? { cost: { input: cost.input, output: cost.output } } : {}),
				...(tokens(m.contextWindow) ? { contextWindow: m.contextWindow } : {}),
				...(tokens(m.maxTokens) ? { maxTokens: m.maxTokens } : {}),
				...(input === undefined ? {} : { input, image: input.includes("image") }),
				...(input === undefined && typeof m.image === "boolean" ? { image: m.image } : {}),
			},
		];
	});
}
