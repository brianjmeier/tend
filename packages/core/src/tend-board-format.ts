// Board PRESENTATION layer: pure functions that take records/events and return
// display strings/objects. No module-level singletons. Extracted from contexts.ts.

import type { InboxEventRecord, InboxRecord, ContextRecord } from "./tend-types";
import { isRecord, listInboxEvents, nowIso } from "./tend-store";
import {
	booleanFromKeys,
	compactStringArray,
	hasMatchingText,
	headShaFromItem,
	isDraftPr,
	normalizedMatchText,
	optionalNumber,
	optionalString,
	payloadPreview,
	stringFromKeys,
} from "./tend-record-utils";

// ---------------------------------------------------------------------------
// Board presentation functions (pure, no singletons).
// ---------------------------------------------------------------------------

export function valueAtPath(source: unknown, pathSpec: unknown): unknown {
	const pathText = typeof pathSpec === "string" ? pathSpec.trim() : "";
	if (!pathText) return undefined;
	let current: unknown = source;
	for (const part of pathText.split(".")) {
		if (!part) continue;
		if (Array.isArray(current)) {
			const index = Number(part);
			current = Number.isInteger(index) ? current[index] : undefined;
		} else if (isRecord(current)) {
			current = current[part];
		} else {
			return undefined;
		}
	}
	return current;
}

function firstValueAtPath(source: unknown, paths: unknown): unknown {
	if (Array.isArray(paths)) {
		for (const pathSpec of paths) {
			const value = valueAtPath(source, pathSpec);
			if (value != null && value !== "") return value;
		}
		return undefined;
	}
	return valueAtPath(source, paths);
}

export function labelize(value: unknown): string {
	const text = String(value ?? "").trim();
	if (!text) return "";
	return text.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function formatBoardValue(field: Record<string, unknown>, event: InboxEventRecord): string {
	const source = firstValueAtPath(event, field.path ?? field.paths);
	const format = optionalString(field.format, "field.format") ?? "text";
	const values = isRecord(field.values) ? field.values : {};
	const key = String(source ?? "").trim();
	const match = isRecord(values[key]) ? values[key] : isRecord(values[normalizedMatchText(key)]) ? values[normalizedMatchText(key)] : undefined;
	const fallback = optionalString(field.fallback, "field.fallback") ?? "";
	const prefix = optionalString(field.prefix, "field.prefix") ?? "";
	const suffix = optionalString(field.suffix, "field.suffix") ?? "";
	const separator = optionalString(field.separator, "field.separator") ?? ", ";
	const limit = Math.max(1, Math.min(10, Math.floor(optionalNumber(field.limit, "field.limit") ?? 3)));
	let value = optionalString(match?.label, "field.values.label") ?? "";
	if (!value && Array.isArray(source)) {
		const items = source.map(labelize).filter(Boolean);
		value = format === "count" ? String(items.length) : items.slice(0, limit).join(separator);
		if (format !== "count" && items.length > limit) value = `${value}${separator}+${items.length - limit}`;
	} else if (!value && isRecord(source)) {
		value = format === "count" ? String(Object.keys(source).length) : payloadPreview(source);
	} else if (!value && source != null && source !== "") {
		value = format === "json" ? JSON.stringify(source) : labelize(source);
	}
	return value ? `${prefix}${value}${suffix}` : fallback;
}

function normalizeBoardTone(value: unknown): string {
	const tone = typeof value === "string" ? value.trim().toLowerCase() : "";
	return ["accent", "success", "warning", "danger", "muted", "neutral"].includes(tone) ? tone : "neutral";
}

export function boardRowState(section: Record<string, unknown>, event: InboxEventRecord): Record<string, unknown> | undefined {
	const state = isRecord(section.state) ? section.state : undefined;
	if (!state) return undefined;
	const source = firstValueAtPath(event, state.path ?? state.paths);
	const formatted = formatBoardValue(state, event);
	const key = String(source ?? formatted ?? "").trim();
	const values = isRecord(state.values) ? state.values : {};
	const match = (isRecord(values[key]) ? values[key] : isRecord(values[normalizedMatchText(key)]) ? values[normalizedMatchText(key)] : undefined) as
		| Record<string, unknown>
		| undefined;
	const fallback = isRecord(state.fallback) ? state.fallback : {};
	const label =
		optionalString(match?.label ?? fallback.label, "board.state.label") ||
		(formatted && formatted !== key ? formatted : labelize(source)) ||
		optionalString(state.label, "board.state.defaultLabel") ||
		"";
	if (!label) return undefined;
	return {
		label,
		tone: normalizeBoardTone(match?.tone ?? fallback.tone ?? state.tone),
		icon: optionalString(match?.icon ?? fallback.icon ?? state.icon, "board.state.icon"),
		value: key,
	};
}

export function boardStatusSections(context: ContextRecord, inboxes: InboxRecord[]) {
	const board = isRecord(context.board) ? context.board : undefined;
	const sections = Array.isArray(board?.sections) ? board.sections.filter(isRecord) : [];
	return sections.map((section) => {
		const source = isRecord(section.source) ? section.source : {};
		const inboxId = optionalString(source.inboxId ?? section.inboxId, "board.section.inboxId") || inboxes.find((inbox) => inbox.contextId === context.id)?.id;
		const statuses = compactStringArray(source.statuses ?? section.statuses);
		const limit = Math.max(1, Math.min(10, Math.floor(optionalNumber(source.limit ?? section.limit, "board.section.limit") ?? 3)));
		const fields = Array.isArray(section.fields) ? section.fields.filter(isRecord) : [];
		const events = inboxId
			? listInboxEvents(inboxId, 1000)
					.filter((event) => !statuses.length || statuses.includes(event.status))
					.sort((a, b) => String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? "")))
					.slice(0, limit)
			: [];
		return {
			id: optionalString(section.id, "board.section.id") ?? inboxId ?? "section",
			title: optionalString(section.title, "board.section.title") ?? "Status",
			empty: optionalString(section.empty, "board.section.empty") ?? "No items",
			inboxId,
			count: events.length,
			rows: events.map((event) => ({
				id: event.id,
				status: event.status,
				type: event.type,
				title: labelize(firstValueAtPath(event, section.itemTitlePath ?? section.titlePath) ?? event.payloadPreview),
				state: boardRowState(section, event),
				fields: fields.map((field) => ({
					label: optionalString(field.label, "board.field.label") ?? "",
					value: formatBoardValue(field, event),
				})),
			})),
		};
	});
}

