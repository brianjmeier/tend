/**
 * What the diagnostics read off a dead worker's transcript: which failures a
 * wake can fix and which it cannot — the provider's budget cap least of all.
 *
 * Every row below is the REAL projection: raw pi session entries folded by
 * the public `piTransport().transcript.select`, so `resultFromTranscript`
 * sees exactly what a resting worker's transcript read hands it — common
 * rows whose `item.detail` still carries pi's own message.
 */

import { describe, expect, test } from "bun:test";
import type { ConversationTranscriptRow, ProgramDescription } from "tend";
import { piTransport } from "tend/agents";

import { BUDGET_EXHAUSTED, diagnosticText, modelsFromInfo, resultFromTranscript, type WorkerTranscript } from "./worker-diagnostics";

test("Worker discovery keeps exact Claude/Codex aliases and Pi routes with public cost only", () => {
	const models = modelsFromInfo({ models: { models: [
		{ value: "sonnet", label: "Claude Sonnet", legacy: true, apiKey: "private" },
		{ value: "gpt-5.3-codex", label: "Codex 5.3", endpoint: "private" },
		{ value: "litellm/fireworks/global/flash", label: "Flash", provider: "litellm", id: "fireworks/global/flash", legacy: false, cost: { input: 0.2, output: 0.8, cacheRead: 0.1 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], apiKey: "private" },
	] } });
	expect(models).toEqual([
		{ id: "sonnet", value: "sonnet", label: "Claude Sonnet", name: "Claude Sonnet", legacy: true },
		{ id: "gpt-5.3-codex", value: "gpt-5.3-codex", label: "Codex 5.3", name: "Codex 5.3" },
		{ id: "litellm/fireworks/global/flash", value: "litellm/fireworks/global/flash", label: "Flash", name: "Flash", provider: "litellm", modelId: "fireworks/global/flash", legacy: false, cost: { input: 0.2, output: 0.8 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], image: true },
	]);
	expect(JSON.stringify(models)).not.toContain("private");
});

const projected = (messages: readonly unknown[]): WorkerTranscript => {
	const select = piTransport().transcript?.select;
	if (select === undefined) throw new Error("pi transport must project its transcript");
	const lines = messages.map((message) => ({ type: "message", message }));
	return { items: select(lines, { limit: 100 }).items };
};

const error = (errorMessage: string, stopReason = "error") => ({ role: "assistant", content: [], stopReason, errorMessage });
const said = (text: string, stopReason = "stop") => ({ role: "assistant", content: [{ type: "text", text }], stopReason });
const asked = (text: string) => ({ role: "user", content: [{ type: "text", text }] });

describe("a worker that died on the provider", () => {
	test("a budget cap is never retried, though it reads as a 429", () => {
		const result = resultFromTranscript(
			projected([error('429: {"message":"Budget has been exceeded! Key=brian-personal-key Current cost: 403.35, Max budget: 400.0","type":"budget_exceeded","code":"429"}')]),
			"2026-09-17T22:46:05Z",
			false,
		);
		expect(result.status).toBe("failed");
		expect(result.error).toMatchObject({ category: "budget", retryable: false, httpStatus: 429 });
	});

	test("a plain rate limit or a provider 5xx is woken again; broken credentials are not", () => {
		expect(resultFromTranscript(projected([error("429: too many requests, slow down")]), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "rate_limit", retryable: true });
		expect(resultFromTranscript(projected([error("503: model unavailable")]), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "provider", retryable: true, httpStatus: 503 });
		expect(resultFromTranscript(projected([error("401: invalid api key")]), "2026-09-17T22:46:05Z", false).error).toMatchObject({ category: "authentication", retryable: false });
	});

	test("an explicit pi error message fails even when pi called the stop ordinary", () => {
		const result = resultFromTranscript(projected([error("429: too many requests", "stop")]), "now", false);
		expect(result).toMatchObject({ status: "failed", error: { retryable: true, httpStatus: 429 } });
	});

	test("an aborted turn is cancelled, by pi's stop reason and by the common note", () => {
		expect(resultFromTranscript(projected([{ role: "assistant", content: [], stopReason: "aborted", errorMessage: "stopped" }]), "now", false)).toMatchObject({ status: "cancelled" });
		const common: ConversationTranscriptRow[] = [{ item: { role: "agent", parts: [{ kind: "note", text: "stopped", note: "aborted" }] } }];
		expect(resultFromTranscript({ items: common }, "now", true)).toMatchObject({ status: "cancelled" });
	});

	test("an empty error message is still durable and quoted credentials are redacted", () => {
		expect(resultFromTranscript(projected([error("")]), "now").summary.length).toBeGreaterThan(0);
		expect(diagnosticText('{"api_key":"credential-value","authorization":"Bearer abc"}')).not.toContain("credential-value");
		expect(diagnosticText('{"api_key":"credential-value","authorization":"Bearer abc"}')).not.toContain("abc");
	});

	test("the budget patterns", () => {
		expect(BUDGET_EXHAUSTED.test("Budget has been exceeded! Key=brian-personal-key")).toBe(true);
		expect(BUDGET_EXHAUSTED.test('"type":"budget_exceeded"')).toBe(true);
		expect(BUDGET_EXHAUSTED.test("429: too many requests, slow down")).toBe(false);
	});

	test("only the latest turn decides: an old error cannot poison a new prompt or a normal reply", () => {
		const recovered = projected([error("503: model unavailable"), asked("try again"), said("Done")]);
		expect(resultFromTranscript(recovered, "now").status).toBe("unknown");
		expect(resultFromTranscript(recovered, "now", true).status).toBe("succeeded");
		const failedAgain = projected([said("Ready"), asked("again"), error("400 invalid request")]);
		expect(resultFromTranscript(failedAgain, "now", true)).toMatchObject({ status: "failed", error: { retryable: false } });
	});
});

describe("the model and effort the worker was wearing", () => {
	test("come from the described program's reserved settings, never a raw top-level field", () => {
		const program: ProgramDescription = {
			label: "pi",
			settings: [
				{ id: "model", label: "Model", kind: "choice", value: "litellm/anthropic/us/claude-fable-5.1", worn: true, options: [] },
				{ id: "effort", label: "Thinking", kind: "choice", value: "low", worn: true, options: [] },
			],
			commands: [],
			chips: [],
		};
		const snapshot: WorkerTranscript = { items: projected([said("Done")]).items, program, revision: 4 };
		expect(resultFromTranscript(snapshot, "now")).toMatchObject({
			model: "litellm/anthropic/us/claude-fable-5.1",
			thinkingLevel: "low",
			revision: 4,
		});
	});
});
