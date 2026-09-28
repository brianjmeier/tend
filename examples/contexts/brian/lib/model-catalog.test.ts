import { expect, test } from "bun:test";
import { createModelCatalog } from "./model-catalog";
import type { WorkerContext, WorkerTend } from "./worker-tend";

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
	const ctx = { id: "workers", sessions: [] } as WorkerContext;
	expect(await catalog.models(tend, ctx)).toMatchObject({
		status: "ok", sourceProgram: "claude-code", hasModelCatalog: true,
		models: [{ id: "sonnet", value: "sonnet", label: "Sonnet" }],
	});
	expect(calls).toEqual([{ contextId: "workers", program: "claude-code" }]);
});

test("expired catalog rows remain visible but cannot reject a current model", async () => {
	const catalog = createModelCatalog({ policy: { defaultProgram: "claude-code" }, isAdmittedRoute: () => true } as never);
	const tend = { sessions: {}, stations: { models: async () => ({
		status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", name: "Sonnet" }],
			catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: false } },
		thinkingLevels: { levels: [] },
	}) } } as unknown as WorkerTend;
	const ctx = { id: "workers", sessions: [] } as WorkerContext;
	expect(await catalog.models(tend, ctx)).toMatchObject({ status: "ok", selectable: false,
		catalog: { stale: true, selectable: false }, models: [{ id: "sonnet" }] });
	await expect(catalog.validateModel(tend, ctx, "claude-code", "currently-worn")).resolves.toBeUndefined();
});
