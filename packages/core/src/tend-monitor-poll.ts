// Monitor POLL derivation layer: the source/GitHub-PR product rules that turn a
// polled item list into inbox events. Pure functions — no spawn/exec, no module
// singletons. Extracted from contexts.ts (the exec/spawn wiring for runPoll /
// runGithubPrPoll stays there because it is tightly coupled to contexts.ts-local
// command runners).
//
// CRITICAL: eventSpecsForPollItem encodes subtle rules about which events fire
// (draft suppression, reviewedByMe gating, head-sha change detection, the intent
// switch). This is pure code-motion — do NOT alter the conditions.

import type { MonitorRecord } from "./tend-types";
import { isRecord } from "./tend-store";
import { eventPayload, failedJobsForItem, hasConflicts, hasRequestedChanges } from "./tend-board-format";

// ---------------------------------------------------------------------------
// Tiny private utilities copied from contexts.ts to avoid circular imports
// (same pattern as tend-board-format). These remain duplicated in contexts.ts
// where other call sites still use them.
// ---------------------------------------------------------------------------

function stringFromKeys(record: Record<string, unknown>, keys: string[]): string | undefined {
	for (const key of keys) {
		const value = record[key];
		if (typeof value === "string" && value.trim()) return value.trim();
		if (typeof value === "number") return String(value);
	}
	return undefined;
}

function booleanFromKeys(record: Record<string, unknown>, keys: string[]): boolean {
	for (const key of keys) {
		const value = record[key];
		if (value === true) return true;
		if (typeof value === "string" && value.toLowerCase() === "true") return true;
	}
	return false;
}

function isDraftPr(item: Record<string, unknown>): boolean {
	return booleanFromKeys(item, ["draft", "isDraft", "is_draft"]);
}

function compactStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

function normalizedMatchText(value: string): string {
	return value.trim().toLowerCase();
}

function hasMatchingText(values: string[], expected: string): boolean {
	const normalizedExpected = normalizedMatchText(expected);
	return values.some((value) => normalizedMatchText(value) === normalizedExpected);
}

function hasTextIncluding(values: string[], fragments: string[]): boolean {
	const normalizedFragments = fragments.map(normalizedMatchText).filter(Boolean);
	return values.some((value) => {
		const normalizedValue = normalizedMatchText(value);
		return normalizedFragments.some((fragment) => normalizedValue.includes(fragment));
	});
}

function filterStringArray(filter: Record<string, unknown>, ...keys: string[]): string[] {
	for (const key of keys) {
		const values = compactStringArray(filter[key]);
		if (values.length) return values;
	}
	return [];
}

function watchedJobs(monitor: MonitorRecord): string[] {
	const raw = monitor.poll?.watchedJobs ?? monitor.poll?.jobs;
	if (!Array.isArray(raw)) return [];
	return raw.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim());
}

// ---------------------------------------------------------------------------
// Monitor cursor accessors and the poll-item -> inbox-event derivation.
// ---------------------------------------------------------------------------

export function monitorCursorItems(monitor: MonitorRecord): Record<string, string> {
	const items = isRecord(monitor.cursor?.items) ? monitor.cursor.items : {};
	return Object.fromEntries(Object.entries(items).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export function monitorCursorMeta(monitor: MonitorRecord): Record<string, Record<string, unknown>> {
	const meta = isRecord(monitor.cursor?.meta) ? monitor.cursor.meta : {};
	return Object.fromEntries(Object.entries(meta).filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1])));
}

export function pollIntent(monitor: MonitorRecord): string {
	const intent = monitor.poll?.intent ?? monitor.poll?.template ?? monitor.poll?.kind;
	return typeof intent === "string" ? intent : "";
}

export function eventSpecsForPollItem(
	monitor: MonitorRecord,
	item: Record<string, unknown>,
	priorFingerprint: string | undefined,
	previousMeta: Record<string, unknown> | undefined,
	currentMeta: Record<string, unknown>,
): Array<{ type: string; payload: Record<string, unknown> }> {
	const intent = pollIntent(monitor);
	if (intent === "pr-reviewer" || intent === "reviewers") {
		if (isDraftPr(item)) return [];
		const labels = compactStringArray(item.labels);
		const requestedReviewers = compactStringArray(item.requestedReviewers);
		const viewer = stringFromKeys(item, ["viewer"]) ?? "";
		const reviewFilter: Record<string, unknown> = isRecord(monitor.reviewFilter) ? monitor.reviewFilter : {};
		const manualOnlyLabels = filterStringArray(reviewFilter, "manualOnlyLabels", "excludeLabels");
		const manualOnlyLabelIncludes = filterStringArray(reviewFilter, "manualOnlyLabelIncludes", "excludeLabelIncludes");
		if (manualOnlyLabels.some((label) => hasMatchingText(labels, label)) || hasTextIncluding(labels, manualOnlyLabelIncludes)) return [];

		const ownerLabels = [
			...filterStringArray(reviewFilter, "ownerLabels", "codeOwnerLabels"),
			...compactStringArray(typeof reviewFilter.ownerLabel === "string" ? [reviewFilter.ownerLabel] : undefined),
		];
		const isRequestedReviewer = !!viewer && hasMatchingText(requestedReviewers, viewer);
		const isCodeOwner = ownerLabels.some((label) => hasMatchingText(labels, label));
		if (ownerLabels.length && reviewFilter.requireRequestedReviewerOrOwnerLabel !== false) {
			if (!isRequestedReviewer && !isCodeOwner) return [];
		}
		const eligibility = isRequestedReviewer ? "requested_reviewer" : isCodeOwner ? "code_owner" : "reviewable";
		const currentHead = typeof currentMeta.headSha === "string" ? currentMeta.headSha : undefined;
		const previousHead = typeof previousMeta?.headSha === "string" ? previousMeta.headSha : undefined;
		if (!priorFingerprint) {
			if (currentMeta.reviewedByMe === true) return [];
			return [{ type: "new_reviewable_pr", payload: eventPayload(item, { reason: "new_reviewable_pr", currentHead, eligibility }) }];
		}
		if (currentHead && previousHead && currentHead !== previousHead && (previousMeta?.reviewedByMe === true || currentMeta.reviewedByMe === true)) {
			return [
				{
					type: "reviewed_pr_pushed",
					payload: eventPayload(item, { reason: "reviewed_pr_pushed", previousHead, currentHead, eligibility }),
				},
			];
		}
		return [];
	}
	if (intent === "babysit-prs") {
		const jobs = watchedJobs(monitor);
		const failedJobs = failedJobsForItem(item, jobs);
		const specs: Array<{ type: string; payload: Record<string, unknown> }> = [];
		if (failedJobs.length) specs.push({ type: "ci_failed", payload: eventPayload(item, { reason: "ci_failed", failedJobs, watchedJobs: jobs }) });
		if (hasConflicts(item)) specs.push({ type: "pr_conflict", payload: eventPayload(item, { reason: "pr_conflict" }) });
		if (hasRequestedChanges(item)) specs.push({ type: "requested_changes", payload: eventPayload(item, { reason: "requested_changes" }) });
		return specs;
	}
	const type = priorFingerprint ? "pr_changed" : "new_pr";
	return [{ type, payload: item }];
}
