/**
 * What the diagnostics read off a dead worker's transcript: which failures a
 * wake can fix and which it cannot — the provider's budget cap least of all.
 */

import { describe, expect, test } from "bun:test";

import { BUDGET_EXHAUSTED, resultFromTranscript } from "./worker-diagnostics";

const died = (errorMessage: string) => ({
	items: [{ message: { role: "assistant", stopReason: "error", errorMessage } }],
});

describe("a worker that died on the provider", () => {
	test("a budget cap is never retried, though it reads as a 429", () => {
		const result = resultFromTranscript(
			died("429: {\"message\":\"Budget has been exceeded! Key=brian-personal-key Current cost: 403.35, Max budget: 400.0\",\"type\":\"budget_exceeded\",\"code\":\"429\"}"),
			"2026-09-17T22:46:05Z",
			false,
		);
		expect(result.status).toBe("failed");
		expect(result.error).toMatchObject({ category: "budget", retryable: false, httpStatus: 429 });
	});

	test("a plain rate limit or a provider 5xx is woken again; broken credentials are not", () => {
		expect(resultFromTranscript(died("429: too many requests, slow down"), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "rate_limit", retryable: true });
		expect(resultFromTranscript(died("503: model unavailable"), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "provider", retryable: true, httpStatus: 503 });
		expect(resultFromTranscript(died("401: invalid api key"), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "authentication", retryable: false });
	});

	test("the budget patterns", () => {
		expect(BUDGET_EXHAUSTED.test("Budget has been exceeded! Key=brian-personal-key")).toBe(true);
		expect(BUDGET_EXHAUSTED.test("\"type\":\"budget_exceeded\"")).toBe(true);
		expect(BUDGET_EXHAUSTED.test("429: too many requests, slow down")).toBe(false);
	});
});
