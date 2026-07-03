// Pure param validation / parsing helpers ported verbatim from the TEND
// extension wiring (agent/extensions/tend.ts, milestone M3). These are the
// singleton-free, pi-free assertions and parsers the tool handlers lean on:
// typed field validators (assertStringArray/optionalBoolean/optionalRecord/…),
// the session/workspace policy coercers, and the JSON/CLI parsing helpers
// (stableStringify, extractJsonValue, parseCliJsonObject, parseRecipeParamAssignment).
//
// optionalString/optionalNumber deliberately stay in tend-record-utils — they
// predate this module and are already shared — so we import them rather than
// duplicate them.

import { isRecord } from "./tend-store";
import type { ContextRecord, SessionParams, SessionStartPolicy, WorkspaceIsolation, WorkspaceRefreshPolicy } from "./tend-types";

export function assertStringArray(value: unknown, field: string): string[] | undefined {
	if (value == null) return undefined;
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
		throw new Error(`${field} must be an array of strings.`);
	}
	return value;
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
	if (value == null) return undefined;
	if (typeof value !== "boolean") throw new Error(`${field} must be a boolean.`);
	return value;
}

export function optionalRecord(value: unknown, field: string): Record<string, unknown> | undefined {
	if (value == null) return undefined;
	if (!isRecord(value)) throw new Error(`${field} must be an object.`);
	return value;
}

export function optionalRecordArray(value: unknown, field: string): Record<string, unknown>[] | undefined {
	if (value == null) return undefined;
	if (!Array.isArray(value) || value.some((item) => !isRecord(item))) {
		throw new Error(`${field} must be an array of objects.`);
	}
	return value as Record<string, unknown>[];
}

export function optionalSessionStartPolicy(value: unknown, field: string): SessionStartPolicy | undefined {
	if (value == null) return undefined;
	if (value === "manual" || value === "automatic") return value;
	throw new Error(`${field} must be manual or automatic.`);
}

export function optionalWorkspaceIsolation(value: unknown, field: string): WorkspaceIsolation | undefined {
	if (value == null) return undefined;
	if (value === "shallow-clone") return value;
	throw new Error(`${field} must be shallow-clone.`);
}

export function optionalWorkspaceRefreshPolicy(value: unknown, field: string): WorkspaceRefreshPolicy | undefined {
	if (value == null) return undefined;
	if (value === "clean-only" || value === "never") return value;
	throw new Error(`${field} must be clean-only or never.`);
}

export function workspaceRefreshPolicyFor(context: ContextRecord, params?: SessionParams): WorkspaceRefreshPolicy {
	return optionalWorkspaceRefreshPolicy(params?.workspaceRefreshPolicy, "workspaceRefreshPolicy") ?? context.workspaceRefreshPolicy ?? "clean-only";
}

export function stableStringify(value: unknown): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
	const record = value as Record<string, unknown>;
	return `{${Object.keys(record)
		.sort()
		.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
		.join(",")}}`;
}

export function extractJsonValue(text: string): unknown {
	const trimmed = text.trim();
	if (!trimmed) return undefined;
	try {
		return JSON.parse(trimmed);
	} catch {
		// Continue with loose extraction.
	}
	const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fence) return JSON.parse(fence[1].trim());
	const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0);
	if (!starts.length) return undefined;
	const start = Math.min(...starts);
	for (let end = trimmed.length; end > start; end--) {
		try {
			return JSON.parse(trimmed.slice(start, end).trim());
		} catch {
			// Try a shorter suffix.
		}
	}
	return undefined;
}

export function parseCliJsonObject(value: string, field: string): Record<string, unknown> {
	const parsed = JSON.parse(value);
	if (!isRecord(parsed)) throw new Error(`${field} must be a JSON object.`);
	return parsed;
}

export function parseRecipeParamAssignment(value: string): [string, unknown] {
	const index = value.indexOf("=");
	if (index <= 0) throw new Error(`Recipe param assignment must be key=value: ${value}`);
	const key = value.slice(0, index).trim();
	if (!key) throw new Error(`Recipe param key is required: ${value}`);
	const raw = value.slice(index + 1).trim();
	if (!raw) return [key, ""];
	try {
		return [key, JSON.parse(raw)];
	} catch {
		return [key, raw];
	}
}

export function asBoolean(value: unknown): boolean {
	return value === true || value === "true" || value === 1;
}
