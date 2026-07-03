// Pure record/JSON utility helpers shared across contexts modules.
// This is a leaf module: it imports NOTHING from contexts.ts or tend-board-format.ts.
// isRecord is the only dependency, pulled from the store layer.

import { isRecord } from "./tend-store";

export function optionalString(value: unknown, field: string): string | undefined {
	if (value == null) return undefined;
	if (typeof value !== "string") throw new Error(`${field} must be a string.`);
	return value;
}

export function optionalNumber(value: unknown, field: string): number | undefined {
	if (value == null) return undefined;
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${field} must be a number.`);
	return value;
}

export function payloadPreview(value: unknown): string {
	try {
		const text = JSON.stringify(value);
		if (!text) return "";
		return text.length <= 500 ? text : `${text.slice(0, 486)}...[truncated]`;
	} catch {
		return String(value).slice(0, 500);
	}
}

export function stringFromKeys(record: Record<string, unknown>, keys: string[]): string | undefined {
	for (const key of keys) {
		const value = record[key];
		if (typeof value === "string" && value.trim()) return value.trim();
		if (typeof value === "number") return String(value);
	}
	return undefined;
}

export function headShaFromItem(item: Record<string, unknown>): string | undefined {
	const direct = stringFromKeys(item, ["headSha", "head_oid", "headRefOid", "head_sha", "latestHeadSha"]);
	if (direct) return direct;
	const head = item.head;
	return isRecord(head) ? stringFromKeys(head, ["sha", "oid"]) : undefined;
}

export function booleanFromKeys(record: Record<string, unknown>, keys: string[]): boolean {
	for (const key of keys) {
		const value = record[key];
		if (value === true) return true;
		if (typeof value === "string" && value.toLowerCase() === "true") return true;
	}
	return false;
}

export function isDraftPr(item: Record<string, unknown>): boolean {
	return booleanFromKeys(item, ["draft", "isDraft", "is_draft"]);
}

export function compactStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

export function normalizedMatchText(value: string): string {
	return value.trim().toLowerCase();
}

export function hasMatchingText(values: string[], expected: string): boolean {
	const normalizedExpected = normalizedMatchText(expected);
	return values.some((value) => normalizedMatchText(value) === normalizedExpected);
}
