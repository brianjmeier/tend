import { isRecord } from "./decode";
import { clip } from "./text";

/** A model provider's HTTP answer to one model call. `lasting` refusals (over budget, unauthorized, forbidden) fail every call on the same key until someone changes the key. */
export type ProviderRefusal = { status: number; key: string | null; lasting: boolean; line: string };

const STATUS = /\b([45]\d\d)\b/;
const KEY_ALIAS = /\bkey(?:_alias)?\s*[=:]\s*['"]?([\w.*-]+)/i;
const MASKED_KEY = /\b(sk-[\w.*]+)/;
const BUDGET = /budget/i;
const MESSAGE_MAX = 300;

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

const bodyOf = (text: string): Record<string, unknown> | null => {
	const start = text.indexOf("{");
	if (start === -1) return null;
	try {
		const body: unknown = JSON.parse(text.slice(start));
		return isRecord(body) ? body : null;
	} catch {
		return null;
	}
};

const kindOf = (status: number, budget: boolean): string | null => {
	if (status === 429) return budget ? "budget exceeded" : "rate limited";
	if (status === 401) return "unauthorized";
	if (status === 403) return "forbidden";
	return null;
};

export const providerRefusalOf = (text: string): ProviderRefusal | null => {
	const flat = collapse(text);
	const found = STATUS.exec(flat);
	if (found === null) return null;
	const status = Number(found[1]);
	const body = bodyOf(flat);
	const detail = body !== null && isRecord(body.error) ? body.error : body;
	const message = detail !== null && typeof detail.message === "string" ? collapse(detail.message) : "";
	const type = detail !== null && typeof detail.type === "string" ? detail.type : "";
	const budget = type === "budget_exceeded" || BUDGET.test(flat);
	const key = KEY_ALIAS.exec(flat)?.[1] ?? MASKED_KEY.exec(flat)?.[1] ?? null;
	const lasting = status === 401 || status === 403 || (status === 429 && budget);
	const kind = kindOf(status, budget);
	const named = `the model provider answered ${String(status)}${kind === null ? "" : ` (${kind})`}${key === null ? "" : ` for key ${key}`}`;
	const line = lasting || message === "" ? named : `${named}: ${clip(message, MESSAGE_MAX)}`;
	return { status, key, lasting, line };
};
