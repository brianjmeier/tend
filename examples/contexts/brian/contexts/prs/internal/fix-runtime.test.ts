/**
 * The fix report's refusals name the field and what arrived, all at once
 * (B1.a). Session 9247413c (PR 3467's review fold, 2026-09-11) needed four
 * tries — `missing observedAt, ciStatus` → `ciStatus enum` → `summary > 2000`
 * → accepted — because each refusal named one problem and none named the
 * received value. The payload shapes below are the devbox log's top three.
 */

import { expect, test } from "bun:test";

import { decodeReport, FIX_REPORT_CI_STATUSES, fixReportContract } from "./fix-runtime";

const SHA = "065990ade9a784b9d6ad769824968379f50a5078";
const accepted = {
	pr: 3467,
	verdict: "fixed",
	summary: "Fixed the flaky parser test; 48/48 green; pushed.",
	observedAt: "2026-09-11T13:04:00Z",
	headSha: SHA,
	pushedSha: SHA,
	ciStatus: "running",
	threadsAnswered: [],
	followUps: [],
};

test("the log's top rejections come back naming the field and the received value", () => {
	expect(() => decodeReport({ ...accepted, observedAt: undefined, ciStatus: undefined })).toThrow(
		"observedAt must be an ISO 8601 date-time such as 2026-08-27T18:04:00Z (got nothing); ciStatus must be one of passing, running, failing, unknown (got nothing).",
	);
	expect(() => decodeReport({ ...accepted, ciStatus: "in_progress (25 checks pending)" })).toThrow(
		'ciStatus must be one of passing, running, failing, unknown (got "in_progress (25 checks pending)").',
	);
	expect(() => decodeReport({ ...accepted, summary: "x".repeat(2597) })).toThrow(
		"summary must be at most 2000 characters (got 2597); move detail into followUps.",
	);
});

test("every problem is named in one answer, not one per retry", () => {
	expect(() =>
		decodeReport({ ...accepted, observedAt: "yesterday", headSha: "065990ad", followUps: ["", "ok"] }),
	).toThrow(
		'The fix report is invalid: observedAt must be an ISO 8601 date-time such as 2026-08-27T18:04:00Z (got "yesterday"); headSha must be the full 40-hex SHA of the branch head you observed (got "065990ad"); followUps[0] must be 1–500 characters (got 0).',
	);
});

test("the contract's example payload is one the decoder accepts, and the enum it quotes is the enum it enforces", () => {
	const lines = fixReportContract(3467);
	const example = JSON.parse(lines.at(-1)!.replace(/^Example of an accepted fixed report: /, "")) as Record<string, unknown>;
	expect(decodeReport(example).pr).toBe(3467);
	expect(lines.find((line) => line.startsWith("- ciStatus:"))).toContain(FIX_REPORT_CI_STATUSES.join(", "));
	for (const status of FIX_REPORT_CI_STATUSES) {
		expect(decodeReport({ ...accepted, ciStatus: status.toUpperCase() }).ciStatus).toBe(status);
	}
});
