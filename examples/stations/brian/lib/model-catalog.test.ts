import { expect, test } from "bun:test";

import { createModelCatalog } from "./model-catalog";
import type { WorkerStation, WorkerTend } from "./worker-tend";

test("Workers models reads the selected program's station cache before any session exists", async () => {
	const calls: unknown[] = [];
	const catalog = createModelCatalog({
		policy: { defaultProgram: "claude-code" },
		isAdmittedRoute: (value: string) => value === "sonnet",
	} as never);
	const tend = { stations: { models: async (input: unknown) => {
		calls.push(input);
		return { status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", label: "Sonnet", name: "Sonnet" }] }, thinkingLevels: { levels: [] } };
	} } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	expect(await catalog.models(tend, ctx)).toMatchObject({
		status: "ok", sourceProgram: "claude-code", hasModelCatalog: true,
		models: [{ id: "sonnet", value: "sonnet", label: "Sonnet" }],
	});
	expect(calls).toEqual([{ stationId: "workers", program: "claude-code" }]);
});

test("expired catalog rows remain visible but cannot reject a current model", async () => {
	const catalog = createModelCatalog({ policy: { defaultProgram: "claude-code" }, isAdmittedRoute: () => true } as never);
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", name: "Sonnet" }],
			catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: false } },
		thinkingLevels: { levels: [] },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerStation;
	expect(await catalog.models(tend, ctx)).toMatchObject({ status: "ok", selectable: false,
		catalog: { stale: true, selectable: false }, models: [{ id: "sonnet" }] });
	await expect(catalog.validateModel(tend, ctx, "claude-code", "currently-worn")).resolves.toBeUndefined();
});

test("the Workers models action carries explicit legacy metadata from live agentInfo", async () => {
	const catalog = createModelCatalog({
		isAdmittedRoute: () => true,
		policy: { defaultProgram: "pi" },
	} as never);
	const tend = { sessions: { agentInfo: async () => ({
		status: "ok", sourceProgram: "pi", sourceSessionId: "session-pi",
		models: { models: [
			{ value: "sonnet", label: "Sonnet", legacy: true },
			{ value: "litellm/fireworks/global/flash", label: "Flash", legacy: false },
			{ value: "litellm/venice/us/flash", label: "Flash" },
		] },
	}) } } as unknown as WorkerTend;
	const answer = await catalog.models(tend, { sessions: [{ id: "session-pi", alive: true, conversation: { program: "pi" } }] } as never);
	expect(answer.status).toBe("ok");
	if (answer.status !== "ok") return;
	expect(answer.models.map(model => [model.value, model.legacy])).toEqual([
		["sonnet", true], ["litellm/fireworks/global/flash", false], ["litellm/venice/us/flash", undefined],
	]);
});
