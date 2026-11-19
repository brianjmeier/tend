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
	items: readonly unknown[];
	status?: string;
	exit?: { code: number | null } | null;
	turnEnd?: { kind: string };
	epoch?: number;
	revision?: number;
	program?: { settings?: readonly unknown[] };
};
export const recordOf = (v: unknown): Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const redactedText = (s: string): string =>
	s
		.replace(/(Bearer\s+)[^\s"']+/gi, "$1[redacted]")
		.replace(
			/(["']?(?:api[_-]?key|authorization|access_token|secret)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
			"$1[redacted]",
		);
export const diagnosticText = (s: string): string => redactedText(s).slice(0, 2000);
export const modelName = (value: unknown): string | undefined => {
	if (typeof value === "string") return value;
	const m = recordOf(value);
	return typeof m.provider === "string" && typeof m.id === "string"
		? `${m.provider}/${m.id}`
		: undefined;
};
export const itemOf = (row: unknown): Record<string, unknown> => {
	const outer = recordOf(row);
	return outer.item === undefined ? outer : recordOf(outer.item);
};
const settingValueOf = (program: WorkerTranscript["program"], id: string): string | undefined => {
	const settings = program?.settings;
	if (!Array.isArray(settings)) return undefined;
	for (const setting of settings) {
		const record = recordOf(setting);
		if (record.id === id && typeof record.value === "string") return record.value;
	}
	return undefined;
};
const hasAbortedNote = (parts: unknown): boolean =>
	Array.isArray(parts) &&
	parts.some((part) => {
		const record = recordOf(part);
		return record.kind === "note" && record.note === "aborted";
	});
const PI_STOP_REASONS: ReadonlySet<string> = new Set(["stop", "length", "toolUse", "tool_use", "error", "aborted"]);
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
type FailureFacts = { httpStatus: number | undefined; message: string };
const isServerStatus = (status: number | undefined): boolean => status !== undefined && status >= 500 && status <= 599;
const TEMPORARY_FAILURES: readonly ((failure: FailureFacts) => boolean)[] = [
	({ httpStatus }) => httpStatus === 429,
	({ httpStatus }) => isServerStatus(httpStatus),
	({ message }) => /ECONNRESET|ETIMEDOUT|fetch failed|socket hang up|overloaded/i.test(message),
	({ message }) => /NotFoundError/.test(message) && /No fallback model group/i.test(message),
	({ httpStatus, message }) => httpStatus === 404 && /model group/i.test(message),
];
const NEVER_TEMPORARY_STATUS: ReadonlySet<number> = new Set([400, 401, 403]);
const isTemporary = (failure: FailureFacts): boolean =>
	!BUDGET_EXHAUSTED.test(failure.message) &&
	!(failure.httpStatus !== undefined && NEVER_TEMPORARY_STATUS.has(failure.httpStatus)) &&
	TEMPORARY_FAILURES.some((matches) => matches(failure));
const failedResult = (base: WorkerResult, message: string): WorkerResult => {
	const httpStatus = httpStatusIn(message);
	const budget = BUDGET_EXHAUSTED.test(message);
	return {
		...base,
		status: "failed",
		summary: message,
		error: {
			category: budget ? "budget" : categoryOfStatus(httpStatus),
			message,
			retryable: isTemporary({ httpStatus, message }),
			...(httpStatus === undefined ? {} : { httpStatus }),
		},
	};
};
export const restedAtOf = (snapshot: WorkerTranscript): string | null => {
	const items: readonly unknown[] = Array.isArray(snapshot.items) ? snapshot.items : [];
	const at = itemOf(items[items.length - 1]).at;
	return typeof at === "string" ? at : null;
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
		at: restedAtOf(snapshot) ?? at,
		summary: reported ? "Worker reported and returned." : "Worker came to rest without reporting.",
		...(model === undefined ? {} : { model }),
		...(thinkingLevel === undefined ? {} : { thinkingLevel }),
		...(snapshot.revision === undefined ? {} : { revision: snapshot.revision }),
	};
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
	const exited = snapshot.status === "failed" || (snapshot.exit ?? null) !== null || snapshot.turnEnd?.kind === "exited";
	if (!reported && exited)
		return { ...base, status: "failed", summary: "program exited before reporting" };
	return base;
}
export const CHECKER_UNAVAILABLE = "PERMISSION_CHECKER_UNAVAILABLE";
const CHECKER_UNAVAILABLE_LINE = new RegExp(`^(?:Error: )?${CHECKER_UNAVAILABLE}$`, "m");
const isCheckerUnavailablePart = (part: unknown): boolean => {
	const record = recordOf(part);
	return record.kind === "tool" && record.state === "failed" && typeof record.output === "string" && CHECKER_UNAVAILABLE_LINE.test(record.output);
};
export const hasMetCheckerOutage = (snapshot: WorkerTranscript): boolean => {
	const items: readonly unknown[] = Array.isArray(snapshot.items) ? snapshot.items : [];
	for (let i = items.length - 1; i >= 0; i--) {
		const item = itemOf(items[i]);
		if (item.role === "user") return false;
		if (Array.isArray(item.parts) && item.parts.some(isCheckerUnavailablePart)) return true;
	}
	return false;
};
const FINAL_MESSAGE_MAX = 8_000;
export const textOf = (parts: unknown): string =>
	Array.isArray(parts)
		? parts
				.flatMap((part) => {
					const record = recordOf(part);
					return record.kind === "text" && typeof record.text === "string" ? [record.text] : [];
				})
				.join("\n\n")
				.trim()
		: "";
export const CONTINUE_INSTRUCTION = "Continue the interrupted work.";
export const interruptedByRestart = (snapshot: WorkerTranscript): boolean => {
	const items: readonly unknown[] = Array.isArray(snapshot.items) ? snapshot.items : [];
	for (let i = items.length - 1; i >= 0; i--) {
		const item = itemOf(items[i]);
		if (item.role === "agent") return false;
		if (item.role === "user") return textOf(item.parts) === CONTINUE_INSTRUCTION;
	}
	return false;
};
export const finalMessageOf = (snapshot: WorkerTranscript): string | null => {
	const items: readonly unknown[] = Array.isArray(snapshot.items) ? snapshot.items : [];
	for (let i = items.length - 1; i >= 0; i--) {
		const item = itemOf(items[i]);
		if (item.role === "user") return null;
		if (item.role === "agent") {
			const message = textOf(item.parts);
			if (message === "") return null;
			return message.length <= FINAL_MESSAGE_MAX ? message : `${message.slice(0, FINAL_MESSAGE_MAX)}…`;
		}
	}
	return null;
};

export type WorkerModel = {
	id: string;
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
	legacy?: boolean;
	resolves?: string;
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
				...(typeof m.resolves === "string" && m.resolves.length > 0 && m.resolves.length <= 4096 && !/[\x00-\x1f\x7f]/.test(m.resolves) ? { resolves: m.resolves } : {}),
			},
		];
	});
}
