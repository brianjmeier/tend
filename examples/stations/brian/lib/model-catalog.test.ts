import { expect, test } from "bun:test";

import { createModelCatalog } from "./model-catalog";
import type { WorkerStation, WorkerTend } from "./worker-tend";

test("Workers models reads the selected program's station cache before any session exists", async () => {
	const calls: unknown[] = [];
	const catalog = createModelCatalog({
		isAdmittedRoute: (value: string) => value === "sonnet",
	} as never);
	const tend = { stations: { models: async (input: unknown) => {
		calls.push(input);
		return { status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", label: "Sonnet", name: "Sonnet" }] }, thinkingLevels: { levels: [] } };
	} } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	expect(await catalog.models(tend, ctx, { program: "claude-code" })).toMatchObject({
		status: "ok", sourceProgram: "claude-code", hasModelCatalog: true,
		models: [{ id: "sonnet", value: "sonnet", label: "Sonnet" }],
	});
	expect(calls).toEqual([{ stationId: "workers", program: "claude-code" }]);
});

test("a stale catalog an older daemon still marks unselectable keeps checking models against its rows", async () => {
	const catalog = createModelCatalog({ isAdmittedRoute: () => true });
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", name: "Sonnet" }],
			catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: false } },
		thinkingLevels: { levels: [] },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	expect(await catalog.models(tend, ctx, { program: "claude-code" })).toMatchObject({ status: "ok",
		catalog: { stale: true }, models: [{ id: "sonnet" }] });
	await expect(catalog.validateModel(tend, ctx, "claude-code", "sonnet")).resolves.toBeUndefined();
	await expect(catalog.validateModel(tend, ctx, "claude-code", "currently-worn")).rejects.toThrow(/Unknown or disallowed configured model/);
});

test("a model's full id is refused, listing the names the program offers; only an offered name is accepted", async () => {
	const catalog = createModelCatalog({ isAdmittedRoute: () => true });
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "claude-code",
		models: { models: [{ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "sonnet", name: "Sonnet 5.5", resolves: "claude-sonnet-5-5" }, { value: "haiku", name: "Haiku 5.5", resolves: "claude-haiku-5-5" }] },
		thinkingLevels: { levels: [] },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	await expect(catalog.validateModel(tend, ctx, "claude-code", "claude-opus-5-5")).rejects.toThrow('"claude-opus-5-5" is not a model claude-code offers; pass one of: opus, sonnet, haiku.');
	await expect(catalog.validateModel(tend, ctx, "claude-code", "opus")).resolves.toBeUndefined();
	await expect(catalog.validateModel(tend, ctx, "claude-code", "claude-opus-9")).rejects.toThrow(/claude-code offers no model by that id/);
});

test("the Workers models action carries explicit legacy metadata from live agentInfo", async () => {
	const catalog = createModelCatalog({
		isAdmittedRoute: () => true,
	});
	const tend = { sessions: { agentInfo: async () => ({
		status: "ok", sourceProgram: "pi", sourceSessionId: "session-pi",
		models: { models: [
			{ value: "sonnet", label: "Sonnet", legacy: true },
			{ value: "litellm/fireworks/global/flash", label: "Flash", legacy: false },
			{ value: "litellm/venice/us/flash", label: "Flash" },
		] },
	}) } } as unknown as WorkerTend;
	const answer = await catalog.models(tend, { sessions: [{ id: "session-pi", alive: true, conversation: { program: "pi" } }] } as never, { program: "pi" });
	expect(answer.status).toBe("ok");
	if (answer.status !== "ok") return;
	expect(answer.models.map(model => [model.value, model.legacy])).toEqual([
		["sonnet", true], ["litellm/fireworks/global/flash", false], ["litellm/venice/us/flash", undefined],
	]);
});

test("a refused model names its program and the exact ids to use, closest first", async () => {
	const catalog = createModelCatalog({ isAdmittedRoute: (value: string) => value !== "litellm/anthropic/us/claude-fable-5" });
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "pi", thinkingLevels: { levels: [] },
		models: { models: [
			{ value: "litellm/fireworks/global/kimi-k3" },
			{ value: "litellm/anthropic/us/claude-fable-5" },
			{ value: "litellm/anthropic/us/claude-opus-5-5" },
			{ value: "litellm/openai/us/gpt-6-sol" },
		] },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	await expect(catalog.validateModel(tend, ctx, "pi", "litellm/openai/us/gpt-6.1-sol")).rejects.toThrow(
		'Unknown or disallowed configured model "litellm/openai/us/gpt-6.1-sol": pi offers no model by that id. Its exact ids: litellm/openai/us/gpt-6-sol, litellm/anthropic/us/claude-opus-5-5, litellm/fireworks/global/kimi-k3. Ask the person which of these to use; never pick a different model yourself.',
	);
	await expect(catalog.validateModel(tend, ctx, "pi", "litellm/anthropic/us/claude-fable-5")).rejects.toThrow(
		'Unknown or disallowed configured model "litellm/anthropic/us/claude-fable-5": this profile does not admit it for pi. Its exact ids: litellm/anthropic/us/claude-opus-5-5, litellm/openai/us/gpt-6-sol, litellm/fireworks/global/kimi-k3. Ask the person which of these to use; never pick a different model yourself.',
	);
});

test("a refusal lists at most eight ids and says how to read the rest", async () => {
	const ids = Array.from({ length: 12 }, (_, index) => `litellm/vendor/model-${String(index)}`);
	const catalog = createModelCatalog({ isAdmittedRoute: () => true });
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "pi", thinkingLevels: { levels: [] },
		models: { models: ids.map((value) => ({ value })) },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	await expect(catalog.validateModel(tend, ctx, "pi", "opus")).rejects.toThrow(
		`Its exact ids: ${ids.slice(0, 8).join(", ")} (4 more: actions.workers.models lists them all). Ask the person which of these to use; never pick a different model yourself.`,
	);
});