function collectCheckRecords(value: unknown, output: Array<{ name: string; state: string }>, depth = 0) {
	if (depth > 5) return;
	if (Array.isArray(value)) {
		for (const item of value) collectCheckRecords(item, output, depth + 1);
		return;
	}
	if (!isRecord(value)) return;
	const name = stringFromKeys(value, ["name", "context", "checkName", "workflowName", "jobName"]);
	const state = stringFromKeys(value, ["conclusion", "state", "status", "bucket"]);
	if (name && state) output.push({ name, state });
	for (const key of ["checks", "checkRuns", "check_runs", "contexts", "nodes", "jobs", "statuses", "statusCheckRollup", "ci"]) {
		if (key in value) collectCheckRecords(value[key], output, depth + 1);
	}
}

export function isFailedCheckState(state: string): boolean {
	return ["failure", "failed", "error", "timed_out", "timedout", "action_required", "cancelled"].includes(state.toLowerCase());
}

function jobMatches(name: string, jobs: string[]): boolean {
	if (!jobs.length) return true;
	const normalized = name.toLowerCase();
	return jobs.some((job) => {
		const expected = job.toLowerCase();
		return normalized === expected || normalized.includes(expected);
	});
}

export function failedJobsForItem(item: Record<string, unknown>, jobs: string[]): Array<{ name: string; state: string }> {
	const checks: Array<{ name: string; state: string }> = [];
	collectCheckRecords(item, checks);
	const failed = checks.filter((check) => isFailedCheckState(check.state) && jobMatches(check.name, jobs));
	if (failed.length) return failed;
	const ci = stringFromKeys(item, ["ci", "checkConclusion", "status"]);
	if (!jobs.length && ci && isFailedCheckState(ci)) return [{ name: "ci", state: ci }];
	return [];
}

export function hasConflicts(item: Record<string, unknown>): boolean {
	if (booleanFromKeys(item, ["conflicts", "hasConflicts", "isConflicted"])) return true;
	const text = stringFromKeys(item, ["conflicts", "mergeableState", "mergeable_state", "mergeStateStatus"]);
	if (!text) return false;
	return ["dirty", "conflicting", "has conflicts", "blocked"].includes(text.toLowerCase());
}

