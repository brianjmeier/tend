
import { describe, expect, test } from "bun:test";
import type { ConversationTranscriptRow, ProgramDescription } from "tend";
import { piTransport } from "tend/agents";

import { BUDGET_EXHAUSTED, diagnosticText, finalMessageOf, hasMetCheckerOutage, modelsFromInfo, resultFromTranscript, type WorkerTranscript } from "./worker-diagnostics";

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

describe("the last message a lane leaves behind", () => {
	const turn = (parts: unknown[], role = "agent") => ({ item: { role, parts } });
	const said = (text: string) => ({ kind: "text", text });
	const tool = { kind: "tool", callId: "c1", name: "read", state: "done" };
	const thinking = { kind: "thinking", text: "private" };
	const note = { kind: "note", text: "a note", note: "system" };

	test("is the last agent turn after the last user turn", () => {
		expect(finalMessageOf({ items: [
			turn([said("An earlier word")]),
			turn([said("Name this work")], "user"),
			turn([said("Opened draft PR #12")]),
		] })).toBe("Opened draft PR #12");
		expect(finalMessageOf({ items: [turn([said("Ignored before the last prompt")]), turn([said("go")], "user")] })).toBeNull();
		expect(finalMessageOf({ items: [{ role: "agent", parts: [said("Raw, unwrapped")] }] })).toBe("Raw, unwrapped");
	});

	test("ignores tool, note and thinking parts, joining only the text", () => {
		expect(finalMessageOf({ items: [turn([tool, thinking, note, said("first"), said("second")])] })).toBe("first\n\nsecond");
	});

	test("is null when the last agent turn has no text, or there is no agent turn at all", () => {
		expect(finalMessageOf({ items: [turn([tool, thinking, note])] })).toBeNull();
		expect(finalMessageOf({ items: [turn([said("go")], "user")] })).toBeNull();
		expect(finalMessageOf({ items: [] })).toBeNull();
	});

	test("keeps the start and marks the cut at eight thousand characters", () => {
		expect(finalMessageOf({ items: [turn([said("x".repeat(9_000))])] })).toBe(`${"x".repeat(8_000)}…`);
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

	test("a program that exited or failed without reporting is a failure; a plain rest stays unknown", () => {
		const crashed = [
			{ items: [], status: "failed" },
			{ items: [], status: "exited", exit: { code: 1 } },
			{ items: [], status: "exited", exit: null, turnEnd: { kind: "exited" } },
		];
		for (const snapshot of crashed) {
			expect(resultFromTranscript(snapshot, "now")).toMatchObject({ status: "failed", summary: "program exited before reporting" });
			expect(resultFromTranscript(snapshot, "now", true).status).toBe("succeeded");
		}
		expect(resultFromTranscript({ items: [], status: "exited", exit: null, turnEnd: { kind: "ended" } }, "now").status).toBe("unknown");
	});
});

describe("a worker whose calls the Safety checker could not judge", () => {
	const refused = (text: string) => ({ role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text }], isError: true });
	const UNAVAILABLE = "PERMISSION_CHECKER_UNAVAILABLE\nCall: Bash one\nDiagnostics: The Safety reviewer could not be asked: no price";

	test("met the outage when its latest turn holds the checker's own unavailable answer", () => {
		expect(hasMetCheckerOutage(projected([asked("fix it"), said("trying"), refused(UNAVAILABLE), said("The Safety checker is still down")]))).toBe(true);
	});

	test("met the outage when a codemode script failed on the checker's unavailable answer (R-729)", () => {
		const scripted = (text: string) => ({ role: "toolResult", toolCallId: "c2", toolName: "codemode", content: [{ type: "text", text }], isError: true });
		const failedScript = "Script failed\nWall time 5.5 seconds\nOutput:\nScript error:\nError: PERMISSION_CHECKER_UNAVAILABLE\nCall: bash rg filter\nDiagnostics: 422 budget_exceeded";
		expect(hasMetCheckerOutage(projected([asked("review #4551"), scripted(failedScript), said("filed failed")]))).toBe(true);
		expect(hasMetCheckerOutage(projected([asked("review #4551"), scripted("Script failed\nOutput:\nthe checker said PERMISSION_CHECKER_UNAVAILABLE earlier"), said("filed failed")]))).toBe(false);
	});

	test("an answer from an earlier turn, a refusal, or the worker's own words about the checker are not the outage", () => {
		expect(hasMetCheckerOutage(projected([asked("fix it"), refused(UNAVAILABLE), asked("go on"), said("I failed")]))).toBe(false);
		expect(hasMetCheckerOutage(projected([asked("fix it"), refused("PERMISSION_DENIED\nCall: Bash one\nReason: no"), said("refused")]))).toBe(false);
		expect(hasMetCheckerOutage(projected([asked("fix it"), said("PERMISSION_CHECKER_UNAVAILABLE, the checker is down")]))).toBe(false);
	});
});

describe("a temporary provider failure", () => {
	const errorOf = (message: string) => resultFromTranscript(projected([error(message)]), "2026-11-05T04:52:52Z", false).error;

	test("a gateway's missing model-group route is temporary, though it reads as a 404", () => {
		expect(errorOf("litellm.NotFoundError: NotFoundError: Fireworks_aiException - No fallback model group found for lookup_groups=fireworks/global/deepseek-v4-1-flash. Fallbacks=[]. Received Model Group=fireworks/global/deepseek-v4-1-flash")).toMatchObject({ category: "provider", retryable: true });
		expect(errorOf("404: Received Model Group=fireworks/global/deepseek-v4-1-flash")).toMatchObject({ retryable: true, httpStatus: 404 });
	});

	test("network drops and an overloaded provider are temporary", () => {
		for (const message of ["fetch failed", "read ECONNRESET", "connect ETIMEDOUT 10.0.0.1:443", "socket hang up", "The model is overloaded"]) expect(errorOf(message)).toMatchObject({ retryable: true });
	});

	test("a plain missing model, bad credentials and a spent budget are not", () => {
		expect(errorOf("404: model not found")).toMatchObject({ retryable: false, httpStatus: 404 });
		expect(errorOf("401: invalid api key, fetch failed")).toMatchObject({ category: "authentication", retryable: false });
		expect(errorOf("400: bad request")).toMatchObject({ category: "invalid_request", retryable: false });
		expect(errorOf('{"type":"budget_exceeded","message":"Budget has been exceeded"} overloaded')).toMatchObject({ category: "budget", retryable: false });
	});
});