export function hasRequestedChanges(item: Record<string, unknown>): boolean {
	if (booleanFromKeys(item, ["requestedChanges", "changesRequested"])) return true;
	const decision = stringFromKeys(item, ["reviewDecision", "reviewState"]);
	if (decision?.toUpperCase() === "CHANGES_REQUESTED") return true;
	for (const key of ["humanChangesRequested", "human_changes_requested", "reviews", "latestReviews"]) {
		const value = item[key];
		if (!Array.isArray(value)) continue;
		if (
			value.some((review) => {
				if (!isRecord(review)) return false;
				return stringFromKeys(review, ["state"])?.toUpperCase() === "CHANGES_REQUESTED";
			})
		) {
			return true;
		}
	}
	return false;
}

export function reviewedByMe(item: Record<string, unknown>): boolean {
	if (booleanFromKeys(item, ["reviewedByMe", "viewerHasReviewed"])) return true;
	const viewer = stringFromKeys(item, ["viewer"]);
	for (const key of ["reviews", "latestReviews"]) {
		const value = item[key];
		if (!Array.isArray(value)) continue;
		if (
			value.some((review) => {
				if (!isRecord(review)) return false;
				const actor = stringFromKeys(review, ["actor", "author", "login"]);
				const state = stringFromKeys(review, ["state"])?.toUpperCase();
				return !!viewer && actor === viewer && ["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(state ?? "");
			})
		) {
			return true;
		}
	}
	return false;
}

export function pollItemMeta(item: Record<string, unknown>, previous: Record<string, unknown> | undefined): Record<string, unknown> {
	const headSha = headShaFromItem(item);
	const currentReviewed = reviewedByMe(item);
	return {
		headSha,
		draft: isDraftPr(item),
		reviewedByMe: currentReviewed || previous?.reviewedByMe === true,
		lastSeenAt: nowIso(),
	};
}

export function boardCiSummary(item: Record<string, unknown>): { status: string; label: string } {
	const checks: Array<{ name: string; state: string }> = [];
	collectCheckRecords(item, checks);
	const failed = checks.filter((check) => isFailedCheckState(check.state));
	if (failed.length) return { status: "red", label: `red ${failed.length}` };
	const pending = checks.filter((check) => ["pending", "queued", "in_progress", "waiting", "requested"].includes(check.state.toLowerCase()));
	if (pending.length) return { status: "pending", label: `pending ${pending.length}` };
	if (checks.length) return { status: "green", label: "green" };
	const ci = stringFromKeys(item, ["ci", "checkConclusion", "status"]);
	return ci ? { status: normalizedMatchText(ci), label: labelize(ci) } : { status: "unknown", label: "unknown" };
}

export function boardReviewSummary(item: Record<string, unknown>): { status: string; label: string } {
	const viewer = stringFromKeys(item, ["viewer"]) ?? "";
	const requestedReviewers = compactStringArray(item.requestedReviewers);
	if (hasRequestedChanges(item)) return { status: "changes_requested", label: "changes requested" };
	const reviews = Array.isArray(item.reviews) ? item.reviews.filter(isRecord) : [];
	if (reviews.some((review) => stringFromKeys(review, ["state"])?.toUpperCase() === "APPROVED")) return { status: "approved", label: "approved" };
	if (reviewedByMe(item)) return { status: "reviewed", label: "reviewed" };
	if (viewer && hasMatchingText(requestedReviewers, viewer)) return { status: "waiting_for_you", label: "waiting for you" };
	return { status: "owner_match", label: "owner match" };
}

export function eventPayload(item: Record<string, unknown>, details: Record<string, unknown>) {
	const ci = boardCiSummary(item);
	const review = boardReviewSummary(item);
	const reason = stringFromKeys(details, ["reason"]);
	const eligibility = stringFromKeys(details, ["eligibility"]);
	const failedJobsText = Array.isArray(details.failedJobs)
		? (details.failedJobs as Array<{ name?: string; state?: string }>).map((job) => `${job.name ?? "job"}:${job.state ?? "failed"}`).join(", ")
		: undefined;
	return {
		...item,
		event: {
			...details,
			reasonLabel: reason ? labelize(reason) : undefined,
			eligibilityLabel: eligibility ? labelize(eligibility) : undefined,
			ciStatus: ci.status,
			ciLabel: ci.label,
			reviewStatus: review.status,
			reviewLabel: review.label,
			failedJobsText,
			failedJobsLabel: failedJobsText || "none",
		},
	};
}
